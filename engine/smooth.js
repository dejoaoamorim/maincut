'use strict';
/**
 * maincut — movimento suave em clipes com a velocidade mudada (clip.smooth, aba Velocidade):
 *  - 'blend' (mesclagem de quadros): mistura os quadros vizinhos;
 *  - 'flow' (fluxo óptico): calcula o movimento e desenha os quadros que faltam (flow.js).
 *
 * O navegador não faz isso ao tocar, então o app grava uma cópia do trecho já na velocidade certa,
 * dividida em pedaços que são feitos ao mesmo tempo (smooth-worker.js):
 *  - prévia: cópia leve (720p), guardada na pasta dos proxies;
 *  - exportação: no tamanho original e nos quadros por segundo do arquivo exportado, apagada no fim.
 * A cópia não tem som: ele sai do arquivo original. Num clipe em reverso ela é feita a partir da
 * cópia invertida (reverse.js), e por isso anda sempre para a frente.
 */
const path = require('path');
const fs = require('fs');
const os = require('os');
const { fork } = require('child_process');
const ff = require('./ffmpeg');
const proxy = require('./proxy');
const T = require('./clip-time');

const VERSION = 'v1';
const PREVIEW_SHORT_SIDE = 720;
const MIN_PART = 12; // quadros por pedaço, no mínimo

function cancelError() { const e = new Error('Cancelado.'); e.cancelled = true; return e; }
const even = (n) => Math.max(2, Math.round(n / 2) * 2);

/** Quadros por segundo do arquivo. Média muito baixa é gravação de tela com taxa variável. */
const sourceFps = (info) => (info.fps >= 5 ? Math.min(240, info.fps) : 30);

/** As cores do arquivo original, para a cópia não mudar de tom (os quadros passam sem essa informação). */
function colorTags(info) {
  const c = info.color || {}, ok = (v) => (v && /^[a-z0-9-]+$/i.test(v) && !/^(unknown|reserved)$/.test(v) ? v : null);
  const space = /^(gbr|rgb)$/.test(c.space || '') ? 'smpte170m' : ok(c.space);
  return 'setparams=range=limited' + (space ? `:colorspace=${space}` : '') + (ok(c.primaries) ? `:color_primaries=${c.primaries}` : '') + (ok(c.transfer) ? `:color_trc=${c.transfer}` : '');
}

/**
 * Grava em `out` o trecho [from, to] de `file` na velocidade `speed`, com `fps` quadros por segundo.
 * @param {object} o { file, out, from, to, speed, fps, mode, info (ff.probe do arquivo lido + alpha), full }
 * @returns {{ done: Promise<{path}>, cancel: Function }} o tempo t do arquivo está em (t - from) / speed na cópia
 */
