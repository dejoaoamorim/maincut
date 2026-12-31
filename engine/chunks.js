'use strict';
/**
 * maincut — exportação de timelines grandes, em partes.
 *
 * O FFmpeg abre todos os arquivos do comando antes de gravar o primeiro quadro, e cada vídeo aberto
 * guarda dezenas de quadros na memória: com 100 clipes passa de 6 GB e com 400 não chega a começar
 * (a barra fica parada, com ou sem placa de vídeo). Além disso, cada quadro atravessa as camadas de
 * todos os clipes, mesmo dos que não aparecem naquele momento. Por isso, com muitos clipes:
 *  - a imagem é gravada em partes de poucos clipes, cortadas de preferência na troca de clipe;
 *  - o som é misturado em grupos de clipes inteiros (nunca é cortado, então não há emenda no som);
 *  - no fim, as partes são emendadas sem recodificar a imagem.
 */
const fs = require('fs');
const path = require('path');
const ff = require('./ffmpeg');
const { buildExport, estimateSize, projectDuration } = require('./exportBuilder');
const { cutProject, safeStart } = require('./range');
const { plan } = require('./transitions');
const { concatList } = require('./subtitles');
const T = require('./clip-time');

const MAX_CLIPS = 8; // clipes de imagem abertos por parte
const MAX_AUDIO = 25; // clipes de som misturados por vez
const GRAPHIC = new Set(['text', 'shape', 'group']);
const EPS = 1e-6;

function cancelError() { const e = new Error('Exportação cancelada.'); e.cancelled = true; return e; }

/** Trilhas de legendas que entram como uma lista só (um arquivo aberto por trilha). */
function subtitleTracks(project, textFiles) {
  if (!textFiles || typeof textFiles.__blank !== 'string') return [];
  return project.tracks.filter((t) => {
    if (!t.subtitles || t.hidden) return false;
    const clips = project.clips.filter((c) => c.trackId === t.id);
    return clips.length > 0 && clips.every((c) => typeof textFiles[c.id] === 'string');
  });
}
/** Grava a lista de imagens de cada trilha de legendas: trackId -> arquivo (opts.subtitleLists). */
function writeSubtitleLists(project, textFiles, dir, prefix) {
  const out = {};
  const total = projectDuration(project);
  for (const track of subtitleTracks(project, textFiles)) {
    const clips = project.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
    out[track.id] = path.join(dir, `${prefix}legendas-${track.id}.txt`);
    fs.writeFileSync(out[track.id], concatList(clips.map((c) => ({ file: textFiles[c.id], start: c.start, length: c.length })), textFiles.__blank, total), 'utf8');
  }
  return out;
}

/** Clipes que desenham algo, com as trilhas visíveis. */
function visualClips(project) {
  const ok = new Set(project.tracks.filter((t) => !t.hidden && (t.kind === 'video' || t.kind === 'text')).map((t) => t.id));
  return project.clips.filter((c) => ok.has(c.trackId) && c.type !== 'audio');
}
function soundClips(project) {
  const track = Object.fromEntries(project.tracks.map((t) => [t.id, t]));
  const media = Object.fromEntries(project.media.map((m) => [m.id, m]));
  return project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && track[c.trackId] && !track[c.trackId].muted
    && media[c.mediaId] && media[c.mediaId].hasAudio && !(c.audio && c.audio.muted));
}

/**
 * Divide a exportação em partes: [{ from, to }] em quadros do arquivo final (o quadro j mostra o
 * instante lead + j / fps da timeline).
 */
