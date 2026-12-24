'use strict';
/* maincut — estado do projeto, desfazer/refazer e utilitários */
const MC = (window.MC = {});

MC.uid = () => Math.random().toString(36).slice(2, 10);
MC.clamp = (v, a, b) => Math.min(b, Math.max(a, v));
MC.clone = (o) => JSON.parse(JSON.stringify(o));

MC.PRESETS = {
  '16:9': { w: 1920, h: 1080, label: 'YouTube' },
  '9:16': { w: 1080, h: 1920, label: 'Reels / TikTok' },
  '1:1': { w: 1080, h: 1080, label: 'Quadrado' },
  '4:5': { w: 1080, h: 1350, label: 'Feed' },
  '4:3': { w: 1440, h: 1080, label: 'Clássico' },
};

MC.EMBEDDED_FONTS = ['Montserrat', 'Roboto', 'Open Sans', 'Lato', 'Poppins', 'Inter', 'Merriweather', 'Libre Baskerville', 'Playfair Display'];
MC.FONTS = [...MC.EMBEDDED_FONTS, 'Segoe UI', 'Arial', 'Arial Black', 'Bahnschrift', 'Calibri', 'Cambria', 'Georgia', 'Impact', 'Tahoma', 'Times New Roman', 'Trebuchet MS', 'Verdana', 'Courier New', 'Comic Sans MS', 'Segoe Script', 'Consolas'];

MC.newProject = () => {
  const tl = MC.uid();
  return {
  version: 1,
  timelines: [{ id: tl, name: 'Timeline 1' }],
  activeTimeline: tl,
  name: 'Projeto sem título',
  canvas: { w: 1920, h: 1080, preset: '16:9', bg: '#000000', bgBlur: false, fps: 30, auto: true },
  media: [],
  tracks: [
    { id: MC.uid(), kind: 'text', name: 'Texto 1' },
    { id: MC.uid(), kind: 'video', name: 'Vídeo 1' },
    { id: MC.uid(), kind: 'audio', name: 'Áudio 1' },
  ],
  clips: [],
  };
};

MC.state = {
  project: MC.newProject(),
  path: null,
  dirty: false,
  selection: new Set(),
  time: 0,
  playing: false,
  rate: 1, // velocidade da reprodução (J/L): negativa toca para trás
  zoom: 80, // px por segundo
  snap: true,
  visuals: {}, // mediaId -> { strip, wave } (cache, não vai para o arquivo)
  missing: new Set(),
  relinked: {}, // mediaId -> novo local do arquivo (mídia localizada nesta sessão)
  useProxies: (() => { try { return localStorage.getItem('mc.useProxies') !== '0'; } catch (_) { return true; } })(),
  // 'auto': proxy só para vídeo pesado (4K, HEVC, 10 bits...); 'all': para qualquer vídeo
  proxyMode: (() => { try { return localStorage.getItem('mc.proxyMode') === 'all' ? 'all' : 'auto'; } catch (_) { return 'auto'; } })(),
  // aceleração pela placa de vídeo na exportação (Configurações)
  gpuExport: (() => { try { return localStorage.getItem('mc.gpuExport') !== '0'; } catch (_) { return true; } })(),
  previewQuality: (() => { try { return Number(localStorage.getItem('mc.previewQuality')) || 1; } catch (_) { return 1; } })(),
};

// ---------- eventos ----------
const listeners = {};
MC.on = (evt, fn) => { (listeners[evt] = listeners[evt] || []).push(fn); };
MC.emit = (evt, data) => { (listeners[evt] || []).forEach((fn) => fn(data)); };

// ---------- desfazer / refazer ----------
const undoStack = [];
const redoStack = [];
let pending = null;

MC.beginEdit = () => { if (pending === null) pending = JSON.stringify(MC.state.project); };
MC.endEdit = () => {
  if (pending === null) return;
  const now = JSON.stringify(MC.state.project);
  if (now !== pending) {
    undoStack.push(pending);
    if (undoStack.length > 150) undoStack.shift();
    redoStack.length = 0;
    MC.setDirty(true);
  }
  pending = null;
  MC.emit('change');
};
/** Alteração completa com desfazer. */
MC.edit = (fn) => { MC.beginEdit(); const r = fn(MC.state.project); MC.endEdit(); return r; };
/** Alteração ao vivo (arrastando um controle) — chame endEdit ao soltar. */
MC.live = (fn) => { MC.beginEdit(); fn(MC.state.project); MC.emit('change', { live: true }); };

