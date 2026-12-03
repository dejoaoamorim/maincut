'use strict';
/**
 * maincut — separação de voz e música (IA local, modelo Spleeter 2 stems via sherpa-onnx).
 * Roda num processo à parte (Electron em modo Node) para não travar o app.
 * Lê o áudio em blocos de 30 s com 1 s de sobreposição e emenda com transição suave,
 * então funciona com arquivos longos sem estourar a memória.
 *
 * argv: <arquivo> <saída-voz.m4a> <saída-música.m4a> <pasta-do-modelo> <ffmpeg>
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const [file, outVoice, outMusic, modelDir, FFMPEG] = process.argv.slice(2);
const SR = 44100;
const CHUNK = 30 * SR; // amostras por canal
const OVERLAP = 1 * SR;

const send = (m) => { if (process.send) process.send(m); };

function decode() {
  // áudio inteiro em float32 estéreo intercalado, lido aos poucos
  return spawn(FFMPEG, ['-v', 'error', '-i', file, '-vn', '-ac', '2', '-ar', String(SR), '-f', 'f32le', '-'], { windowsHide: true });
}

function encoder(out) {
  const p = spawn(FFMPEG, ['-v', 'error', '-y', '-f', 'f32le', '-ar', String(SR), '-ac', '2', '-i', '-', '-c:a', 'aac', '-b:a', '192k', out], { windowsHide: true, stdio: ['pipe', 'ignore', 'pipe'] });
  p.err = '';
  p.stderr.on('data', (d) => { p.err += d.toString(); });
  p.exited = new Promise((res) => p.on('close', (code) => res(code)));
  return p;
}

async function main() {
  const sherpa = require('sherpa-onnx-node');
  const sep = new sherpa.OfflineSourceSeparation({
    model: {
      spleeter: { vocals: path.join(modelDir, 'vocals.fp16.onnx'), accompaniment: path.join(modelDir, 'accompaniment.fp16.onnx') },
      numThreads: Math.max(1, Math.min(8, require('os').cpus().length - 1)),
    },
  });

  // duração total para o progresso
  const total = Number(process.env.MAINCUT_DURATION || 0) * SR;

  const dec = decode();
  const encV = encoder(outVoice + '.part.m4a');
  const encM = encoder(outMusic + '.part.m4a');

  let pending = Buffer.alloc(0);
  let L = [], R = []; // amostras acumuladas (arrays de Float32Array)
  let have = 0;
  let tailV = null, tailM = null; // última sobreposição de cada stem (estéreo intercalado)
  let done = 0;

  const writeInterleaved = (enc, l, r, from, to) => {
    const n = to - from;
    const buf = Buffer.alloc(n * 8);
    let bad = 0;
    for (let i = 0; i < n; i++) {
      let a = l[from + i], b = r[from + i];
      if (!Number.isFinite(a)) { a = 0; bad++; }
      if (!Number.isFinite(b)) { b = 0; bad++; }
      buf.writeFloatLE(a, i * 8); buf.writeFloatLE(b, i * 8 + 4);
    }
    if (bad && process.env.MAINCUT_DEBUG) console.error('amostras inválidas', bad, 'de', n);
    return new Promise((res) => (enc.stdin.write(buf) ? res() : enc.stdin.once('drain', res)));
  };

  const concat = (parts, n) => { const out = new Float32Array(n); let o = 0; for (const p of parts) { out.set(p.subarray(0, Math.min(p.length, n - o)), o); o += p.length; if (o >= n) break; } return out; };

  async function processBlock(l, r, isLast) {
    const res = sep.process({ samples: [l, r], sampleRate: SR, enableExternalBuffer: false });
    const n = l.length;
    // o modelo devolve alguns milissegundos a menos no fim do bloco: completa com silêncio
    // (nos blocos do meio esse trecho cai na sobreposição e é refeito pelo bloco seguinte)
    const pad = (ch) => { if (ch.length >= n) return ch; const o = new Float32Array(n); o.set(ch); return o; };
    const [voice, music] = res.stems.map((stem) => stem.map(pad)); // [stem][canal]
    // emenda: as primeiras OVERLAP amostras misturam com o fim do bloco anterior
    for (const [stem, tailKey] of [[voice, 'v'], [music, 'm']]) {
      const tail = tailKey === 'v' ? tailV : tailM;
      if (tail) {
        for (let i = 0; i < tail[0].length && i < n; i++) {
          const a = i / tail[0].length;
          stem[0][i] = stem[0][i] * a + tail[0][i] * (1 - a);
          stem[1][i] = stem[1][i] * a + tail[1][i] * (1 - a);
        }
      }
    }
    const keep = isLast ? n : Math.max(0, n - OVERLAP);
    await writeInterleaved(encV, voice[0], voice[1], 0, keep);
    await writeInterleaved(encM, music[0], music[1], 0, keep);
    if (!isLast) {
      tailV = [voice[0].slice(keep), voice[1].slice(keep)];
      tailM = [music[0].slice(keep), music[1].slice(keep)];
    }
    done += keep;
    send({ type: 'progress', p: total ? Math.min(0.99, done / total) : 0 });
  }

  // lê o decodificador e processa a cada bloco completo
  let flushing = Promise.resolve();
  const takeBlock = (isLast) => {
    const n = isLast ? have : CHUNK + OVERLAP;
    const l = concat(L, n), r = concat(R, n);
    // o próximo bloco começa OVERLAP antes do fim deste
    const next = isLast ? 0 : n - OVERLAP;
    if (!isLast) {
      const lRest = concat(L, have).slice(next), rRest = concat(R, have).slice(next);
      L = [lRest]; R = [rRest]; have = lRest.length;
    } else { L = []; R = []; have = 0; }
    return [l, r];
  };

  await new Promise((resolve, reject) => {
    dec.stdout.on('data', (chunk) => {
      pending = pending.length ? Buffer.concat([pending, chunk]) : chunk;
      const frames = Math.floor(pending.length / 8);
      if (!frames) return;
      const l = new Float32Array(frames), r = new Float32Array(frames);
      for (let i = 0; i < frames; i++) { l[i] = pending.readFloatLE(i * 8); r[i] = pending.readFloatLE(i * 8 + 4); }
      pending = pending.subarray(frames * 8);
      L.push(l); R.push(r); have += frames;
      if (have >= CHUNK + OVERLAP) {
        dec.stdout.pause();
        const [bl, br] = takeBlock(false);
        flushing = flushing.then(() => processBlock(bl, br, false)).then(() => dec.stdout.resume(), reject);
      }
    });
    dec.on('error', reject);
    dec.on('close', (code) => {
      if (code !== 0) return reject(new Error('não foi possível ler o áudio'));
      flushing.then(async () => {
        while (have >= CHUNK + OVERLAP) { const [bl, br] = takeBlock(false); await processBlock(bl, br, false); }
        if (have > 0) { const [bl, br] = takeBlock(true); await processBlock(bl, br, true); }
        else if (tailV) { // sobra só a sobreposição final
          await writeInterleaved(encV, tailV[0], tailV[1], 0, tailV[0].length);
          await writeInterleaved(encM, tailM[0], tailM[1], 0, tailM[0].length);
        }
        resolve();
      }, reject);
    });
  });

  const finish = async (enc) => {
    enc.stdin.end();
    const code = await enc.exited;
    if (code !== 0) throw new Error('falha ao gravar o áudio separado: ' + enc.err.trim().split('\n').pop());
  };
  await Promise.all([finish(encV), finish(encM)]);
  fs.renameSync(outVoice + '.part.m4a', outVoice);
  fs.renameSync(outMusic + '.part.m4a', outMusic);
  send({ type: 'done' });
}

main().then(() => process.exit(0), (err) => { console.error(err && err.stack || err); send({ type: 'error', message: err.message }); process.exit(1); });
