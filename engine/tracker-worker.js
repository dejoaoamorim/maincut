'use strict';
/**
 * maincut — segue um objeto no vídeo (para o desfoque de área acompanhar um rosto, uma placa…).
 * Roda num processo à parte. O FFmpeg entrega os quadros em tons de cinza, pequenos; o objeto
 * é procurado em cada quadro perto de onde estava (correlação normalizada, do grosso para o
 * fino) e o modelo do objeto se atualiza aos poucos para acompanhar mudanças de luz e ângulo.
 *
 * argv: <pedido.json> { ffmpeg, file, from, to, at, rect: {x,y,w,h}, crop, flipH, flipV }
 *   from/to/at em segundos do arquivo; rect 0..1 no quadro do clipe (depois do recorte e do espelho)
 * Mensagens: { type:'progress', p } · { type:'done', kf: [[t, x, y], ...] }
 */
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');
const { simplify } = require(path.join(__dirname, 'areas.js'));

const send = (m) => { if (process.send) process.send(m); else if (m.type !== 'progress') console.log(JSON.stringify(m)); };
const AW = 320; // largura da análise

/** Decodifica um trecho em cinza; chama onFrame(Uint8Array, t) para cada quadro. */
function decode(job, from, dur, fps, onFrame, size) {
  return new Promise((resolve, reject) => {
    const c = job.crop || { l: 0, t: 0, r: 0, b: 0 };
    const vf = [];
    if (c.l || c.t || c.r || c.b) vf.push(`crop=w=iw*${1 - c.l - c.r}:h=ih*${1 - c.t - c.b}:x=iw*${c.l}:y=ih*${c.t}`);
    if (job.flipH) vf.push('hflip');
    if (job.flipV) vf.push('vflip');
    vf.push(`fps=${fps}`, `scale=${size.w}:${size.h}:flags=area`, 'format=gray');
    const p = spawn(job.ffmpeg, ['-v', 'error', '-ss', String(Math.max(0, from)), '-t', String(Math.max(0.05, dur)), '-i', job.file, '-an', '-vf', vf.join(','), '-f', 'rawvideo', '-'], { windowsHide: true });
    const fsz = size.w * size.h;
    let buf = Buffer.alloc(0), n = 0, err = '';
    p.stdout.on('data', (d) => {
      buf = Buffer.concat([buf, d]);
      while (buf.length >= fsz) {
        onFrame(new Uint8Array(buf.subarray(0, fsz)), from + n / fps);
        buf = buf.subarray(fsz);
        n++;
      }
    });
    p.stderr.on('data', (d) => { err += d; });
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve(n) : reject(new Error('não foi possível ler o vídeo: ' + err.trim().split('\n').pop()))));
  });
}

/** Tamanho do quadro de análise (proporção do quadro do clipe). */
function analysisSize(job) {
  const c = job.crop || { l: 0, t: 0, r: 0, b: 0 };
  const ar = (job.width * (1 - c.l - c.r)) / (job.height * (1 - c.t - c.b)) || 16 / 9;
  if (ar >= 1) return { w: AW, h: Math.max(8, Math.round(AW / ar / 2) * 2) };
  return { w: Math.max(8, Math.round((AW * ar) / 2) * 2), h: AW };
}

function patch(img, W, x, y, w, h) {
  const out = new Float32Array(w * h);
  for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) out[j * w + i] = img[(y + j) * W + x + i];
  return out;
}
function stats(a) {
  let s = 0;
  for (const v of a) s += v;
  const m = s / a.length;
  let q = 0;
  for (const v of a) q += (v - m) * (v - m);
  return { m, sd: Math.sqrt(q / a.length) || 1 };
}
/** Correlação normalizada do modelo (já sem média) com o quadro na posição x,y (passo s). */
function ncc(img, W, x, y, tpl, tw, th, tsd, s) {
  let sum = 0, sum2 = 0, cross = 0, n = 0;
  for (let j = 0; j < th; j += s) {
    const row = (y + j) * W + x;
    for (let i = 0; i < tw; i += s) {
      const v = img[row + i];
      const t = tpl[j * tw + i];
      sum += v; sum2 += v * v; cross += v * t; n++;
    }
  }
  const m = sum / n;
  const sd = Math.sqrt(Math.max(1e-6, sum2 / n - m * m));
  return cross / n / (sd * tsd);
}