function splitVideo(project, { lead = 0, length, fps, light = new Set(), max = MAX_CLIPS }) {
  const frames = Math.max(1, Math.ceil(length * fps - 1e-3));
  const at = (j) => lead + j / fps;
  const clips = project.clips.filter((c) => !light.has(c.trackId)).map((c) => ({ a: c.start, b: c.start + c.length, media: !GRAPHIC.has(c.type) }));
  const edges = new Set([frames]);
  for (const c of clips) for (const t of [c.a, c.b]) {
    const j = Math.ceil((t - lead) * fps - 1e-3);
    if (j > 0 && j < frames) edges.add(j);
  }
  const cand = [...edges].sort((x, y) => x - y);
  const tplan = plan(project);
  const costs = new Map();
  // cortar no meio de um clipe obriga a procurar o ponto no arquivo; no meio de um efeito, a refazê-lo
  const cost = (j) => {
    if (j === frames) return 0;
    if (!costs.has(j)) {
      const t = at(j);
      const inside = clips.filter((c) => c.media && c.a < t - 1 / fps && c.b > t + 1 / fps).length;
      costs.set(j, inside + (safeStart(project, tplan, t, fps) < t - EPS ? 1 : 0));
    }
    return costs.get(j);
  };
  const out = [];
  let from = 0;
  while (from < frames) {
    let best = null;
    for (const j of cand) {
      if (j <= from) continue;
      const n = clips.filter((c) => c.a < at(j) - EPS && c.b > at(from) + EPS).length;
      if (best !== null && n > max) break;
      if (best === null || cost(j) <= cost(best)) best = j;
    }
    out.push({ from, to: best });
    from = best;
  }
  return out;
}

/** Projeto e opções de uma parte da imagem, para o buildExport. */
function videoPart(project, opts, part) {
  const lead = opts.lead || 0, fps = opts.fps || 30;
  const start = lead + part.from / fps, end = lead + part.to / fps;
  const cut = cutProject(project, { start, end }, fps);
  const origin = start - cut.lead;
  const orig = Object.fromEntries(project.clips.map((c) => [c.id, c]));
  const textFiles = { ...opts.textFiles }, smoothed = { ...opts.smoothed };
  const clips = cut.project.clips.map((c) => {
    const d = origin - orig[c.id].start; // quanto saiu do começo do clipe
    if (d <= 1e-4) return c;
    const file = textFiles[c.id];
    if (file && typeof file === 'object') textFiles[c.id] = { ...file, start: Math.min(file.frames - 1, Math.floor(d * fps + 1e-3)) };
    if (GRAPHIC.has(c.type) || c.type !== 'video') return c;
    // um fio antes do quadro certo: arredondado para cima, o FFmpeg pularia para o quadro seguinte
    const hair = 0.002;
    if (smoothed[c.id]) { smoothed[c.id] = { ...smoothed[c.id], from: Math.max(0, d - hair) }; return c; }
    return { ...c, inPoint: Math.max(0, (c.inPoint || 0) + (T.reversed(c) ? hair : -hair)) };
  });
  return { project: { ...cut.project, clips }, opts: { ...opts, textFiles, smoothed, part: 'video', frames: part.to - part.from, lead: cut.lead, duration: end - start } };
}

/** Grupos de clipes de som que tocam perto um do outro: [{ start (ms inteiros, em s), clips }]. */
function splitAudio(clips, max = MAX_AUDIO) {
  const sorted = clips.slice().sort((a, b) => a.start - b.start);
  // músicas longas ficam juntas, para não esticar os grupos dos clipes curtos
  const lists = [sorted.filter((c) => c.length > 120), sorted.filter((c) => c.length <= 120)];
  const out = [];
  for (const list of lists) for (let i = 0; i < list.length; i += max) {
    const g = list.slice(i, i + max);
    const start = Math.floor(g[0].start * 1000 + EPS) / 1000;
    out.push({ start, clips: g.map((c) => ({ ...c, start: Math.max(0, c.start - start) })) });
  }
  return out;
}

/** Precisa ser em partes? (com poucos clipes, um comando só é mais simples e igualmente rápido) */
function needsParts(project, opts) {
  const audioOnly = opts.format === 'mp3' || opts.format === 'wav';
  // a placa NVIDIA antiga grava só a imagem, num programa à parte; o som entra na emenda
  if (opts.encoder === 'h264_nvenc_old' && !audioOnly && opts.format !== 'webm') return true;
  const light = new Set(subtitleTracks(project, opts.textFiles).map((t) => t.id));
  return (!audioOnly && visualClips(project).filter((c) => !light.has(c.trackId)).length > MAX_CLIPS) || soundClips(project).length > MAX_AUDIO;
}