function restore(json) {
  // o nome acompanha o arquivo salvo, não o histórico: desfazer não volta para "Projeto sem título"
  const { name, nameFor } = MC.state.project;
  MC.state.project = Object.assign(JSON.parse(json), { name, nameFor });
  // mídia localizada continua no lugar novo ao desfazer/refazer
  for (const m of MC.state.project.media) Object.assign(m, MC.state.relinked[m.id]);
  const ids = new Set(MC.state.project.clips.map((c) => c.id));
  for (const id of [...MC.state.selection]) if (!ids.has(id)) MC.state.selection.delete(id);
  MC.setDirty(true);
  MC.emit('change');
  MC.emit('project');
}
MC.undo = () => {
  if (pending !== null) MC.endEdit();
  if (!undoStack.length) return;
  redoStack.push(JSON.stringify(MC.state.project));
  restore(undoStack.pop());
};
MC.redo = () => {
  if (!redoStack.length) return;
  undoStack.push(JSON.stringify(MC.state.project));
  restore(redoStack.pop());
};
MC.canUndo = () => undoStack.length > 0;
MC.canRedo = () => redoStack.length > 0;
MC.resetHistory = () => { undoStack.length = 0; redoStack.length = 0; pending = null; };

MC.setDirty = (d) => { MC.state.dirty = d; MC.emit('dirty'); };

// ---------- consultas ----------
MC.mediaById = (id) => MC.state.project.media.find((m) => m.id === id);
MC.clipById = (id) => MC.state.project.clips.find((c) => c.id === id);
MC.trackById = (id) => MC.state.project.tracks.find((t) => t.id === id);
/** O clipe está numa trilha bloqueada (cadeado)? */
MC.clipLocked = (c) => !!(c && MC.trackById(c.trackId)?.locked);
MC.duration = () => MC.state.project.clips.reduce((e, c) => Math.max(e, c.start + c.length), 0);
/**
 * Trecho a exportar, marcado com I e O (project.range = { in, out }; cada marca é opcional).
 * Devolve { start, end } dentro da timeline, ou null se não há trecho válido.
 */
MC.exportRange = () => {
  const r = MC.state.project.range;
  if (!r) return null;
  const start = r.in == null ? 0 : r.in;
  const end = Math.min(r.out == null ? Infinity : r.out, MC.duration());
  return end - start > 0.01 ? { start, end } : null;
};
MC.selectedClips = () => MC.state.project.clips.filter((c) => MC.state.selection.has(c.id));
MC.trackKindFor = (clipType) => (clipType === 'audio' ? 'audio' : clipType === 'text' || clipType === 'shape' || clipType === 'group' ? 'text' : 'video');
MC.clipsOn = (trackId) => MC.state.project.clips.filter((c) => c.trackId === trackId).sort((a, b) => a.start - b.start);

/** Duração máxima de um clipe com mídia, sem mudar o quadro em que ele começa (pelo tamanho do arquivo). */
MC.maxLength = (clip) => {
  const m = clip.mediaId && MC.mediaById(clip.mediaId);
  if (!m || m.type === 'image' || !m.duration) return Infinity;
  return clip.length + MCTime.room(clip, m.duration).tail;
};

MC.overlaps = (trackId, start, end, ignoreIds) => MC.state.project.clips.some(
  (c) => c.trackId === trackId && !(ignoreIds && ignoreIds.has(c.id)) && c.start < end - 1e-4 && c.start + c.length > start + 1e-4
);

/** Primeiro ponto livre a partir de `from` numa trilha para um clipe de tamanho `len`. */
MC.freeSpot = (trackId, from, len) => {
  let t = from;
  for (const c of MC.clipsOn(trackId)) {
    if (c.start + c.length <= t + 1e-4) continue;
    if (c.start >= t + len - 1e-4) break;
    t = c.start + c.length;
  }
  return t;
};

