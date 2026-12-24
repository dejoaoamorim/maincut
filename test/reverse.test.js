'use strict';
/**
 * Vídeo em reverso (engine/reverse.js e engine/clip-time.js): o clipe invertido precisa sair com os
 * mesmos quadros do normal, na ordem contrária, sem pular nem repetir nas emendas dos pedaços.
 * Uso: node test/reverse.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const T = require('../engine/clip-time');
const reverse = require('../engine/reverse');
const { buildExport } = require('../engine/exportBuilder');
const { cutProject } = require('../engine/range');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-reverso-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, ['-y', '-v', 'error', ...args], { maxBuffer: 1 << 30 });
const W = 320, H = 180, RATE = 8000, SIZE = W * H;

const gray = (file) => sh(['-i', file, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
const diff = (a, i, b, j) => {
  let s = 0;
  for (let k = 0; k < SIZE; k += 3) s += Math.abs(a[i * SIZE + k] - b[j * SIZE + k]);
  return s / (SIZE / 3);
};
/** O quadro i de `a` é o quadro want(i) de `b` (e não um vizinho)? */
function sameFrames(a, b, want, label) {
  const n = a.length / SIZE, m = b.length / SIZE;
  for (let i = 0; i < n; i++) {
    const near = [-2, -1, 0, 1, 2].map((d) => want(i) + d).filter((j) => j >= 0 && j < m);
    const best = near.reduce((p, j) => (diff(a, i, b, j) < diff(a, i, b, p) ? j : p));
    assert.strictEqual(best, want(i), `${label}: quadro ${i} deveria ser o ${want(i)}, é o ${best}`);
  }
}

