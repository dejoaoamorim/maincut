'use strict';
/**
 * Teste dos keyframes: a conta da prévia (valueAt / interpretador) bate com a expressão do
 * FFmpeg, e a exportação de verdade mostra posição, escala, opacidade e volume mudando.
 * Uso: node test/keyframes.test.js [pasta-para-salvar-quadros]
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const ff = require('../engine/ffmpeg');
const { buildExport } = require('../engine/exportBuilder');
const TR = require('../engine/transitions');
const KF = require('../engine/keyframes');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-kf-'));
const keep = process.argv[2];
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, args, { stdio: 'pipe' });

function pixel(file, t, x, y) {
  const buf = execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=w=2:h=2:x=${x}:y=${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  return [...buf.slice(0, 3)];
}
const near = (a, b, tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol);
const R = [255, 0, 0], Y = [255, 255, 0], K = [0, 0, 0];
const mix = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);

/** RMS de um trecho de um WAV 16 bits estéreo 48 kHz. */
function rms(wav, a, b) {
  const buf = fs.readFileSync(wav);
  const data = buf.indexOf(Buffer.from('data')) + 8;
  const i0 = data + Math.floor(a * 48000) * 4, i1 = data + Math.floor(b * 48000) * 4;
  let s = 0, n = 0;
  for (let i = i0; i < i1 && i + 1 < buf.length; i += 4) { const v = buf.readInt16LE(i) / 32768; s += v * v; n++; }
  return Math.sqrt(s / Math.max(1, n));
}

function exportProject(proj, name, format = 'mp4') {
  const out = F(name + '.' + format), filterFile = F(name + '.txt');
  const built = buildExport(proj, { W: 640, H: 360, fps: 30, format, output: out, filterFile });
  fs.writeFileSync(filterFile, built.filter);
  try { sh(built.args); } catch (e) { console.error(built.filter); throw new Error(name + ': ' + String(e.stderr).slice(-800)); }
  if (keep && format === 'mp4') {
    fs.mkdirSync(keep, { recursive: true });
    sh(['-y', '-v', 'error', '-i', out, '-vf', 'fps=3,scale=160:-2,tile=6x2', '-frames:v', '1', path.join(keep, name + '.png')]);
  }
  return out;
}