function render(o, onProgress = () => {}) {
  const { file, out, info, full, speed, fps } = o;
  const sf = sourceFps(info);
  const step = (speed * sf) / fps; // quadros do arquivo por quadro da cópia
  const total = Math.max(1, Math.ceil(((o.to - o.from) / speed) * fps - 1e-3));
  const shrink = full ? 1 : Math.min(1, PREVIEW_SHORT_SIDE / Math.max(1, Math.min(info.width, info.height)));
  const W = even(info.width * shrink), H = even(info.height * shrink);
  const rate = fps.toFixed(5);
  const codec = info.alpha
    ? ['-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', full ? '12' : '24', '-deadline', 'good', '-cpu-used', '4', '-row-mt', '1', '-f', 'webm']
    : ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', full ? '12' : '23', '-bf', '0', '-g', String(Math.max(1, Math.round(fps / 2))),
      ...(full ? [] : ['-tune', 'fastdecode']), '-pix_fmt', 'yuv420p', '-f', 'h264'];
  const cpus = os.cpus().length;
  const workers = full ? Math.min(6, Math.max(1, cpus - 1)) : Math.min(4, Math.max(1, cpus >> 1));
  // o GIF convertido (com transparência) é curto e vai inteiro num pedaço só
  const count = info.alpha ? 1 : Math.min(workers, Math.ceil(total / MIN_PART));
  const parts = Array.from({ length: count }, (_, i) => {
    const a = Math.round((total * i) / count), b = Math.round((total * (i + 1)) / count);
    return { a, frames: b - a, file: info.alpha ? out : `${out}.pedaco${i}`, n: 0 };
  });
  const raw = out + '.h264';
  const running = new Set();
  let join = null, cancelled = false;

  const runPart = (p) => new Promise((resolve, reject) => {
    const x0 = o.from * sf + p.a * step;
    const first = Math.max(0, Math.floor(x0 + 1e-3));
    // começa a ler um quarto de quadro antes: o arredondamento do tempo não perde o primeiro quadro
    const ss = Math.max(0, (first - 0.25) / sf);
    const need = Math.ceil(p.frames * step) + 3;
    const child = fork(path.join(__dirname, 'smooth-worker.js'), [], { env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true });
    running.add(child);
    let result = null, err = '';
    child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
    child.on('error', (e) => { err += e.message; });
    child.on('message', (m) => {
      if (m.type === 'progress') { p.n = m.n; onProgress(Math.min(0.99, parts.reduce((s, q) => s + q.n, 0) / total)); }
      if (m.type === 'done') result = m.n;
      if (m.type === 'error') err = m.message;
    });
    child.on('close', () => {
      running.delete(child);
      if (cancelled) return reject(cancelError());
      if (result != null) return resolve(result);
      const e = new Error('Não foi possível suavizar o movimento do vídeo.');
      e.details = err;
      reject(e);
    });
    child.send({
      ffmpeg: ff.FFMPEG, W, H, alpha: !!info.alpha, mode: o.mode, first, x0: Math.max(first, x0), step, frames: p.frames, slow: speed < 1, low: !full, rate,
      input: [...(info.alpha ? ['-c:v', 'libvpx-vp9'] : []), '-ss', ss.toFixed(6), '-t', (need / sf).toFixed(6), '-i', file],
      filter: `fps=${sf.toFixed(5)}:start_time=0,scale=${W}:${H}:flags=bicubic:out_range=tv`,
      encode: ['-vf', colorTags(info), ...codec, p.file],
    });
  });
  const stop = () => {
    for (const c of running) {
      try { c.send('cancel'); } catch (_) { /* já terminou */ }
      setTimeout(() => { if (running.has(c)) c.kill('SIGKILL'); }, 3000).unref();
    }
    if (join) join.cancel();
  };

  const done = (async () => {
    try {
      // se um pedaço falha, os outros param; só sai daqui quando todos soltaram os arquivos
      let fail = null;
      const got = await Promise.all(parts.map((p) => runPart(p).catch((e) => { if (!fail) { fail = e; stop(); } return 0; })));
      if (cancelled) throw cancelError();
      if (fail) throw fail;
      if (!got.some(Boolean)) throw new Error('Não há imagem nesse trecho do vídeo.');
      if (!info.alpha) {
        // os pedaços são H.264 puro: emendados, viram um vídeo só, com os quadros a intervalos iguais
        fs.rmSync(raw, { force: true });
        for (const [i, p] of parts.entries()) {
          if (!got[i]) continue;
          await new Promise((resolve, reject) => {
            const w = fs.createWriteStream(raw, { flags: 'a' });
            w.on('finish', resolve).on('error', reject);
            fs.createReadStream(p.file).on('error', reject).pipe(w);
          });
          fs.rmSync(p.file, { force: true });
        }
        if (cancelled) throw cancelError();
        join = ff.runWithProgress(['-hide_banner', '-y', '-nostdin', '-f', 'h264', '-framerate', rate, '-i', raw, '-c', 'copy', '-movflags', '+faststart', '-f', 'mp4', out], 0, () => {});
        await join.done;
      }
      onProgress(1);
      return { path: out };
    } catch (err) {
      try { fs.rmSync(out, { force: true }); } catch (_) { /* em uso */ }
      throw cancelled ? cancelError() : err;
    } finally {
      for (const f of [raw, ...(info.alpha ? [] : parts.map((p) => p.file))]) try { fs.rmSync(f, { force: true }); } catch (_) { /* em uso */ }
    }
  })();
  return { done, cancel: () => { cancelled = true; stop(); } };
}