/** Segue o objeto quadro a quadro (lista já na ordem da busca). */
function track(frames, W, H, rect, onStep) {
  const tw = Math.max(6, Math.round(rect.w * W)), th = Math.max(6, Math.round(rect.h * H));
  let x = Math.round(rect.x * W), y = Math.round(rect.y * H);
  x = Math.max(0, Math.min(W - tw, x)); y = Math.max(0, Math.min(H - th, y));
  const first = patch(frames[0].img, W, x, y, tw, th);
  let st = stats(first);
  let tpl = first.map((v) => v - st.m);
  const orig = tpl.slice();
  let vx = 0, vy = 0;
  const out = [[frames[0].t, x / W, y / H]];
  const R = Math.max(10, Math.round(Math.max(tw, th) * 0.6));
  const step = Math.max(tw, th) > 40 ? 2 : 1; // modelos grandes: amostra um sim, um não
  for (let f = 1; f < frames.length; f++) {
    const img = frames[f].img;
    const px = Math.round(x + vx), py = Math.round(y + vy);
    let best = -2, bx = x, by = y;
    // grosso: passo 2 numa janela grande
    for (let dy = -R; dy <= R; dy += 2) for (let dx = -R; dx <= R; dx += 2) {
      const cx = px + dx, cy = py + dy;
      if (cx < 0 || cy < 0 || cx > W - tw || cy > H - th) continue;
      const s = ncc(img, W, cx, cy, tpl, tw, th, st.sd, step * 2);
      if (s > best) { best = s; bx = cx; by = cy; }
    }
    // fino: vizinhança de 2 pixels
    const gx = bx, gy = by;
    best = -2;
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
      const cx = gx + dx, cy = gy + dy;
      if (cx < 0 || cy < 0 || cx > W - tw || cy > H - th) continue;
      const s = ncc(img, W, cx, cy, tpl, tw, th, st.sd, step);
      if (s > best) { best = s; bx = cx; by = cy; }
    }
    if (best > 0.35) {
      vx = 0.6 * vx + 0.4 * (bx - x); vy = 0.6 * vy + 0.4 * (by - y);
      x = bx; y = by;
      // atualiza o modelo devagar, sem se afastar demais do objeto original
      const cur = patch(img, W, x, y, tw, th);
      const cs = stats(cur);
      if (best > 0.6) {
        for (let i = 0; i < tpl.length; i++) tpl[i] = 0.8 * tpl[i] + 0.12 * (cur[i] - cs.m) + 0.08 * orig[i];
        st = stats(tpl.map((v) => v + 128));
      }
    } else { vx *= 0.5; vy *= 0.5; } // perdeu de vista: fica parado até reencontrar
    out.push([frames[f].t, x / W, y / H]);
    onStep(f / frames.length);
  }
  return out;
}

async function main() {
  const job = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
  const size = analysisSize(job);
  const total = Math.max(0.1, job.to - job.from);
  // até ~2400 quadros por lado: em trechos longos a análise fica mais espaçada
  const fps = Math.max(4, Math.min(15, 2400 / total));
  const progress = (p) => send({ type: 'progress', p: Math.min(0.99, p) });
  // para frente: do quadro marcado até o fim
  const fwd = [];
  await decode(job, job.at, job.to - job.at, fps, (img, t) => fwd.push({ img, t }), size);
  progress(0.15);
  const kfF = fwd.length ? track(fwd, size.w, size.h, job.rect, (p) => progress(0.15 + p * 0.35)) : [];
  fwd.length = 0;
  // para trás: do começo até o quadro marcado, seguido de trás para a frente
  let kfB = [];
  if (job.at - job.from > 1 / fps) {
    const back = [];
    await decode(job, job.from, job.at - job.from + 0.5 / fps, fps, (img, t) => back.push({ img, t }), size);
    back.reverse();
    progress(0.6);
    kfB = track(back, size.w, size.h, job.rect, (p) => progress(0.6 + p * 0.38)).reverse().filter((k) => k[0] < job.at - 1e-3);
  }
  const all = kfB.concat(kfF).map((k) => [Math.round(k[0] * 1000) / 1000, k[1], k[2]]);
  send({ type: 'done', kf: simplify(all, 0.003).map((k) => [k[0], Number(k[1].toFixed(4)), Number(k[2].toFixed(4))]) });
}

if (require.main === module) {
  main().then(() => process.exit(0), (err) => { send({ type: 'error', message: err.message }); console.error(err && err.stack); process.exit(1); });
}
module.exports = { track, ncc };
