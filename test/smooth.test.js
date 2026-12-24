'use strict';
/**
 * Movimento suave (engine/smooth.js, smooth-worker.js e flow.js). Um quadrado texturizado anda 6 pontos
 * por quadro: na câmera lenta, o fluxo óptico precisa colocá-lo no meio do caminho e a mesclagem
 * precisa mostrar os dois quadros; no acelerado, os quadros que sumiriam entram na conta.
 * Uso: node test/smooth.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const T = require('../engine/clip-time');
const smooth = require('../engine/smooth');
const reverse = require('../engine/reverse');
const { recipe } = require('../engine/smooth-worker');
const { buildExport } = require('../engine/exportBuilder');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-suave-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, ['-y', '-v', 'error', ...args], { maxBuffer: 1 << 30 });
const W = 480, H = 270, SIZE = W * H;
const gray = (file) => sh(['-i', file, '-fps_mode', 'passthrough', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
const count = (buf) => buf.length / SIZE;
const X = (t) => 20 + 180 * t; // canto do quadrado, em pontos

/** Vídeo com o quadrado na posição X(t), em `fps` quadros por segundo. */
function square(name, fps, secs, extra = []) {
  sh(['-f', 'lavfi', '-i', `color=c=0x404040:s=${W}x${H}:r=${fps}:d=${secs}`, '-f', 'lavfi', '-i', `testsrc=s=80x80:r=${fps}:d=${secs}`,
    '-filter_complex', `[1]trim=end_frame=1,loop=-1:1,setpts=N/${fps}/TB[q];[0][q]overlay=x='20+180*t':y=90:eval=frame:shortest=1`, '-t', String(secs),
    '-c:v', 'libx264', '-crf', '6', '-pix_fmt', 'yuv420p', ...extra, F(name)]);
  return F(name);
}
/** Erro médio na faixa do quadrado entre o quadro i de `a` e o quadro j de `b`. */
function diff(a, i, b, j) {
  let s = 0, n = 0;
  for (let y = 85; y < 175; y++) for (let x = 0; x < W; x++, n++) s += Math.abs(a[i * SIZE + y * W + x] - b[j * SIZE + y * W + x]);
  return s / n;
}

let seq = 0;
async function exportar(project, fps, extra = {}) {
  const work = F('exp' + seq++);
  fs.mkdirSync(work);
  const o = { W, H, fps, format: 'mp4', encoder: 'libx264', output: path.join(work, 'out.mp4'), filterFile: path.join(work, 'f.txt'), ...extra };
  o.reversed = await reverse.forExport(project, o, work, () => {}).done;
  o.smoothed = await smooth.forExport(project, o, o.reversed, work, () => {}).done;
  const b = buildExport(project, o);
  fs.writeFileSync(o.filterFile, b.filter);
  try { await ff.runWithProgress(b.args, b.total, () => {}).done; } catch (e) { console.error(b.filter, e.details); throw e; }
  assert(!fs.readdirSync(work).some((n) => /pedaco|h264/.test(n)), 'os pedaços foram apagados');
  return o.output;
}

