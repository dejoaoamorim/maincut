'use strict';
/**
 * maincut — legendas automáticas (IA local, modelo NVIDIA Parakeet TDT 0.6B v3 via sherpa-onnx).
 * Roda num processo à parte (Electron em modo Node) para não travar o app.
 *
 * Para cada trecho pedido: o FFmpeg decodifica o áudio (16 kHz, mono), o detector de voz
 * (Silero VAD) separa as falas e o Parakeet transcreve cada fala com pontuação e o tempo
 * de cada palavra.
 *
 * argv: <arquivo-do-pedido.json>
 *   { modelDir, ffmpeg, threads?, segments: [{ file, from, dur }] }
 * Mensagens: { type:'progress', p } · { type:'done', segments: [{ words: [{ w, s, e }] }] }
 * Os tempos das palavras são em segundos a partir de `from` (tempo do arquivo).
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const SR = 16000;
const send = (m) => { if (process.send) process.send(m); else if (m.type !== 'progress') console.log(JSON.stringify(m)); };

function decode(ffmpeg, file, from, dur) {
  return new Promise((resolve, reject) => {
    const args = ['-v', 'error', '-ss', String(Math.max(0, from || 0))];
    if (dur > 0) args.push('-t', String(dur));
    args.push('-i', file, '-vn', '-ac', '1', '-ar', String(SR), '-af', 'highpass=f=60', '-f', 'f32le', '-');
    const p = spawn(ffmpeg, args, { windowsHide: true });
    const parts = [];
    let err = '';
    p.stdout.on('data', (d) => parts.push(d));
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.on('error', reject);
    p.on('close', (code) => {
      if (code !== 0) return reject(new Error('não foi possível ler o áudio: ' + err.trim().split('\n').pop()));
      const buf = Buffer.concat(parts);
      const n = Math.floor(buf.length / 4);
      const out = new Float32Array(n);
      for (let i = 0; i < n; i++) out[i] = buf.readFloatLE(i * 4);
      resolve(out);
    });
  });
}

/**
 * Junta os pedaços (tokens) do modelo em palavras. Um pedaço que começa com espaço abre
 * uma palavra nova; pontuação gruda na palavra anterior.
 */
function tokensToWords(r, offset, chunkEnd) {
  const words = [];
  const toks = r.tokens || [], ts = r.timestamps || [], du = r.durations || [];
  let space = false; // o modelo escreve números como um espaço sozinho seguido dos dígitos
  for (let i = 0; i < toks.length; i++) {
    const tok = toks[i];
    const s = offset + (ts[i] || 0);
    const e = offset + (ts[i] || 0) + (du[i] > 0 ? du[i] : 0.08);
    const starts = space || /^\s/.test(tok) || !words.length;
    const piece = tok.replace(/^\s+/, '');
    space = !piece && /\s/.test(tok);
    if (!piece) continue;
    if (starts && !/^[.,!?;:…)»”"]+$/.test(piece)) words.push({ w: piece, s, e });
    else { const last = words[words.length - 1]; if (last) { last.w += piece; last.e = Math.max(last.e, e); } else words.push({ w: piece, s, e }); }
  }
  // o fim de uma palavra não passa do começo da próxima nem do fim da fala
  for (let i = 0; i < words.length; i++) {
    const nx = words[i + 1];
    if (nx) words[i].e = Math.min(Math.max(words[i].e, words[i].s + 0.05), nx.s);
    else words[i].e = Math.min(Math.max(words[i].e, words[i].s + 0.05), chunkEnd);
  }
  return words;
}

async function main() {
  const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const sherpa = require('sherpa-onnx-node');
  const md = job.modelDir;
  const threads = job.threads || Math.max(1, Math.min(8, require('os').cpus().length - 1));
  const rec = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: SR, featureDim: 80 },
    modelConfig: {
      transducer: { encoder: path.join(md, 'encoder.int8.onnx'), decoder: path.join(md, 'decoder.int8.onnx'), joiner: path.join(md, 'joiner.int8.onnx') },
      tokens: path.join(md, 'tokens.txt'),
      numThreads: threads,
      modelType: 'nemo_transducer',
    },
  });
  const vadCfg = {
    sileroVad: { model: path.join(md, 'silero_vad.onnx'), threshold: 0.45, minSilenceDuration: 0.35, minSpeechDuration: 0.2, maxSpeechDuration: 18, windowSize: 512 },
    sampleRate: SR, numThreads: 1, debug: false,
  };

  const totalDur = job.segments.reduce((a, s) => a + (s.dur || 0), 0) || 1;
  let doneDur = 0;
  const results = [];
  for (const seg of job.segments) {
    const samples = await decode(job.ffmpeg, seg.file, seg.from, seg.dur);
    const vad = new sherpa.Vad(vadCfg, 60);
    const chunks = [];
    const W = 512;
    const drain = () => { while (!vad.isEmpty()) { const f = vad.front(false); chunks.push({ start: f.start, samples: Float32Array.from(f.samples) }); vad.pop(); } };
    for (let i = 0; i + W <= samples.length; i += W) { vad.acceptWaveform(samples.subarray(i, i + W)); drain(); }
    vad.flush(); drain();

    const words = [];
    const segLen = samples.length / SR;
    for (let ci = 0; ci < chunks.length; ci++) {
      const ch = chunks[ci];
      // um respiro antes e depois da fala ajuda o modelo nas primeiras e últimas sílabas
      const pad = Math.round(0.15 * SR);
      const a = Math.max(0, ch.start - pad), b = Math.min(samples.length, ch.start + ch.samples.length + pad);
      const st = rec.createStream();
      st.acceptWaveform({ samples: samples.subarray(a, b), sampleRate: SR });
      rec.decode(st);
      const r = rec.getResult(st);
      words.push(...tokensToWords(r, a / SR, b / SR));
      send({ type: 'progress', p: Math.min(0.99, (doneDur + (seg.dur || segLen) * ((ci + 1) / chunks.length)) / totalDur) });
    }
    doneDur += seg.dur || segLen;
    results.push({ words: words.map((w) => ({ w: w.w, s: Math.round(w.s * 1000) / 1000, e: Math.round(w.e * 1000) / 1000 })) });
    send({ type: 'progress', p: Math.min(0.99, doneDur / totalDur) });
  }
  send({ type: 'done', segments: results });
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { console.error(err && err.stack || err); send({ type: 'error', message: err.message }); process.exit(1); });
}
module.exports = { tokensToWords };