async function main() {
  // ---------- 1. prévia x exportação: mesma conta ----------
  const c = { id: 'k', start: 2, length: 4, transform: { x: 0.5, y: 0.5, scale: 1 }, keyframes: {
    x: [{ t: 0, v: 0.2, e: 'linear' }, { t: 1, v: 0.9, e: 'smooth' }, { t: 3, v: 0.1, e: 'linear' }],
    scale: [{ t: 0.5, v: 0.5 }, { t: 2.5, v: 2 }],
    opacity: [{ t: 1, v: 1, e: 'smooth' }, { t: 2, v: 0 }],
  } };
  for (let lt = -0.5; lt <= 4.5; lt += 0.05) {
    for (const p of ['x', 'scale', 'opacity']) {
      const js = KF.valueAt(c, p, lt);
      const ex = TR.evalExpr(KF.expr(c.keyframes[p], 't', c.start), c.start + lt);
      assert(Math.abs(js - ex) < 1e-4, `${p} em ${lt}: ${js} x ${ex}`);
    }
  }
  assert.strictEqual(KF.valueAt(c, 'x', -1), 0.2); // antes do primeiro: primeiro valor
  assert.strictEqual(KF.valueAt(c, 'x', 9), 0.1); // depois do último: último valor
  assert(Math.abs(KF.valueAt(c, 'x', 2) - 0.5) < 1e-9); // linear no meio
  assert.strictEqual(KF.refScale(c), 2);
  // movimento completo (o que a prévia desenha) = valores dos keyframes
  const mo = TR.motionAt(TR.motion(c, {}), c.start + 1.5);
  assert(Math.abs(mo.dx - (KF.valueAt(c, 'x', 1.5) - 0.5)) < 1e-4, 'dx ' + mo.dx);
  assert(Math.abs(mo.scale - KF.valueAt(c, 'scale', 1.5) / 2) < 1e-4, 'scale ' + mo.scale);
  assert(Math.abs(mo.alpha - KF.valueAt(c, 'opacity', 1.5)) < 1e-4, 'alpha ' + mo.alpha);
  assert.strictEqual(mo.tdx, 0); // o fundo desfocado não segue os keyframes

  // dividir no meio não muda a curva
  const left = JSON.parse(JSON.stringify(c)), right = JSON.parse(JSON.stringify(c));
  left.length = 1.7; right.start = c.start + 1.7; right.length = c.length - 1.7;
  KF.split(left, right, 1.7);
  for (const lt of [0.3, 1.2, 1.69]) assert(Math.abs(KF.valueAt(left, 'x', lt) - KF.valueAt(c, 'x', lt)) < 1e-9);
  for (const lt of [1.8, 2.6, 3.9]) assert(Math.abs(KF.valueAt(right, 'x', lt - 1.7) - KF.valueAt(c, 'x', lt)) < 1e-9);

  // criar, trocar e apagar
  const d = { transform: { x: 0.5, y: 0.5, scale: 1 }, opacity: 1 };
  KF.set(d, 'opacity', 0, 1); KF.set(d, 'opacity', 1, 0.2); KF.set(d, 'opacity', 1.001, 0.4);
  assert.strictEqual(d.keyframes.opacity.length, 2);
  assert.strictEqual(d.keyframes.opacity[1].v, 0.4);
  KF.remove(d, 'opacity', 0); KF.remove(d, 'opacity', 1);
  assert(!d.keyframes, 'sem keyframes, o campo some');
  assert.strictEqual(d.opacity, 0.4); // fica o último valor

  // ---------- 2. exportação: posição e escala ----------
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', F('red.mp4')]);
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1', F('sq.png')]);
  sh(['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=5:sample_rate=48000', '-ac', '2', F('tone.wav')]);
  const media = [];
  for (const [id, n] of [['r', 'red.mp4'], ['s', 'sq.png'], ['t', 'tone.wav']]) media.push({ id, path: F(n), name: n, ...(await ff.probe(F(n))) });
  const proj = (clips, tracks) => ({ version: 1, canvas: { w: 1920, h: 1080, bg: '#000000' }, media, tracks: tracks || [{ id: 'i', kind: 'video' }, { id: 'v', kind: 'video' }, { id: 'a', kind: 'audio' }], clips });
  const sq = (extra) => Object.assign({ id: 'S', trackId: 'i', mediaId: 's', type: 'image', start: 0.5, length: 3, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 0.25, fit: 'fit' }, opacity: 1 }, extra);

  // quadrado (360 px * escala) indo de x=0,2 a x=0,8 em 2 s e crescendo de 0,25 para 0,5
  const moving = sq({ keyframes: { x: [{ t: 0, v: 0.2 }, { t: 2, v: 0.8 }], scale: [{ t: 0, v: 0.25 }, { t: 2, v: 0.5 }] } });
  let out = exportProject(proj([moving]), 'posicao');
  // local 0,1: x = 0,23 (147 px), lado = 360*0,2625 = 94,5 px
  assert(near(pixel(out, 0.6, 147, 180), Y), 'pos início centro ' + pixel(out, 0.6, 147, 180));
  assert(near(pixel(out, 0.6, 210, 180), K), 'pos início fora ' + pixel(out, 0.6, 210, 180));
  assert(near(pixel(out, 0.6, 320, 180), K), 'pos início meio ' + pixel(out, 0.6, 320, 180));
  // local 1: x = 0,5 (320 px), lado = 135 px
  assert(near(pixel(out, 1.5, 320, 180), Y), 'pos meio ' + pixel(out, 1.5, 320, 180));
  assert(near(pixel(out, 1.5, 320 + 60, 180), Y) && near(pixel(out, 1.5, 320 + 75, 180), K), 'escala meio');
  // depois do último keyframe: parado em x = 0,8 (512 px), lado 180 px
  assert(near(pixel(out, 3.0, 512 - 85, 180), Y) && near(pixel(out, 3.0, 512 - 98, 180), K), 'pos fim');

  // ---------- 3. exportação: opacidade (quadrado amarelo sobre vídeo vermelho) ----------
  const fading = sq({ transform: { x: 0.5, y: 0.5, scale: 0.5, fit: 'fit' }, keyframes: { opacity: [{ t: 0, v: 0 }, { t: 2, v: 1 }] } });
  const red = { id: 'V', trackId: 'v', mediaId: 'r', type: 'video', start: 0, length: 4, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1, fit: 'fit' } };
  out = exportProject(proj([red, fading]), 'opacidade');
  assert(near(pixel(out, 0.5, 320, 180), R), 'opac 0 ' + pixel(out, 0.5, 320, 180));
  assert(near(pixel(out, 1.5, 320, 180), mix(R, Y, 0.5)), 'opac 50% ' + pixel(out, 1.5, 320, 180));
  assert(near(pixel(out, 3.0, 320, 180), Y), 'opac 100% ' + pixel(out, 3.0, 320, 180));

  // ---------- 4. exportação: volume (também com velocidade 2x) ----------
  for (const speed of [1, 2]) {
    const tone = { id: 'T', trackId: 'a', mediaId: 't', type: 'audio', start: 0.5, length: 2.4, inPoint: 0, speed,
      audio: { volume: 1, fadeIn: 0, fadeOut: 0 }, keyframes: { volume: [{ t: 0, v: 1 }, { t: 2, v: 0 }] } };
    out = exportProject(proj([tone]), 'volume' + speed, 'wav');
    const pre = rms(out, 0, 0.4), full = rms(out, 0.5, 0.6), half = rms(out, 1.45, 1.55), zero = rms(out, 2.6, 2.85);
    assert(pre < 0.001, `volume ${speed}x começa no lugar certo ${pre}`);
    assert(full > 0.03, `volume ${speed}x início ${full}`);
    assert(Math.abs(half / full - 0.5) < 0.06, `volume ${speed}x meio ${half / full}`);
    assert(zero < 0.01, `volume ${speed}x fim ${zero}`);
  }

  console.log('Keyframes OK: conta da prévia = expressão, posição, escala, opacidade e volume na exportação');
  fs.rmSync(dir, { recursive: true, force: true });
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
