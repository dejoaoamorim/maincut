'use strict';
/**
 * Exportação em partes (engine/chunks.js): o arquivo precisa ser igual, quadro a quadro e no som,
 * ao que sai num comando só — com transições, animações, GC animado, legendas, velocidade, reverso,
 * movimento suave e trecho marcado no meio de um efeito. E, com centenas de clipes, cada parte
 * abre só alguns deles.
 * Uso: node test/chunks.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const reverse = require('../engine/reverse');
const smooth = require('../engine/smooth');
const { cutProject } = require('../engine/range');
const { exportProject, needsParts, splitVideo, splitAudio, videoPart, MAX_CLIPS } = require('../engine/chunks');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-partes-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, ['-y', '-v', 'error', ...args], { maxBuffer: 1 << 30 });
const W = 320, H = 180, FPS = 30, RATE = 8000, SIZE = W * H;

async function render(name, project, opts, how) {
  const job = F(name);
  fs.mkdirSync(job);
  const o = { W, H, fps: FPS, format: 'mp4', encoder: 'libx264', output: F(`${name}.${opts.format || 'mp4'}`), ...opts };
  const progress = [];
  o.reversed = await reverse.forExport(project, o, job, () => {}).done;
  o.smoothed = await smooth.forExport(project, o, o.reversed, job, () => {}).done;
  await exportProject(project, o, job, { ...how, onProgress: (p) => progress.push(p) }).done
    .catch((e) => { console.error(e.details); throw e; });
  for (let i = 1; i < progress.length; i++) assert(progress[i] >= progress[i - 1] - 1e-9, name + ': o andamento voltou para trás');
  assert(progress[progress.length - 1] > 0.9, name + ': o andamento não chegou ao fim');
  const audio = sh(['-i', o.output, '-vn', '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-']);
  return {
    file: o.output,
    video: /mp3|wav/.test(o.format) ? null : sh(['-i', o.output, '-f', 'rawvideo', '-pix_fmt', 'gray', '-']),
    audio: new Int16Array(audio.buffer.slice(audio.byteOffset, audio.byteOffset + (audio.length & ~1))),
  };
}

function same(name, a, b, frames, maxSound) {
  let worst = 0, sum = 0;
  if (a.video) {
    assert.strictEqual(a.video.length / SIZE, frames, name + ': quadros no comando só');
    assert.strictEqual(b.video.length / SIZE, frames, name + ': quadros em partes');
    const diff = (f, g) => { let s = 0; for (let i = 0; i < SIZE; i++) s += Math.abs(b.video[f * SIZE + i] - a.video[g * SIZE + i]); return s / SIZE; };
    for (let f = 0; f < frames; f++) {
      const d = diff(f, f);
      if (d > 2) for (const g of [f - 1, f + 1]) if (g >= 0 && g < frames) assert(diff(f, g) > 1.2 * d, `${name}: quadro ${f} fora do lugar (${d.toFixed(2)})`);
      worst = Math.max(worst, d); sum += d;
    }
    assert(worst < 10 && sum / frames < 2.5, `${name}: imagem diferente (${worst}, ${sum / frames})`);
  }
  // som amostra por amostra: qualquer emenda ou atraso aparece
  const n = Math.min(a.audio.length, b.audio.length);
  assert(Math.abs(a.audio.length - b.audio.length) < RATE / 20, `${name}: duração do som ${a.audio.length} x ${b.audio.length}`);
  let sound = 0;
  for (let i = 0; i < n; i++) sound = Math.max(sound, Math.abs(a.audio[i] - b.audio[i]) / 32768);
  assert(sound <= maxSound, `${name}: som diferente (${sound})`);
  console.log(`${name}: diferença na imagem ${(sum / (frames || 1)).toFixed(2)} (máx. ${worst.toFixed(2)}) de 255, no som ${sound.toFixed(5)}`);
}

async function main() {
  const src = (vf, freq, out) => sh(['-f', 'lavfi', '-i', `${vf}=s=${W}x${H}:r=${FPS}:d=12`, '-f', 'lavfi', '-i', `aevalsrc='(0.3+0.2*sin(2*PI*0.7*t))*sin(2*PI*${freq}*t)':d=12`,
    '-c:v', 'libx264', '-crf', '12', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', F(out)]);
  src('testsrc2', 440, 'a.mp4');
  src('testsrc', 660, 'b.mp4');
  fs.mkdirSync(F('seq'));
  sh(['-f', 'lavfi', '-i', `color=c=black@0:s=${W}x${H}:r=${FPS}:d=9,format=rgba,drawbox=x=20:y=140:w=20+t*25:h=20:color=white@1:t=fill:replace=1`, '-start_number', '0', F('seq/f%05d.png')]);
  sh(['-f', 'lavfi', '-i', `color=c=black@0:s=${W}x${H},format=rgba`, '-frames:v', '1', F('blank.png')]);
  for (const [i, c] of ['red', 'lime', 'yellow'].entries()) sh(['-f', 'lavfi', '-i', `color=c=black@0:s=${W}x${H},format=rgba,drawbox=x=${60 * i + 60}:y=90:w=50:h=25:color=${c}@1:t=fill:replace=1`, '-frames:v', '1', F(`leg${i}.png`)]);
  const media = [];
  for (const id of ['a', 'b']) media.push({ id, path: F(id + '.mp4'), ...(await ff.probe(F(id + '.mp4'))) });

  const clip = (id, mediaId, start, length, extra) => ({ id, mediaId, trackId: 'v1', type: 'video', start, length, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1 }, audio: { volume: 1 }, ...extra });
  const sub = (i, start, length) => ({ id: 's' + i, type: 'text', trackId: 'leg', start, length });
  const project = {
    canvas: { w: 1920, h: 1080, bg: '#102030' }, media,
    tracks: [{ id: 'leg', kind: 'text', subtitles: true }, { id: 't', kind: 'text' }, { id: 'v2', kind: 'video' }, { id: 'v1', kind: 'video' }, { id: 'a1', kind: 'audio' }],
    clips: [
      clip('c1', 'a', 0, 4, { inPoint: 1, audio: { volume: 0.8, fadeIn: 1 } }),
      clip('c2', 'b', 4, 4, { inPoint: 2, speed: 1.5, transition: { type: 'fade', dur: 1 }, audio: { volume: 1, fadeOut: 1.5 } }),
      clip('c3', 'a', 8, 3, { inPoint: 5, transition: { type: 'push', dur: 0.8 } }),
      clip('c4', 'b', 11, 2, { inPoint: 3, reverse: true, audio: { volume: 0.7, reverse: true } }),
      clip('c5', 'a', 13, 3, { inPoint: 2, speed: 0.5, smooth: 'blend', anim: { out: { type: 'fade', dur: 0.5 } } }),
      clip('c6', 'b', 16.5, 2.5, { inPoint: 1.2345 }),
      clip('k', 'b', 1, 11, { trackId: 'v2', transform: { x: 0.8, y: 0.25, scale: 0.4 },
        keyframes: { x: [{ t: 0, v: 0.8 }, { t: 3, v: 0.2, e: 'smooth' }, { t: 8, v: 0.7 }], opacity: [{ t: 2, v: 1 }, { t: 6, v: 0.4 }], volume: [{ t: 1, v: 0.1 }, { t: 7, v: 1 }] } }),
      { id: 'g', type: 'group', trackId: 't', start: 1, length: 9, layers: [] },
      sub(0, 2, 1.5), sub(1, 4.2, 3), sub(2, 12.5, 4),
      { id: 'm', mediaId: 'a', trackId: 'a1', type: 'audio', start: 6, length: 4, inPoint: 0, speed: 1, audio: { volume: 0.5, reverse: true } },
      { id: 'm2', mediaId: 'b', trackId: 'a1', type: 'audio', start: 10.1234, length: 7, inPoint: 1, speed: 1, audio: { volume: 0.6 } },
    ],
  };
  const textFiles = { g: { pattern: F('seq/f%05d.png'), frames: 270 }, s0: F('leg0.png'), s1: F('leg1.png'), s2: F('leg2.png'), __blank: F('blank.png') };
  const before = JSON.stringify(project);
  const one = { parts: false }, many = { parts: true, maxClips: 2, maxAudio: 2 };

  // o mesmo projeto, inteiro e em partes, e um trecho que começa no meio do dissolver
  const cut = cutProject({ ...project, clips: project.clips.filter((c) => c.id !== 'g') }, { start: 4.2, end: 14.7 }, FPS);
  assert(cut.lead > 0);
  const range = { lead: cut.lead, duration: cut.duration, textFiles };
  const jobs = {
    whole1: render('inteiro', project, { textFiles }, one), whole2: render('partes', project, { textFiles }, many),
    cut1: render('trecho', cut.project, range, one), cut2: render('trecho-partes', cut.project, range, many),
    webm: render('webm', project, { textFiles, format: 'webm' }, many),
    wav1: render('som', project, { textFiles, format: 'wav' }, one), wav2: render('som-partes', project, { textFiles, format: 'wav' }, many),
  };
  const r = {};
  for (const k of Object.keys(jobs)) r[k] = await jobs[k];
  same('timeline inteira', r.whole1, r.whole2, 570, 0.08); // o AAC arredonda cada arquivo de um jeito; a conta exata é a do WAV
  same('trecho no meio do dissolver', r.cut1, r.cut2, 315, 0.08);
  same('só o som, sem compressão', r.wav1, r.wav2, 0, 0.001);
  assert.strictEqual(r.webm.video.length / SIZE, 570, 'webm: quadros');
  assert(Math.abs(r.wav2.audio.length / RATE - 19) < 0.1, 'wav: duração');
  assert.strictEqual(JSON.stringify(project), before, 'o projeto não pode ser alterado');

  // os quadros saem a intervalos iguais, inclusive nas emendas
  const pts = execFileSync(ff.FFPROBE, ['-v', 'error', '-select_streams', 'v', '-show_entries', 'packet=pts_time', '-of', 'csv=p=0', r.whole2.file]).toString().trim().split(/\s+/).map(parseFloat).sort((x, y) => x - y);
  pts.forEach((t, i) => assert(Math.abs(t - pts[0] - i / FPS) < 0.001, `quadro ${i} em ${t}`));

  // timeline do tamanho de um documentário: entrevista comprida embaixo e centenas de cortes
  const big = { ...project, clips: [clip('fala', 'a', 0, 2000, { trackId: 'v1' })] };
  for (let i = 0; i < 400; i++) big.clips.push(clip('x' + i, 'b', i * 5, i % 3 ? 5 : 3, { trackId: 'v2' }));
  assert(needsParts(big, { format: 'mp4' }) && needsParts(big, { format: 'mp3' }));
  assert(!needsParts({ ...project, clips: project.clips.slice(0, 3) }, { format: 'mp4' }));
  const opts = { fps: FPS, textFiles: {} };
  const list = splitVideo(big, { length: 2000, fps: FPS });
  assert.strictEqual(list[0].from, 0);
  assert.strictEqual(list[list.length - 1].to, 60000);
  list.forEach((p, i) => {
    if (i) assert.strictEqual(p.from, list[i - 1].to);
    assert(videoPart(big, opts, p).project.clips.length <= MAX_CLIPS, 'parte com clipes demais');
  });
  assert(list.length < 80, 'partes demais: ' + list.length);
  const groups = splitAudio(big.clips);
  assert.strictEqual(groups.reduce((s, g) => s + g.clips.length, 0), 401);
  assert(groups.every((g) => g.clips.length <= 25));

  // cancelar no meio encerra tudo
  const o = { W, H, fps: FPS, format: 'mp4', encoder: 'libx264', output: F('cancelado.mp4'), textFiles };
  const plain = { ...project, clips: project.clips.filter((c) => !c.reverse && !c.smooth) };
  const job = exportProject(plain, o, dir, many);
  setTimeout(job.cancel, 300);
  await assert.rejects(job.done, (e) => e.cancelled === true);
  assert(!fs.existsSync(o.output));

  console.log(`OK — em partes igual ao comando só (${list.length} partes para 401 clipes)`);
  fs.rmSync(dir, { recursive: true, force: true });
}

main().catch((e) => { console.error('FALHOU:', e.message, dir); process.exit(1); });
