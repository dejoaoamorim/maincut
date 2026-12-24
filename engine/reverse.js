'use strict';
/**
 * maincut — vídeo de trás para frente.
 *
 * O navegador não toca vídeo ao contrário, e o filtro `reverse` do FFmpeg guarda todos os quadros
 * na memória (1 minuto em Full HD passa de 5 GB). Por isso o app grava uma cópia já invertida do
 * trecho, feita em pedaços curtos, do fim para o começo:
 *  - prévia: cópia leve (720p), guardada na pasta dos proxies;
 *  - exportação: cópia em alta qualidade, no tamanho original, apagada no fim.
 * A cópia não tem som: ele sai do arquivo original (ver audio.reverse).
 */
const path = require('path');
const fs = require('fs');
const ff = require('./ffmpeg');
const proxy = require('./proxy');
const T = require('./clip-time');

const VERSION = 'v1';
const PREVIEW_SHORT_SIDE = 720;
const CHUNK_BYTES = 512 * 1024 * 1024; // quadros abertos na memória por pedaço
const CHUNK_SECONDS = 10;

function cancelError() { const e = new Error('Cancelado.'); e.cancelled = true; return e; }

/** Quadros por segundo da cópia. Média muito baixa é gravação de tela com taxa variável. */
function copyFps(info, full) {
  const fps = info.fps >= 20 ? info.fps : 30;
  return Math.min(full ? 240 : 60, fps);
}

/** Trecho da cópia, alinhado aos quadros do arquivo: { from, to, frames }. */
function frameWindow(from, to, fps) {
  const a = Math.max(0, Math.floor(from * fps + 1e-3)), b = Math.max(a + 1, Math.ceil(to * fps - 1e-3));
  return { from: a / fps, to: b / fps, frames: b - a };
}

/**
 * Grava em `out` o trecho [from, to] de `file` de trás para frente.
 * @param {object} o { file, out, from, to, info (ff.probe + alpha), full }
 * @returns {{ done: Promise<{path, from, to}>, cancel: Function }} o trecho gravado pode ter até um
 *   quadro a mais de cada lado; o tempo t do arquivo está em (to - t) na cópia.
 */