/** Acha (ou cria) uma trilha do tipo pedido com espaço livre no intervalo. */
MC.trackWithRoom = (project, kind, start, len, preferId) => {
  // a trilha de legendas só recebe legendas (títulos e GCs vão para as outras trilhas de texto)
  // trilhas bloqueadas não recebem nada novo
  const tracks = project.tracks.filter((t) => t.kind === kind && !t.subtitles && !t.locked);
  const ordered = kind === 'video' ? tracks.slice().reverse() : tracks; // vídeo: de baixo para cima
  if (preferId) {
    const p = tracks.find((t) => t.id === preferId);
    if (p && !MC.overlaps(p.id, start, start + len)) return p;
  }
  for (const t of ordered) if (!MC.overlaps(t.id, start, start + len)) return t;
  return MC.addTrack(project, kind);
};

MC.addTrack = (project, kind) => {
  const names = { video: 'Vídeo', audio: 'Áudio', text: 'Texto' };
  // próximo número livre (se o Vídeo 2 foi removido e sobrou o 3, o novo é o 4)
  const used = project.tracks.filter((t) => t.kind === kind).map((t) => Number((t.name.match(/(\d+)\s*$/) || [])[1]) || 0);
  const n = Math.max(project.tracks.filter((t) => t.kind === kind).length, ...used) + 1;
  const track = { id: MC.uid(), kind, name: `${names[kind]} ${n}` };
  if (kind === 'audio') project.tracks.push(track);
  else if (kind === 'text') project.tracks.unshift(track);
  else {
    // novo vídeo fica acima dos vídeos existentes (abaixo dos textos)
    const firstVideo = project.tracks.findIndex((t) => t.kind === 'video');
    const idx = firstVideo === -1 ? project.tracks.findIndex((t) => t.kind === 'audio') : firstVideo;
    project.tracks.splice(idx === -1 ? project.tracks.length : idx, 0, track);
  }
  return track;
};

// ---------- keyframes ----------
const KF_STATIC = {
  x: (c) => c.transform.x, y: (c) => c.transform.y, scale: (c) => (c.transform.scale == null ? 1 : c.transform.scale),
  opacity: (c) => (c.opacity == null ? 1 : c.opacity), volume: (c) => (c.audio && c.audio.volume != null ? c.audio.volume : 1),
};
/** Tempo do cursor dentro do clipe (preso às bordas dele). */
MC.clipLocalTime = (clip) => MC.clamp(MC.state.time - clip.start, 0, Math.max(0, clip.length - 1e-3));
/** O cursor está sobre o clipe? (keyframes só são criados aí) */
MC.cursorInClip = (clip) => MC.state.time >= clip.start - 1e-4 && MC.state.time <= clip.start + clip.length + 1e-4;
/** Valor de uma propriedade no instante do cursor (com keyframes) ou o valor fixo. */
MC.propValue = (clip, prop) => MCKeys.valueAt(clip, prop, MC.state.time - clip.start, KF_STATIC[prop](clip));
/**
 * Muda uma propriedade: se ela tem keyframes, grava (ou atualiza) o keyframe no cursor;
 * senão muda o valor fixo, como sempre.
 */
MC.setProp = (clip, prop, v) => {
  // posição é uma coisa só: mexer em x (ou y) grava o keyframe dos dois
  const pair = prop === 'x' ? 'y' : prop === 'y' ? 'x' : null;
  if (MCKeys.has(clip, prop) || (pair && MCKeys.has(clip, pair))) {
    const t = MC.clipLocalTime(clip);
    if (pair && MCKeys.indexAt(clip, pair, t) < 0) MCKeys.set(clip, pair, t, MC.propValue(clip, pair));
    MCKeys.set(clip, prop, t, v);
    return;
  }
  if (prop === 'x' || prop === 'y' || prop === 'scale') clip.transform[prop] = v;
  else if (prop === 'opacity') clip.opacity = v;
  else if (prop === 'volume') clip.audio.volume = v;
};
MC.KF_STATIC = KF_STATIC;

