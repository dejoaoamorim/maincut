'use strict';
/**
 * maincut — arquivos proxy para a prévia.
 *
 * Vídeo 4K, HEVC/10 bits de celular ou câmera lenta pesa demais para tocar e pular na prévia.
 * Para esses arquivos o app gera, em segundo plano, uma cópia leve (H.264 720p, quadro-chave
 * a cada meio segundo) e a prévia toca a cópia. A exportação sempre lê o arquivo original.
 * As cópias ficam em cache (pasta de trabalho do app) e são feitas uma de cada vez.
 */
const path = require('path');
const fs = require('fs');
const ff = require('./ffmpeg');

const VERSION = 'v1';
const SHORT_SIDE = 720; // lado menor da cópia
const MAX_FPS = 60;
const PROXY_DIR = path.join(ff.WORK_DIR, 'proxies');

// codecs que o Chromium toca bem por software; o resto (HEVC, ProRes, DNxHD, MPEG-2...) ganha proxy
const LIGHT_CODECS = new Set(['h264', 'vp8', 'vp9', 'av1']);

/**
 * Diz se o arquivo precisa de proxy, e por quê (texto curto) — ou null.
 * `info` é o resultado de ffmpeg.probe().
 */
function proxyReason(info) {
  if (!info || info.type !== 'video' || info.alpha) return null;
  const short = Math.min(info.width || 0, info.height || 0);
  if (short > 1080) return 'resolução acima de Full HD';
  if (info.codec && !LIGHT_CODECS.has(info.codec)) return `formato ${info.codec.toUpperCase()}`;
  if (info.bitDepth > 8) return `${info.bitDepth} bits`;
  if (info.fps > MAX_FPS + 1) return `${Math.round(info.fps)} quadros por segundo`;
  // celular grava Full HD com taxa muito alta: pesa para pular na prévia
  if (short >= 1080 && info.bitRate > 30e6) return 'taxa de bits alta';
  return null;
}

function proxyPath(file) {
  return path.join(PROXY_DIR, ff.hashName(file, 'proxy-' + VERSION) + '.mp4');
}

/** Argumentos do FFmpeg para gerar a cópia leve. */
function proxyArgs(file, out, info) {
  const s = SHORT_SIDE;
  // o FFmpeg já gira o vídeo de celular em pé; a escala vem depois, com o tamanho final
  const scale = `scale='if(gte(iw,ih),-2,min(${s},iw))':'if(gte(iw,ih),min(${s},ih),-2)':flags=bilinear,format=yuv420p`;
  const srcFps = info && info.fps > 0 ? info.fps : 30;
  const fps = Math.min(MAX_FPS, srcFps);
  // câmera lenta (120/240 fps) vira 60 fps; o resto mantém os tempos de cada quadro (celular grava com taxa variável)
  const vf = (srcFps > MAX_FPS + 1 ? `fps=${MAX_FPS},` : '') + scale;
  return [
    '-hide_banner', '-y', '-nostdin', '-progress', 'pipe:1', '-nostats',
    '-i', file,
    '-map', '0:v:0', '-map', '0:a:0?', '-sn', '-dn',
    '-vf', vf, '-fps_mode', 'passthrough',
    '-c:v', 'libx264', '-preset', 'veryfast', '-tune', 'fastdecode', '-crf', '24',
    '-g', String(Math.max(1, Math.round(fps / 2))), '-bf', '0',
    '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000',
    '-avoid_negative_ts', 'make_zero', '-movflags', '+faststart',
    '-f', 'mp4', out,
  ];
}

// ---------- fila ----------
const jobs = new Map(); // arquivo -> { promise, listeners, run, cancelled }
const queue = [];
let running = null;

function next() {
  if (running || !queue.length) return;
  running = queue.shift();
  running.start();
}

/**
 * Pede a cópia leve de um arquivo. Resolve:
 *  - { path } quando a cópia está pronta (na hora, se já existe no cache);
 *  - { skip: true } se o arquivo não precisa de proxy.
 * onProgress(0..1) acompanha a geração.
 * Com opts.all, gera a cópia para qualquer vídeo, mesmo os que já são leves (opção "Todos os vídeos").
 */
const ALL_REASON = 'opção Proxy para todos os vídeos';
async function request(file, onProgress, opts = {}) {
  const out = proxyPath(file);
  if (fs.existsSync(out)) return { path: out };
  if (jobs.has(file)) {
    const j = jobs.get(file);
    if (onProgress) j.listeners.push(onProgress);
    return j.promise;
  }
  const info = await ff.probe(file);
  let reason = proxyReason(info);
  if (!reason && opts.all && info && info.type === 'video' && !info.alpha) reason = ALL_REASON;
  if (!reason) return { skip: true };
  if (jobs.has(file)) return request(file, onProgress, opts); // outro pedido chegou durante o probe

  const job = { listeners: onProgress ? [onProgress] : [], run: null, cancelled: false };
  job.promise = new Promise((resolve, reject) => {
    job.start = () => {
      if (job.cancelled) { finish(); return reject(cancelError()); }
      fs.mkdirSync(PROXY_DIR, { recursive: true });
      const tmp = out + '.part.mp4';
      job.run = ff.runWithProgress(proxyArgs(file, tmp, info), info.duration, (p) => job.listeners.forEach((f) => f(p)));
      job.run.done
        .then(() => { fs.renameSync(tmp, out); job.listeners.forEach((f) => f(1)); resolve({ path: out, reason }); })
        .catch((err) => { fs.rm(tmp, { force: true }, () => {}); reject(job.cancelled ? cancelError() : err); })
        .finally(finish);
    };
    const finish = () => {
      jobs.delete(file);
      if (running === job) running = null;
      next();
    };
  });
  job.reason = reason;
  jobs.set(file, job);
  queue.push(job);
  next();
  return job.promise;
}

function cancelError() { const e = new Error('Geração do proxy cancelada.'); e.cancelled = true; return e; }

/** Cancela a cópia de um arquivo (ou todas, sem argumento). */
function cancel(file) {
  for (const [f, job] of jobs) {
    if (file && f !== file) continue;
    job.cancelled = true;
    const qi = queue.indexOf(job);
    if (qi >= 0) { queue.splice(qi, 1); job.start(); } // rejeita e sai da fila
    else if (job.run) job.run.cancel();
  }
}

/** Apaga todas as cópias do cache (para liberar espaço). Retorna os bytes liberados. */
function clearCache() {
  cancel();
  let bytes = 0;
  try {
    for (const n of fs.readdirSync(PROXY_DIR)) {
      const p = path.join(PROXY_DIR, n);
      try { bytes += fs.statSync(p).size; fs.rmSync(p, { force: true }); } catch (_) { /* em uso */ }
    }
  } catch (_) { /* pasta ainda não existe */ }
  return bytes;
}

module.exports = { ALL_REASON, proxyReason, proxyPath, proxyArgs, request, cancel, clearCache, PROXY_DIR };
