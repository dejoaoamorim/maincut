'use strict';
/**
 * Exportar um trecho (engine/range.js): o arquivo do trecho precisa ser igual, quadro a quadro e no
 * som, ao mesmo pedaço da timeline exportada inteira — inclusive quando o trecho começa no meio de
 * uma transição, de um fade, de um GC animado ou de um clipe com keyframes ou velocidade mudada.
 * Uso: node test/range.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const { buildExport } = require('../engine/exportBuilder');
const { cutProject } = require('../engine/range');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-trecho-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, ['-y', '-v', 'error', ...args], { maxBuffer: 1 << 30 });
const W = 320, H = 180, FPS = 30, RATE = 8000;

/** Exporta e devolve os quadros (cinza) e o som (mono) decodificados. */
async function render(name, project, extra) {
  const textFiles = {};
  for (const c of project.clips) {
    if (c.type !== 'group') continue;
    // GC animado: os quadros a partir de cut.from, como a interface desenha
    const first = Math.round((c.cut ? c.cut.from : 0) * FPS), n = Math.ceil(c.length * FPS - 1e-6);
    const d = F(`${name}-${c.id}`);
    fs.mkdirSync(d);
    for (let i = 0; i < n; i++) fs.copyFileSync(F(`seq/f${String(first + i).padStart(5, '0')}.png`), path.join(d, `f${String(i).padStart(5, '0')}.png`));
    textFiles[c.id] = { pattern: path.join(d, 'f%05d.png'), frames: n };
  }
  const output = F(name + '.mp4'), filterFile = F(name + '.txt');
  const b = buildExport(project, { W, H, fps: FPS, format: 'mp4', encoder: 'libx264', output, filterFile, textFiles, ...extra });
  fs.writeFileSync(filterFile, b.filter);
  try { await ff.runWithProgress(b.args, b.total, () => {}).done; } catch (e) { console.error(b.filter, e.details); throw e; }
  const video = sh(['-i', output, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
  const pcm = sh(['-i', output, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
  return { video, audio: new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))) };
}

function compare(full, part, start, length) {
  const size = W * H, n = Math.round(length * FPS), f0 = Math.round(start * FPS);
  assert.strictEqual(part.video.length / size, n, 'número de quadros');
  const diff = (f, g) => {
    let sum = 0;
    for (let i = 0; i < size; i++) sum += Math.abs(part.video[f * size + i] - full.video[g * size + i]);
    return sum / size;
  };
  let worst = 0, total = 0;
  for (let f = 0; f < n; f++) {
    const d = diff(f, f0 + f);
    // o arredondamento da posição (até 2 px) aparece na conta; ainda assim o quadro certo
    // precisa ser mais parecido que os vizinhos
    if (d > 2) for (const o of [-1, 1]) assert(diff(f, f0 + f + o) > 1.2 * d, `quadro ${f} fora do lugar`);
    worst = Math.max(worst, d);
    total += d;
  }
  // volume do som em janelas de 50 ms
  const win = RATE / 20, a0 = Math.round(start * RATE);
  const rms = (a, o) => { let s = 0; for (let i = 0; i < win; i++) s += (a[o + i] || 0) ** 2; return Math.sqrt(s / win) / 32768; };
  let sound = 0;
  for (let o = 0; o + win <= length * RATE; o += win) sound = Math.max(sound, Math.abs(rms(part.audio, o) - rms(full.audio, a0 + o)));
  return { worst, mean: total / n, sound };
}

async function main() {
  // o som muda de volume o tempo todo: um trecho deslocado aparece na comparação
  const src = (vf, freq, out) => sh(['-f', 'lavfi', '-i', `${vf}=s=${W}x${H}:r=${FPS}:d=12`, '-f', 'lavfi', '-i', `aevalsrc='(0.3+0.2*sin(2*PI*0.7*t))*sin(2*PI*${freq}*t)':d=12`,
    '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', F(out)]);
  src('testsrc2', 440, 'a.mp4');
  src('testsrc', 660, 'b.mp4');
  fs.mkdirSync(F('seq'));
  sh(['-f', 'lavfi', '-i', `color=c=black@0:s=${W}x${H}:r=${FPS}:d=9,format=rgba,drawbox=x=20:y=140:w=20+t*25:h=20:color=white@1:t=fill:replace=1`, '-start_number', '0', F('seq/f%05d.png')]);
  const media = [];
  for (const id of ['a', 'b']) media.push({ id, path: F(id + '.mp4'), ...(await ff.probe(F(id + '.mp4'))) });

  const clip = (id, mediaId, start, length, extra) => ({ id, mediaId, trackId: 'v1', type: 'video', start, length, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1 }, audio: { volume: 1 }, ...extra });
  const project = {
    canvas: { w: 1920, h: 1080, bg: '#102030' }, media,
    tracks: [{ id: 't', kind: 'text' }, { id: 'v2', kind: 'video' }, { id: 'v1', kind: 'video' }, { id: 'a1', kind: 'audio' }],
    clips: [
      clip('c1', 'a', 0, 4, { inPoint: 1, audio: { volume: 0.8, fadeIn: 1 } }),
      clip('c2', 'b', 4, 4, { inPoint: 2, speed: 1.5, transition: { type: 'fade', dur: 1 }, audio: { volume: 1, fadeOut: 1.5 } }),
      clip('c3', 'a', 8, 3, { inPoint: 5, transition: { type: 'push', dur: 0.8 } }),
      clip('k', 'b', 1, 9, { trackId: 'v2', transform: { x: 0.8, y: 0.25, scale: 0.4 },
        keyframes: { x: [{ t: 0, v: 0.8 }, { t: 3, v: 0.2, e: 'smooth' }, { t: 8, v: 0.7 }], opacity: [{ t: 2, v: 1 }, { t: 6, v: 0.4 }], volume: [{ t: 1, v: 0.1 }, { t: 7, v: 1 }] } }),
      { id: 'g', type: 'group', trackId: 't', start: 1, length: 9, layers: [] },
      { id: 'm', mediaId: 'a', trackId: 'a1', type: 'audio', start: 6, length: 4, inPoint: 0, speed: 1, audio: { volume: 0.5, reverse: true } },
    ],
  };
  const before = JSON.stringify(project);
  const full = await render('inteiro', project);

  const cases = [
    ['clipe com keyframes e GC no meio', 2, 3.5, 0],
    ['meio do dissolver', 4.2, 5.2, 1.2],
    ['logo antes do dissolver', 3.3, 4.8, null],
    ['clipe acelerado, terminando no empurrar', 5.4, 8.1, 0],
    ['dentro do fade de saída e do áudio ao contrário', 7, 8.5, null],
    ['começo da timeline', 0, 1.5, 0],
    ['corte exato entre clipes', 8, 9, null],
    ['fim da timeline', 9, 11, null],
  ];
  const rendered = await Promise.all(cases.map(([, start, end], i) => {
    const cut = cutProject(project, { start, end }, FPS);
    return render('t' + i, cut.project, { lead: cut.lead, duration: cut.duration }).then((r) => ({ cut, r }));
  }));
  cases.forEach(([name, start, end, lead], i) => {
    const { cut, r } = rendered[i];
    if (lead !== null) assert(Math.abs(cut.lead - lead) < 1e-6, `${name}: sobra de ${cut.lead} s, esperado ${lead}`);
    const { worst, mean, sound } = compare(full, r, start, end - start);
    console.log(`${name}: ${start}–${end} s, sobra ${cut.lead.toFixed(2)} s, diferença na imagem ${mean.toFixed(2)} (máx. ${worst.toFixed(2)}) de 255, no som ${sound.toFixed(3)}`);
    assert(mean < 2.5 && worst < 10, `${name}: a imagem não bate com a timeline inteira (${mean}, ${worst})`);
    assert(sound < 0.03, `${name}: o som não bate com a timeline inteira (${sound})`);
  });
  assert.strictEqual(JSON.stringify(project), before, 'o projeto não pode ser alterado');

  // só entra o que aparece no trecho, e o clipe longo é lido a partir do ponto certo
  const long = { ...project, clips: [clip('x', 'a', 0, 3600, { inPoint: 5 }), clip('y', 'b', 3600, 10)] };
  const c = cutProject(long, { start: 1800, end: 1860 }, FPS);
  assert.deepStrictEqual(c.project.clips.map((k) => [k.id, k.start, k.inPoint]), [['x', 0, 1805]]);
  assert.strictEqual(c.lead, 0);
  // trecho num buraco da timeline: só o fundo
  const empty = cutProject({ ...project, clips: [clip('x', 'a', 0, 1), clip('y', 'b', 5, 1)] }, { start: 2, end: 3 }, FPS);
  const hole = await render('buraco', empty.project, { lead: empty.lead, duration: empty.duration });
  assert.strictEqual(hole.video.length / (W * H), 30);
  console.log('OK — trecho igual à timeline inteira');
  fs.rmSync(dir, { recursive: true, force: true });
}

main().catch((e) => { console.error('FALHOU:', e.message, dir); process.exit(1); });