let seq = 0;
async function render(project, fps = 30, extra = {}) {
  const work = F('exp' + seq++);
  fs.mkdirSync(work);
  const o = { W, H, fps, format: 'mp4', encoder: 'libx264', output: path.join(work, 'out.mp4'), filterFile: path.join(work, 'f.txt'), ...extra };
  o.reversed = await reverse.forExport(project, o, work, () => {}).done;
  const b = buildExport(project, o);
  fs.writeFileSync(o.filterFile, b.filter);
  try { await ff.runWithProgress(b.args, b.total, () => {}).done; } catch (e) { console.error(b.filter, e.details); throw e; }
  const pcm = sh(['-i', o.output, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
  return { video: gray(o.output), audio: new Int16Array(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + (pcm.length & ~1))) };
}
const rms = (a, t, len = 0.1) => {
  let s = 0;
  const o = Math.round(t * RATE), n = Math.round(len * RATE);
  for (let i = 0; i < n; i++) s += (a[o + i] || 0) ** 2;
  return Math.sqrt(s / n) / 32768;
};

async function main() {
  // contas de tempo
  const c = { type: 'video', reverse: true, inPoint: 2, length: 3, speed: 2 };
  assert.strictEqual(T.at(c, 0), 8);
  assert.strictEqual(T.at(c, 3), 2);
  assert.strictEqual(T.trimmedIn(c, 1, 0), 2, 'tirar o começo no reverso tira o fim do arquivo');
  assert.strictEqual(T.trimmedIn(c, 0, 1), 4);
  assert.deepStrictEqual(T.room(c, 10), { head: 1, tail: 1 });
  assert.strictEqual(T.trimmedIn({ ...c, reverse: false }, 1, 0), 4);

  const src = (rate, name, extra = [], d = 13) => sh(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=${rate}:d=${d}`,
    '-f', 'lavfi', '-i', "aevalsrc='(0.05+0.05*t)*sin(2*PI*440*t)':d=13", '-c:v', 'libx264', '-crf', '12', '-g', '250', '-pix_fmt', 'yuv420p', '-c:a', 'aac', ...extra, F(name)]);
  src('30', 'a.mp4');
  src('30000/1001', 'ntsc.mp4');
  src('30', 'curto.mp4', [], 5); // o som continua depois do fim da imagem
  const media = {};
  for (const n of ['a', 'ntsc', 'curto']) media[n] = { id: n, name: n, path: F(n + '.mp4'), ...(await ff.probe(F(n + '.mp4'))) };

  // a cópia invertida, em mais de um pedaço, em cada taxa de quadros
  for (const n of ['a', 'ntsc']) {
    for (const full of [true, false]) {
      let last = 0;
      const r = await reverse.render({ file: media[n].path, out: F(`${n}-${full}.mp4`), from: 1, to: 12.5, info: media[n], full }, (p) => { assert(p >= last - 1e-6); last = p; }).done;
      const all = gray(media[n].path), rev = gray(r.path);
      const end = Math.round(r.to * media[n].fps);
      assert.strictEqual(rev.length / SIZE, Math.round((r.to - r.from) * media[n].fps));
      sameFrames(rev, all, (i) => end - 1 - i, `cópia ${n} ${full ? 'da exportação' : 'da prévia'}`);
      assert.strictEqual(last, 1);
    }
  }
  assert(!fs.readdirSync(dir).some((f) => /pedaco|\.h264$/.test(f)), 'sobraram arquivos temporários');
  // imagem mais curta que o som: segura o último quadro no começo, e o resto não sai do lugar
  {
    const r = await reverse.render({ file: media.curto.path, out: F('curto-rev.mp4'), from: 0, to: 13, info: media.curto, full: true }).done;
    const all = gray(media.curto.path), rev = gray(r.path);
    assert.strictEqual(rev.length / SIZE, 390);
    sameFrames(rev, all, (i) => Math.min(149, 389 - i), 'imagem mais curta que o som');
  }
  console.log('OK  cópia invertida quadro a quadro (30 e 29,97 fps, emendas, imagem mais curta que o som)');

  // exportação: normal x reverso
  const project = (clip, m = 'a') => ({
    media: Object.values(media), canvas: { w: 1920, h: 1080, bg: '#000000' }, tracks: [{ id: 'v1', kind: 'video' }],
    clips: [{ id: 'c', type: 'video', mediaId: m, trackId: 'v1', start: 0, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1 }, audio: { volume: 1 }, ...clip }],
  });
  const back = { reverse: true, audio: { volume: 1, reverse: true } };
  const normal = await render(project({ inPoint: 1, length: 4 }));
  const rev = await render(project({ inPoint: 1, length: 4, ...back }));
  assert.strictEqual(rev.video.length / SIZE, 120);
  sameFrames(rev.video, normal.video, (i) => 119 - i, 'exportação');
  for (const t of [0.2, 1, 2, 3, 3.7]) {
    const a = rms(rev.audio, t), b = rms(normal.audio, 4 - t - 0.1);
    assert(Math.abs(a - b) < 0.01, `som em ${t}s: ${a.toFixed(3)} x ${b.toFixed(3)}`);
  }
  // só a imagem ao contrário: o som fica como era
  const mute = await render(project({ inPoint: 1, length: 4, reverse: true }));
  sameFrames(mute.video, normal.video, (i) => 119 - i, 'só a imagem');
  assert(Math.abs(rms(mute.audio, 0.5) - rms(normal.audio, 0.5)) < 0.005, 'o som não podia mudar');
  console.log('OK  exportação em reverso, com o som invertido e com o som normal');

  // dividido no meio, as duas partes juntas dão o mesmo vídeo
  const whole = project({ inPoint: 1, length: 4, ...back }).clips[0];
  const left = { ...whole, id: 'l', length: 1.5, inPoint: T.trimmedIn(whole, 0, 2.5) };
  const right = { ...whole, id: 'r', start: 1.5, length: 2.5, inPoint: T.trimmedIn(whole, 1.5, 0) };
  const cut = await render({ ...project({}), clips: [left, right] });
  sameFrames(cut.video, rev.video, (i) => i, 'clipe dividido');
  console.log('OK  clipe em reverso dividido');

  // velocidade 2x e trecho marcado (I/O)
  const fast = project({ inPoint: 1, length: 4, speed: 2, ...back });
  const full = await render(fast);
  const all = gray(media.a.path);
  for (let i = 0; i < 120; i += 7) {
    const want = 269 - i * 2; // o trecho termina em 9 s
    const near = [-3, -2, -1, 0, 1, 2, 3].map((d) => want + d).filter((j) => j < 390);
    const best = near.reduce((p, j) => (diff(full.video, i, all, j) < diff(full.video, i, all, p) ? j : p));
    assert(Math.abs(best - want) <= 1, `2x: quadro ${i} é o ${best} do arquivo, esperado ${want}`);
  }
  const part = cutProject(fast, { start: 1, end: 2.5 }, 30);
  assert.strictEqual(part.lead, 0, 'o reverso pode ser cortado em qualquer ponto');
  const pr = await render(part.project, 30, { lead: part.lead, duration: part.duration });
  assert.strictEqual(pr.video.length / SIZE, 45);
  sameFrames(pr.video, full.video, (i) => 30 + i, 'trecho marcado');
  assert(Math.abs(rms(pr.audio, 0.5) - rms(full.audio, 1.5)) < 0.01, 'som do trecho');
  console.log('OK  velocidade 2x e exportação de um trecho');

  // área que segue o objeto: o caminho também volta
  const kf = [[1, 0, 0.2], [3, 0.6, 0.2], [5, 0.2, 0.6]];
  const { pathExpr, areaPos } = require('../engine/areas');
  const ar = { w: 0.2, h: 0.2, track: { kf } };
  const ev = (e, t) => new Function('t', 'clip', 'max', 'min', 'return ' + e)(t, (v, a, b) => Math.min(b, Math.max(a, v)), Math.max, Math.min);
  const cl = { type: 'video', reverse: true, inPoint: 1, length: 2, speed: 2 };
  for (const t of [0, 0.3, 1, 1.4, 2]) {
    assert(Math.abs(ev(pathExpr(ar, 1, 1, 2, 0, T.outPoint(cl)), t) - areaPos(ar, T.at(cl, t)).x) < 1e-3, `área em ${t}s`);
  }
  await render(project({ inPoint: 1, length: 4, ...back, areas: [{ id: 'x', type: 'blur', x: 0, y: 0.2, w: 0.2, h: 0.2, track: { kf } }], transition: { type: 'fade', dur: 0.5 } }));
  console.log('OK  área que segue o objeto');

  // 10 bits e GIF com transparência
  sh(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=1`, '-c:v', 'libx265', '-x265-params', 'log-level=error', '-pix_fmt', 'yuv420p10le', F('dez.mp4')]);
  const ten = await reverse.render({ file: F('dez.mp4'), out: F('dez-rev.mp4'), from: 0, to: 1, info: await ff.probe(F('dez.mp4')), full: true }).done;
  assert.strictEqual((await ff.probe(ten.path)).bitDepth, 10, 'mantém os 10 bits');
  // o formato em que o app guarda o GIF animado
  sh(['-f', 'lavfi', '-i', 'color=c=black@0:s=160x90:r=10:d=1,format=rgba,drawbox=x=0:y=0:w=80:h=90:color=red@1:t=fill:replace=1',
    '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', F('gif.webm')]);
  const gif = F('gif.webm');
  const g = await reverse.render({ file: gif, out: F('gif-rev.webm'), from: 0, to: 1, info: { ...(await ff.probe(gif)), alpha: true }, full: true }).done;
  const px = sh(['-c:v', 'libvpx-vp9', '-i', g.path, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-']);
  assert(px[(45 * 160 + 40) * 4 + 3] > 200 && px[(45 * 160 + 120) * 4 + 3] < 50, 'mantém a transparência');
  console.log('OK  10 bits e transparência');

  // cancelar não deixa arquivo para trás
  const job = reverse.render({ file: media.a.path, out: F('cancelado.mp4'), from: 0, to: 13, info: media.a, full: true });
  setTimeout(job.cancel, 50);
  await assert.rejects(job.done, (e) => e.cancelled === true);
  assert(!fs.readdirSync(dir).some((f) => f.startsWith('cancelado')), 'sobrou arquivo do cancelamento');
  console.log('OK  cancelamento');
  fs.rmSync(dir, { recursive: true, force: true });
}
main().catch((e) => { console.error(e); process.exit(1); });
