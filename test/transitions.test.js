'use strict';
/**
 * Teste das transições e das animações de imagem: exporta um vídeo para cada tipo
 * e confere quadros no meio da transição (cores esperadas em pontos da tela).
 * Uso: node test/transitions.test.js [pasta-para-salvar-quadros]
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const ff = require('../engine/ffmpeg');
const { buildExport } = require('../engine/exportBuilder');
const TR = require('../engine/transitions');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-tr-'));
const keep = process.argv[2];
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, args, { stdio: 'pipe' });

function pixel(file, t, x, y) {
  const buf = execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=w=2:h=2:x=${x}:y=${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
  return [...buf.slice(0, 3)];
}
const near = (a, b, tol = 40) => a.every((v, i) => Math.abs(v - b[i]) <= tol);

async function main() {
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', F('red.mp4')]);
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', F('blue.mp4')]);
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1', F('logo.png')]);
  const media = [];
  for (const [id, n] of [['r', 'red.mp4'], ['b', 'blue.mp4'], ['l', 'logo.png']]) media.push({ id, path: F(n), name: n, ...(await ff.probe(F(n))) });
  const W = 640, H = 360;
  const base = (type, extra) => ({
    version: 1, canvas: { w: 1920, h: 1080, bg: '#000000' }, media,
    tracks: [{ id: 'i', kind: 'video' }, { id: 'v', kind: 'video' }],
    clips: [
      { id: 'A', trackId: 'v', mediaId: 'r', type: 'video', start: 0, length: 2, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1, fit: 'fit' } },
      { id: 'B', trackId: 'v', mediaId: 'b', type: 'video', start: 2, length: 2, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1, fit: 'fit' }, transition: type ? { type, dur: 1 } : undefined },
      ...(extra || []),
    ],
  });
  const results = [];
  for (const type of Object.keys(TR.TRANSITIONS)) {
    const proj = base(type);
    const out = F(type + '.mp4');
    const filterFile = F(type + '.txt');
    const built = buildExport(proj, { W, H, fps: 30, format: 'mp4', output: out, filterFile });
    fs.writeFileSync(filterFile, built.filter);
    try { sh(built.args); } catch (e) { console.error(built.filter); throw new Error(type + ': ' + String(e.stderr).slice(-800)); }
    // 25% e 75% da janela (1,5s a 2,5s)
    const c = [pixel(out, 1.75, 320, 180), pixel(out, 2.25, 320, 180), pixel(out, 1.75, 600, 180), pixel(out, 2.25, 40, 180)];
    results.push([type, c]);
    if (keep) {
      fs.mkdirSync(keep, { recursive: true });
      sh(['-y', '-v', 'error', '-ss', '1.4', '-i', out, '-vf', 'fps=7,scale=160:-2,tile=8x1', '-frames:v', '1', path.join(keep, type + '.png')]);
    }
  }
  const R = [255, 0, 0], B = [0, 0, 255], K = [0, 0, 0], Wh = [255, 255, 255];
  const get = (t) => results.find((r) => r[0] === t)[1];
  const mix = (a, b, k) => a.map((v, i) => v * (1 - k) + b[i] * k);
  // dissolver: 25% -> 25% azul por cima do vermelho
  assert(near(get('fade')[0], mix(R, B, 0.25)), 'fade 25% ' + get('fade')[0]);
  assert(near(get('fade')[1], mix(R, B, 0.75)), 'fade 75% ' + get('fade')[1]);
  assert(near(get('black')[0], mix(R, K, 0.5)), 'black 25% ' + get('black')[0]);
  assert(near(get('black')[1], mix(B, K, 0.5)), 'black 75% ' + get('black')[1]);
  assert(near(get('white')[1], mix(B, Wh, 0.5)), 'white 75% ' + get('white')[1]);
  // deslizar: a 25% (easing 0,0625) o azul cobre só a ponta direita
  assert(near(get('slide')[0], R) && near(get('slide')[2], B), 'slide ' + get('slide'));
  assert(near(get('push')[0], R) && near(get('push')[2], B), 'push ' + get('push'));
  // cortina: a 75% (easing 0,9375) a esquerda já é azul
  assert(near(get('wipe')[3], B), 'wipe ' + get('wipe'));
  assert(near(get('zoomBlur')[0], R) && near(get('zoomBlur')[1], B), 'zoomBlur ' + get('zoomBlur'));

  // prévia x exportação: mesmas expressões avaliadas no JS
  const pl = TR.plan(base('fade'));
  const mB = TR.motion(base('fade').clips[1], pl);
  assert(Math.abs(TR.motionAt(mB, 1.75).alpha - 0.25) < 1e-6);
  assert.strictEqual(pl.A.post, 0.5);
  assert.strictEqual(pl.B.pre, 0.5);

  // imagem com animação de entrada (surgir) e saída (deslizar)
  const img = { id: 'I', trackId: 'i', mediaId: 'l', type: 'image', start: 0.5, length: 2, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1, fit: 'fit' },
    anim: { in: { type: 'fade', dur: 1 }, out: { type: 'zoom', dur: 0.5 } } };
  img.transform.scale = 0.3;
  const proj = base(null, [img]);
  const out = F('img.mp4'), filterFile = F('img.txt');
  const built = buildExport(proj, { W, H, fps: 30, format: 'mp4', output: out, filterFile });
  fs.writeFileSync(filterFile, built.filter);
  sh(built.args);
  const y1 = pixel(out, 1.0, 320, 180), y2 = pixel(out, 1.8, 320, 180);
  // 0,5s dentro de 1s de "surgir": easeOut(0,5) = 0,875
  assert(near(y1, mix(R, [255, 255, 0], 0.875)), 'img fade ' + y1);
  assert(near(y2, [255, 255, 0]), 'img full ' + y2);
  if (keep) sh(['-y', '-v', 'error', '-ss', '1.4', '-i', out, '-vf', 'fps=7,scale=160:-2,tile=8x1', '-frames:v', '1', path.join(keep, 'image-anim.png')]);
  console.log('Transições OK:', results.map((r) => r[0]).join(', '));
  fs.rmSync(dir, { recursive: true, force: true });
}
main().catch((e) => { console.error(e.message || e); process.exit(1); });