function freeBytes(dir) {
  try { const s = fs.statfsSync(dir); return s.bavail * s.bsize; } catch (_) { return Infinity; }
}

/**
 * Exporta o projeto (num comando só ou em partes).
 * @param {object} opts opções do buildExport (sem filterFile e subtitleLists)
 * @param {string} dir pasta temporária da exportação
 * @param {object} cb { onProgress(0..1), onFinalizing() }
 * @returns {{ done: Promise, cancel: Function }}
 */
function exportProject(project, opts, dir, { onProgress = () => {}, onFinalizing = () => {}, maxClips = MAX_CLIPS, maxAudio = MAX_AUDIO, parts = needsParts(project, opts) } = {}) {
  const running = new Set();
  let failure = null;
  const stopAll = () => { for (const j of running) j.cancel(); };
  const gpu = /^h264_(nvenc|nvenc_old|qsv|amf)$/.test(opts.encoder || '');
  let serial = 0;
  async function ffmpeg(args, total, progress, extra = {}) {
    if (failure) throw failure;
    const job = ff.runWithProgress(args, total, progress, extra);
    running.add(job);
    try { await job.done; } catch (err) {
      if (!failure) { failure = err; stopAll(); }
      throw failure;
    } finally { running.delete(job); }
  }
  async function build(prj, o, progress, extra) {
    const filterFile = path.join(dir, `filtro-${serial++}.txt`);
    const b = buildExport(prj, { ...o, filterFile });
    fs.writeFileSync(filterFile, b.filter, 'utf8');
    if (b.encode) await ffmpeg(b.encode, b.total, progress, { ...extra, bin: ff.NVENC_OLD, feed: b.args });
    else await ffmpeg(b.args, b.total, progress, extra);
  }

  async function whole() {
    const subtitleLists = writeSubtitleLists(project, opts.textFiles, dir, '');
    const hasVideo = opts.format !== 'mp3' && opts.format !== 'wav' && opts.format !== 'webm';
    await build(project, { ...opts, subtitleLists }, onProgress, { watchdog: gpu && hasVideo, onFinalizing });
  }

  async function inParts() {
    const fps = opts.fps || 30;
    const lead = opts.lead || 0;
    const length = opts.duration || projectDuration(project);
    const audioOnly = opts.format === 'mp3' || opts.format === 'wav';
    const webm = opts.format === 'webm';
    const groups = splitAudio(soundClips(project), maxAudio);

    // as partes ocupam o mesmo que o vídeo pronto, mais o som sem compressão: se não couber no disco
    // do sistema, vão para uma pasta ao lado do arquivo exportado
    const span = (g) => Math.max(...g.clips.map((c) => c.start + c.length));
    const need = groups.reduce((s, g) => s + span(g) * 48000 * 8, 0) + estimateSize({ ...opts, duration: length }) * 2;
    let work = dir;
    const beside = path.dirname(opts.output);
    if (freeBytes(dir) < need && freeBytes(beside) > freeBytes(dir)) work = fs.mkdtempSync(path.join(beside, '.maincut-'));

    const state = { video: 0, sound: 0, final: 0 };
    const weights = audioOnly ? { video: 0, sound: 0.7, final: 0.3 } : { video: 0.92, sound: 0.02, final: 0.06 };
    const report = (k, p) => {
      if (failure) return;
      state[k] = Math.max(state[k], p);
      onProgress(Object.keys(weights).reduce((s, w) => s + weights[w] * state[w], 0));
    };
    try {
      const images = async () => {
        if (audioOnly) return null;
        // só o que desenha; o som não pode influir em onde a imagem é cortada
        const visual = { ...project, clips: visualClips(project).map((c) => {
          const v = { ...c, audio: { reverse: T.reversed(c) } };
          delete v.cut; // os desenhos já vieram prontos a partir do começo deste clipe
          return v;
        }) };
        const light = new Set(subtitleTracks(visual, opts.textFiles).map((t) => t.id));
        const list = splitVideo(visual, { lead, length, fps, light, max: maxClips });
        const total = list[list.length - 1].to;
        const grain = project.clips.some((c) => c.adjust && c.adjust.grain > 0); // as partes precisam sair todas iguais
        const lines = ['ffconcat version 1.0'];
        for (const [i, part] of list.entries()) {
          const v = videoPart(visual, opts, part);
          const file = path.join(work, `parte-${i}.${webm ? 'webm' : 'mp4'}`);
          const subtitleLists = writeSubtitleLists(v.project, opts.textFiles, dir, `p${i}-`);
          await build(v.project, { ...v.opts, subtitleLists, grain, output: file },
            (p) => report('video', (part.from + p * (part.to - part.from)) / total), { watchdog: gpu && !webm });
          lines.push(`file ${path.basename(file)}`, `duration ${((part.to - part.from) / fps).toFixed(6)}`);
        }
        const listFile = path.join(work, 'partes.txt');
        fs.writeFileSync(listFile, lines.join('\n') + '\n', 'utf8');
        report('video', 1);
        return listFile;
      };
      const sound = async () => {
        const files = [];
        for (const [i, g] of groups.entries()) {
          const file = path.join(work, `som-${i}.wav`);
          await build({ ...project, clips: g.clips }, { ...opts, part: 'audio', lead: 0, duration: undefined, output: file }, (p) => report('sound', (i + p) / groups.length));
          files.push({ file, start: g.start });
        }
        report('sound', 1);
        return files;
      };
      // o som usa pouco processador: anda junto com a imagem
      const [listFile, files] = await Promise.all([images(), sound()]);
      const filterFile = path.join(dir, 'filtro-final.txt');
      const j = joinArgs({ opts, listFile, files, lead, length, filterFile });
      fs.writeFileSync(filterFile, j.filter, 'utf8');
      await ffmpeg(j.args, length, (p) => report('final', p), { onFinalizing });
    } finally {
      if (work !== dir) await fs.promises.rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
    }
  }

  return {
    done: Promise.resolve().then(() => (parts ? inParts() : whole())),
    cancel: () => { if (!failure) failure = cancelError(); stopAll(); },
  };
}