// ---------- prévia: uma cópia de cada vez, com cache em disco ----------
const jobs = new Map(); // nome da cópia -> { ids, promise, run, cancelled }
let tail = Promise.resolve();

/**
 * Cópia leve para a prévia.
 * @param {object} o { id, file, source (arquivo lido: o próprio ou o proxy dele), from, to, speed, fps, mode, alpha }
 * @param {object} dirs pastas { write, read } de proxy-folders.js
 */
async function request(o, dirs, onProgress) {
  const ext = o.alpha ? '.webm' : '.mp4';
  const name = ff.hashName(o.file, `suave-${VERSION}-${o.mode}-${o.speed}-${o.fps}-${o.from}-${o.to}`) + ext;
  const same = jobs.get(name);
  if (same && !same.cancelled) { same.ids.add(o.id); return same.promise; }
  const job = { ids: new Set([o.id]), run: null, cancelled: false };
  const work = async () => {
    if (job.cancelled) throw cancelError();
    const ready = dirs.read.map((d) => path.join(d, name)).find((f) => fs.existsSync(f));
    if (ready) return { path: ready };
    const out = path.join(proxy.writableDir(dirs.write), name);
    const tmp = out + '.part' + ext;
    const source = o.source || o.file;
    const info = { ...(await ff.probe(source)), alpha: !!o.alpha };
    if (job.cancelled) throw cancelError();
    job.run = render({ file: source, out: tmp, from: o.from, to: o.to, speed: o.speed, fps: o.fps, mode: o.mode, info }, onProgress);
    await job.run.done;
    fs.renameSync(tmp, out);
    return { path: out };
  };
  job.promise = tail.then(work).finally(() => { if (jobs.get(name) === job) jobs.delete(name); });
  tail = job.promise.catch(() => {});
  jobs.set(name, job);
  return job.promise;
}

/** Cancela o pedido `id` (ou todos, sem argumento). */
function cancel(id) {
  for (const job of jobs.values()) {
    if (id != null) { job.ids.delete(id); if (job.ids.size) continue; }
    job.cancelled = true;
    if (job.run) job.run.cancel();
  }
}

// ---------- exportação ----------
/**
 * Prepara os clipes com movimento suave que aparecem na exportação.
 * @param {object} reversed resultado de reverse.forExport
 * @returns {{ done: Promise<object>, cancel: Function }} clip.id -> { path } (opts.smoothed do buildExport);
 *   a cópia começa exatamente no começo do clipe
 */
function forExport(project, opts, reversed, dir, onProgress) {
  let current = null, cancelled = false;
  const done = (async () => {
    const out = {};
    if (opts.format === 'mp3' || opts.format === 'wav') return out;
    const total = (opts.lead || 0) + (opts.duration || Infinity);
    const hidden = new Set(project.tracks.filter((t) => t.hidden).map((t) => t.id));
    const clips = project.clips.filter((c) => T.smoothing(c) && !hidden.has(c.trackId) && c.start < total);
    for (const [i, c] of clips.entries()) {
      if (cancelled) throw cancelError();
      const m = project.media.find((x) => x.id === c.mediaId);
      if (!m) throw new Error('Arquivo de mídia não encontrado no projeto.');
      const rev = T.reversed(c) ? reversed[c.id] : null;
      const file = rev ? rev.path : m.path;
      const from = rev ? Math.max(0, rev.to - T.outPoint(c)) : c.inPoint || 0;
      const info = { ...(await ff.probe(file)), alpha: !!m.alpha };
      current = render({
        file, out: path.join(dir, `suave-${i}.${m.alpha ? 'webm' : 'mp4'}`), from, to: from + Math.min(c.length, total - c.start) * c.speed,
        speed: c.speed, fps: opts.fps || 30, mode: T.smoothing(c), info, full: true,
      }, (p) => onProgress(m.name, (i + p) / clips.length));
      if (cancelled) current.cancel();
      out[c.id] = await current.done;
    }
    return out;
  })();
  return { done, cancel: () => { cancelled = true; if (current) current.cancel(); } };
}

module.exports = { render, request, cancel, forExport };