async function main() {
  // quando vale
  const c = { type: 'video', speed: 0.5, smooth: 'flow' };
  assert.strictEqual(T.smoothing(c), 'flow');
  assert.strictEqual(T.smoothing({ ...c, speed: 1 }), null, 'em 1x não há o que suavizar');
  assert.strictEqual(T.smoothing({ ...c, smooth: 'x' }), null);
  assert.strictEqual(T.smoothing({ ...c, type: 'audio' }), null);
  // receita de cada quadro
  assert.deepStrictEqual(recipe('blend', 3.5, 0.5, true), [{ at: 3, w: 0.5 }, { at: 4, w: 0.5 }]);
  assert.deepStrictEqual(recipe('blend', 4, 0.5, true), [{ at: 4, w: 1 }]);
  assert.deepStrictEqual(recipe('blend', 4, 2, false), [{ at: 4, w: 0.5 }, { at: 5, w: 0.5 }]);
  for (const st of [1.25, 1.5, 3, 8]) for (const m of ['blend', 'flow']) assert(Math.abs(recipe(m, 2.4, st, false).reduce((s, p) => s + p.w, 0) - 1) < 1e-6, `pesos de ${m} em ${st}x somam 1`);
  console.log('OK  quando vale e receita dos quadros');

  const src = square('a.mp4', 30, 4, ['-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709']);
  const truth = gray(square('a60.mp4', 60, 4));
  const info = await ff.probe(src);

  // 0,5x: o quadro j da cópia deve ser o quadro j do mesmo vídeo filmado em 60 fps
  const err = {};
  for (const mode of ['blend', 'flow']) {
    let last = 0;
    const r = await smooth.render({ file: src, out: F(`${mode}.mp4`), from: 0.5, to: 3.5, speed: 0.5, fps: 30, mode, info, full: true }, (p) => { assert(p >= last - 1e-6); last = p; }).done;
    assert.strictEqual(last, 1);
    const v = gray(r.path);
    assert.strictEqual(count(v), 180, 'quantidade de quadros');
    let odd = 0;
    for (let j = 0; j < 178; j++) {
      const d = diff(v, j, truth, 30 + j);
      if (j % 2) odd += d / 89; else assert(d < 2.5, `${mode}: o quadro ${j} deveria ser um original (${d.toFixed(2)})`);
    }
    err[mode] = odd;
    const tags = await ff.probe(r.path);
    assert.strictEqual(tags.color.space, 'bt709', 'as cores do original seguem na cópia');
  }
  assert(err.flow < 3 && err.flow < err.blend * 0.5, `fluxo óptico no lugar certo: ${JSON.stringify(err)}`);
  console.log(`OK  câmera lenta: erro ${err.flow.toFixed(2)} no fluxo óptico e ${err.blend.toFixed(2)} na mesclagem`);

  // 2x: a mesclagem é a média dos dois quadros que passam; o fluxo deixa um rastro mais curto
  {
    const v = gray((await smooth.render({ file: src, out: F('2x.mp4'), from: 0, to: 4, speed: 2, fps: 30, mode: 'blend', info, full: true }).done).path);
    const a = gray(src);
    assert.strictEqual(count(v), 60);
    for (const j of [3, 20, 50]) {
      let s = 0, n = 0;
      for (let y = 85; y < 175; y++) for (let x = 0; x < W; x++, n++) { const o = y * W + x; s += Math.abs(v[j * SIZE + o] - (a[2 * j * SIZE + o] + a[(2 * j + 1) * SIZE + o]) / 2); }
      assert(s / n < 2.5, `2x: quadro ${j} (${(s / n).toFixed(2)})`);
    }
    const f = gray((await smooth.render({ file: src, out: F('2xf.mp4'), from: 0, to: 4, speed: 2, fps: 30, mode: 'flow', info, full: true }).done).path);
    assert.strictEqual(count(f), 60);
    assert(diff(f, 20, a, 40) > 1, 'o fluxo óptico também muda o acelerado');
    console.log('OK  acelerado');
  }

  // corte de cena: nenhum quadro mistura as duas cenas
  {
    sh(['-f', 'lavfi', '-i', `testsrc2=s=${W}x${H}:r=30:d=1`, '-f', 'lavfi', '-i', `color=c=white:s=${W}x${H}:r=30:d=1`, '-filter_complex', '[0]eq=brightness=-0.4[d];[d][1]concat', '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', F('corte.mp4')]);
    for (const [mode, speed] of [['blend', 0.5], ['flow', 0.5], ['blend', 1.5]]) {
      const v = gray((await smooth.render({ file: F('corte.mp4'), out: F('corte-s.mp4'), from: 0, to: 2, speed, fps: 30, mode, info: await ff.probe(F('corte.mp4')), full: true }).done).path);
      const means = Array.from({ length: count(v) }, (_, i) => { let s = 0; for (let k = 0; k < SIZE; k += 7) s += v[i * SIZE + k]; return s / (SIZE / 7); });
      assert(means.every((m) => m > 250 || m < 140), `corte em ${mode} ${speed}x: ${means.filter((m) => m <= 250 && m >= 140)}`);
    }
    console.log('OK  corte de cena');
  }

  // exportação: tempo certo, som, reverso e quadros por segundo do arquivo exportado
  {
    sh(['-i', src, '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-c:v', 'copy', '-c:a', 'aac', '-shortest', F('som.mp4')]);
    const m = { id: 'm', path: F('som.mp4'), name: 'som.mp4', type: 'video', width: W, height: H, duration: 4, hasAudio: true };
    const P = (o) => ({
      canvas: { w: W, h: H, bg: '#000000' }, media: [m], tracks: [{ id: 'v', kind: 'video' }],
      clips: [{ id: 'c', trackId: 'v', mediaId: 'm', type: 'video', start: 0.5, length: 4, inPoint: 1, speed: 0.5, smooth: 'flow', transform: { x: 0.5, y: 0.5, scale: 1 }, adjust: {}, audio: { volume: 1 }, ...o }],
    });
    const file = await exportar(P({}), 30);
    const v = gray(file);
    assert.strictEqual(count(v), 135);
    for (const j of [1, 40, 41, 99]) assert(diff(v, 15 + j, truth, 60 + j) < 4, `exportado: quadro ${j} (${diff(v, 15 + j, truth, 60 + j).toFixed(2)})`);
    assert((await ff.probe(file)).hasAudio);
    const pcm = sh(['-i', file, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-']);
    const at = (t) => Math.max(...Array.from({ length: 200 }, (_, i) => Math.abs(pcm.readInt16LE(2 * (Math.round(t * 8000) + i)))));
    assert(at(0.2) < 50 && at(2) > 1000, 'o som do clipe continua no lugar');
    const b = gray(await exportar(P({ reverse: true, audio: { volume: 1, reverse: true } }), 30));
    // o clipe vai do segundo 3 ao 1; no quadro j aparece o quadro 180 - 1 - j do vídeo em 60 fps (o reverso começa no último quadro inteiro)
    for (const j of [20, 21, 80]) {
      const best = [-3, -2, -1, 0, 1, 2].reduce((p, d) => (diff(b, 15 + j, truth, 180 - j + d) < diff(b, 15 + j, truth, 180 - j + p) ? d : p), 0);
      assert(Math.abs(best + 1) <= 1 && diff(b, 15 + j, truth, 180 - j + best) < 4, `reverso: quadro ${j} (${best})`);
    }
    const s = gray(await exportar(P({}), 60)); // 60 fps: quatro quadros por quadro do arquivo
    assert.strictEqual(count(s), 270);
    assert.throws(() => buildExport(P({}), { W, H, fps: 30 }), /suavizado/);
    console.log('OK  exportação, reverso e 60 quadros por segundo');
  }

  // depois do fim da imagem, prévia com cache e cancelamento
  {
    const r = await smooth.render({ file: src, out: F('fim.mp4'), from: 3, to: 6, speed: 0.5, fps: 30, mode: 'blend', info, full: true }).done;
    assert(Math.abs(count(gray(r.path)) - 60) <= 1, 'para no último quadro do vídeo');
    const dirs = { write: [F('cache')], read: [F('cache')] };
    const job = { file: src, from: 0, to: 2, speed: 0.5, fps: 30, mode: 'flow' };
    const [p1, p2] = await Promise.all([smooth.request({ ...job, id: 1 }, dirs, () => {}), smooth.request({ ...job, id: 2 }, dirs, () => {})]);
    assert.strictEqual(p1.path, p2.path);
    assert.strictEqual(require('../engine/proxy').listCache(dirs.read).length, 1, 'conta no espaço ocupado e no botão de apagar');
    const cancelled = async (start) => { try { await start; } catch (e) { return e.cancelled; } return false; };
    const slow = smooth.request({ ...job, id: 3, to: 4, speed: 0.25 }, dirs, () => {});
    const other = smooth.request({ ...job, id: 4, mode: 'blend' }, dirs, () => {});
    setTimeout(() => smooth.cancel(3), 700);
    assert(await cancelled(slow), 'cancela só o pedido informado');
    assert(fs.existsSync((await other).path), 'o pedido seguinte continua');
    assert.strictEqual(fs.readdirSync(F('cache')).length, 2, 'nada pela metade fica na pasta');
    console.log('OK  fim do vídeo, cache e cancelamento');
  }

  // GIF com transparência
  {
    sh(['-f', 'lavfi', '-i', 'color=c=red@0.0:s=64x64:r=10:d=1,format=yuva420p', '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', F('t.webm')]);
    const r = await smooth.render({ file: F('t.webm'), out: F('t-s.webm'), from: 0, to: 1, speed: 0.5, fps: 30, mode: 'flow', info: { ...(await ff.probe(F('t.webm'))), alpha: true }, full: true }).done;
    const a = sh(['-c:v', 'libvpx-vp9', '-i', r.path, '-vf', 'alphaextract', '-f', 'rawvideo', '-pix_fmt', 'gray', '-']);
    assert(a.length >= 64 * 64 * 57 && a.every((x) => x < 8), 'a transparência se mantém');
    console.log('OK  transparência');
  }
}

main().then(() => { fs.rmSync(dir, { recursive: true, force: true }); console.log('smooth.test.js: tudo certo'); }, (e) => { console.error(e); process.exit(1); });