/** Comando final: emenda as partes da imagem (sem recodificar) e soma os grupos de som. */
function joinArgs({ opts, listFile, files, lead, length, filterFile }) {
  const { outputArgs } = require('./exportBuilder');
  const args = ['-hide_banner', '-y', '-nostdin'];
  if (listFile) args.push('-f', 'concat', '-safe', '0', '-i', listFile);
  const first = listFile ? 1 : 0;
  const filters = files.map((f, i) => {
    args.push('-i', f.file);
    const ms = Math.round(f.start * 1000);
    return `[${first + i}:a]aformat=sample_rates=48000:channel_layouts=stereo${ms > 0 ? `,adelay=delays=${ms}:all=1,asetpts=N/SR/TB` : ''}[g${i}]`;
  });
  const end = (lead + length).toFixed(4);
  const cut = `atrim=${lead.toFixed(4)}:${end},asetpts=PTS-STARTPTS[aout]`;
  if (!files.length) filters.push(`anullsrc=r=48000:cl=stereo,${cut}`);
  else if (files.length === 1) filters.push(`[g0]apad=whole_dur=${end},${cut}`);
  else filters.push(`${files.map((_, i) => `[g${i}]`).join('')}amix=inputs=${files.length}:duration=longest:normalize=0:dropout_transition=0,apad=whole_dur=${end},${cut}`);
  args.push('-filter_complex_script', filterFile);
  if (listFile) args.push('-map', '0:v', '-c:v', 'copy');
  args.push('-map', '[aout]', '-t', length.toFixed(3), ...outputArgs(opts.format || 'mp4'), '-progress', 'pipe:1', '-nostats', opts.output);
  return { args, filter: filters.join(';\n') };
}

module.exports = { exportProject, needsParts, splitVideo, splitAudio, videoPart, MAX_CLIPS };