function render(o, onProgress = () => {}) {
  const { file, out, info, full } = o;
  const fps = copyFps(info, full);
  const win = frameWindow(o.from, o.to, fps);
  const F = fps.toFixed(5);
  const s = PREVIEW_SHORT_SIDE;
  const shrink = full ? 1 : Math.min(1, s / Math.max(1, Math.min(info.width, info.height)));
  const deep = full && info.bitDepth > 8;
  const frameBytes = info.width * info.height * shrink * shrink * 1.5 * (deep ? 2 : 1);
  // o GIF convertido (com transparência) é curto e vai inteiro num pedaço só
  const per = info.alpha ? win.frames : Math.max(8, Math.min(Math.round(fps * CHUNK_SECONDS), Math.floor(CHUNK_BYTES / frameBytes)));
  const scale = full ? [] : [`scale='if(gte(iw,ih),-2,min(${s},iw))':'if(gte(iw,ih),min(${s},ih),-2)':flags=bilinear`];
  const codec = info.alpha
    ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', full ? '12' : '24', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-f', 'webm']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', full ? '12' : '23', '-bf', '0', '-g', String(Math.max(1, Math.round(fps / 2))),
      ...(full ? [] : ['-tune', 'fastdecode']), '-pix_fmt', deep ? 'yuv420p10le' : 'yuv420p', '-f', 'h264'];
  const part = out + '.pedaco', raw = out + '.h264';
  let job = null, cancelled = false;

  const run = async (args, seconds, progress) => {
    if (cancelled) throw cancelError();
    job = ff.runWithProgress(['-hide_banner', '-y', '-nostdin', '-progress', 'pipe:1', '-nostats', ...args], seconds, progress);
    await job.done;
  };
  const done = (async () => {
    try {
      fs.rmSync(raw, { force: true });
      let missing = 0; // quadros pedidos depois do fim do vídeo (o som pode ser mais longo que a imagem)
      let written = 0;
      for (let end = win.frames; end > 0; end -= per) {
        const start = Math.max(0, end - per), n = end - start;
        const at = win.from + start / fps;
        // começa a ler um quarto de quadro antes: o arredondamento do tempo não perde o primeiro quadro
        const ss = Math.max(0, at - 0.25 / fps);
        const vf = [`fps=${F}:start_time=0`, `tpad=stop=${n}:stop_mode=clone`, `trim=end_frame=${n}`, ...scale, 'reverse'];
        if (missing) vf.push(`tpad=start=${missing}:start_mode=clone`);
        await run([...(info.alpha ? ['-c:v', 'libvpx-vp9'] : []), '-ss', ss.toFixed(6), '-t', (n / fps + 0.25 / fps).toFixed(6), '-i', file,
          '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', vf.join(','), ...codec, part], n / fps, (p) => onProgress((win.frames - end + n * p) / win.frames));
        const size = fs.existsSync(part) ? fs.statSync(part).size : 0;
        if (!size) { missing += n; continue; }
        missing = 0;
        written += size;
        if (info.alpha) fs.renameSync(part, out);
        else await new Promise((resolve, reject) => {
          const w = fs.createWriteStream(raw, { flags: 'a' });
          w.on('finish', resolve).on('error', reject);
          fs.createReadStream(part).on('error', reject).pipe(w);
        });
      }
      if (!written) throw new Error('Não há imagem nesse trecho do vídeo.');
      // os pedaços são H.264 puro: emendados, viram um vídeo só, com os quadros a intervalos iguais
      if (!info.alpha) await run(['-f', 'h264', '-framerate', F, '-i', raw, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', out], 0, () => {});
      onProgress(1);
      return { path: out, from: win.from, to: win.to };
    } catch (err) {
      fs.rmSync(out, { force: true });
      throw cancelled ? cancelError() : err;
    } finally {
      for (const f of [part, raw]) fs.rmSync(f, { force: true });
    }
  })();
  return { done, cancel: () => { cancelled = true; if (job) job.cancel(); } };
}

// ---------- prévia: uma cópia de cada vez, com cache em disco ----------
const jobs = new Map(); // nome da cópia -> { promise, run, cancelled }
let tail = Promise.resolve();

/**
 * Cópia leve e invertida para a prévia.
 * @param {object} o { file, source (arquivo lido: o próprio ou o proxy dele), from, to, alpha }
 * @param {object} dirs pastas { write, read } de proxy-folders.js
 */
async function request(o, dirs, onProgress) {
  const ext = o.alpha ? '.webm' : '.mp4';
  const name = ff.hashName(o.file, `reverso-${VERSION}-${o.from}-${o.to}`) + ext;
  if (jobs.has(name)) return jobs.get(name).promise;
  const job = { run: null, cancelled: false };
  const work = async () => {
    if (job.cancelled) throw cancelError();
    const info = { ...(await ff.probe(o.file)), alpha: !!o.alpha };
    // os tempos saem do arquivo original: o proxy tem os mesmos quadros (até 60 por segundo)
    const { from, to } = frameWindow(o.from, o.to, copyFps(info, false));
    const ready = dirs.read.map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
    if (ready) return { path: ready, from, to };
    const out = path.join(proxy.writableDir(dirs.write), name);
    const tmp = out + '.part' + ext;
    if (job.cancelled) throw cancelError();
    job.run = render({ file: o.source || o.file, out: tmp, from: o.from, to: o.to, info }, onProgress);
    await job.run.done;
    fs.renameSync(tmp, out);
    return { path: out, from, to };
  };
  job.promise = tail.then(work).finally(() => jobs.delete(name));
  tail = job.promise.catch(() => {});
  jobs.set(name, job);
  return job.promise;
}

function cancelAll() {
  for (const job of jobs.values()) { job.cancelled = true; if (job.run) job.run.cancel(); }
}

// ---------- exportação ----------
/**
 * Inverte os clipes de vídeo em reverso que aparecem na exportação.
 * @returns {{ done: Promise<object>, cancel: Function }} clip.id -> { path, from, to } (opts.reversed do buildExport)
 */
function forExport(project, opts, dir, onProgress) {
  let current = null, cancelled = false;
  const done = (async () => {
    const out = {};
    if (opts.format === 'mp3' || opts.format === 'wav') return out;
    const total = (opts.lead || 0) + (opts.duration || Infinity);
    const hidden = new Set(project.tracks.filter((t) => t.hidden).map((t) => t.id));
    const clips = project.clips.filter((c) => c.type === 'video' && T.reversed(c) && !hidden.has(c.trackId) && c.start < total);
    for (const [i, c] of clips.entries()) {
      if (cancelled) throw cancelError();
      const m = project.media.find((x) => x.id === c.mediaId);
      if (!m) throw new Error('Arquivo de mídia não encontrado no projeto.');
      // só a parte do clipe que entra no arquivo exportado (mais uma sobra, como nos outros clipes)
      const from = Math.max(0, T.at(c, Math.min(c.length, total - c.start)) - 0.05);
      const info = { ...(await ff.probe(m.path)), alpha: !!m.alpha };
      current = render({ file: m.path, out: path.join(dir, `reverso-${i}.${m.alpha ? 'webm' : 'mp4'}`), from, to: T.outPoint(c), info, full: true },
        (p) => onProgress(m.name, (i + p) / clips.length));
      if (cancelled) current.cancel();
      out[c.id] = await current.done;
    }
    return out;
  })();
  return { done, cancel: () => { cancelled = true; if (current) current.cancel(); } };
}

module.exports = { render, request, cancelAll, forExport, frameWindow };