// ---------- criação de clipes ----------
MC.defaultText = () => ({
  content: 'Seu texto aqui', font: 'Segoe UI', size: 72, color: '#ffffff', bold: true, italic: false,
  align: 'center', stroke: '#000000', strokeWidth: 0, shadow: true, bg: false, bgColor: '#004aad', bgOpacity: 1,
});

MC.makeClip = (type, media, trackId, start, extra) => {
  const clip = {
    id: MC.uid(), type, trackId, mediaId: media ? media.id : null,
    start, inPoint: 0, speed: 1,
    length: type === 'text' || type === 'shape' ? 4 : type === 'image' ? 5 : Math.max(0.1, (media && media.duration) || 5),
    transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, flipH: false, flipV: false, fit: 'fit' },
    crop: { l: 0, t: 0, r: 0, b: 0 },
    opacity: 1,
    adjust: window.MCEffects ? MCEffects.normAdjust({}) : { brightness: 0, contrast: 0, saturation: 0, blur: 0 },
    areas: [],
    audio: { volume: 1, fadeIn: 0, fadeOut: 0, noise: '', muted: false, pitch: 0, eq: { bass: 0, mid: 0, treble: 0 }, reverse: false },
  };
  if (type === 'text') {
    clip.text = MC.defaultText();
    clip.transform.y = 0.8;
  }
  if (type === 'shape') clip.shape = MC.defaultShape();
  if (type === 'text' || type === 'shape' || type === 'group') clip.anim = { in: { type: 'none', dur: 0.5 }, out: { type: 'none', dur: 0.5 } };
  if (type === 'group') { clip.layers = []; clip.length = 5; }
  return Object.assign(clip, extra || {});
};

/** Adiciona uma mídia à timeline (no cursor ou no fim), escolhendo a trilha certa. */
MC.addMediaToTimeline = (media, at, preferTrackId) => {
  if (!media) return null;
  const kind = media.type === 'audio' ? 'audio' : 'video';
  return MC.edit((p) => {
    const clip = MC.makeClip(media.type, media, null, 0);
    let start = at == null ? MC.state.time : at;
    let track = preferTrackId && MC.trackById(preferTrackId);
    if (!track || track.kind !== kind || track.locked) {
      track = MC.trackWithRoom(p, kind, start, clip.length);
    }
    if (MC.overlaps(track.id, start, start + clip.length)) start = MC.freeSpot(track.id, start, clip.length);
    clip.trackId = track.id;
    clip.start = start;
    p.clips.push(clip);
    MC.state.selection = new Set([clip.id]);
    return clip;
  });
};

// ---------- formatos ----------
MC.fmtTime = (t, withFrames) => {
  t = Math.max(0, t || 0);
  const h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = Math.floor(t % 60);
  const cs = Math.floor((t % 1) * 100);
  const base = (h ? h + ':' + String(m).padStart(2, '0') : String(m).padStart(2, '0')) + ':' + String(s).padStart(2, '0');
  return withFrames === false ? base : base + '.' + String(cs).padStart(2, '0');
};

/** Código de tempo HH:MM:SS:QQ (QQ = quadro dentro do segundo). */
MC.timecode = (t, fps) => {
  fps = Math.round(fps || 30);
  const total = Math.round(Math.max(0, t || 0) * fps);
  const f = total % fps, s = Math.floor(total / fps);
  const p2 = (n) => String(n).padStart(2, '0');
  return `${p2(Math.floor(s / 3600))}:${p2(Math.floor((s % 3600) / 60))}:${p2(s % 60)}:${p2(f)}`;
};

MC.fileUrl = (p) => {
  if (!p) return '';
  let s = p.replace(/\\/g, '/');
  if (!s.startsWith('/')) s = '/' + s;
  return 'file://' + encodeURI(s).replace(/#/g, '%23').replace(/\?/g, '%3F');
};

MC.toast = (msg, ms = 2600) => {
  const el = document.getElementById('toast');
  el.textContent = msg;
  el.classList.add('show');
  clearTimeout(MC._toastT);
  MC._toastT = setTimeout(() => el.classList.remove('show'), ms);
};

MC.escape = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
