(function () {
'use strict';
/**
 * maincut — keyframes: posição, escala, opacidade e volume mudando ao longo do clipe.
 *
 * Guardados em clip.keyframes = { x: [{ t, v, e }], y: [...], scale, opacity, volume }
 *  - t: segundos desde o início do clipe (tempo da timeline)
 *  - v: valor na mesma unidade do campo (x/y 0..1 do quadro, escala 1 = 100%, opacidade e volume 0..1+)
 *  - e: como chega no próximo keyframe: 'linear' (padrão) ou 'smooth' (suave na saída e na chegada)
 *
 * Antes do primeiro keyframe vale o primeiro valor; depois do último, o último.
 * A exportação usa as expressões do FFmpeg geradas aqui (variável t) e a prévia avalia as
 * MESMAS expressões (pelo interpretador de engine/transitions.js) — ou valueAt, que faz a
 * mesma conta direto em JavaScript.
 */

const PROPS = ['x', 'y', 'scale', 'opacity', 'volume'];
const VISUAL_PROPS = ['x', 'y', 'scale', 'opacity'];
const EPS = 1 / 120; // dois keyframes mais perto que isso são o mesmo

const n = (v) => Number(Number(v).toFixed(5)).toString();

/** Lista ordenada de keyframes de uma propriedade (ou null se não tem). */
function list(clip, prop) {
  const k = clip && clip.keyframes && clip.keyframes[prop];
  return k && k.length ? k : null;
}
/** O clipe tem keyframes (em alguma propriedade, ou na pedida)? */
function has(clip, prop) {
  if (prop) return !!list(clip, prop);
  return PROPS.some((p) => list(clip, p));
}
const hasVisual = (clip) => VISUAL_PROPS.some((p) => list(clip, p));

const smooth = (p) => p * p * (3 - 2 * p);

/** Valor no tempo local (segundos desde o início do clipe). */
function valueAt(clip, prop, local, fallback) {
  const k = list(clip, prop);
  if (!k) return fallback;
  if (local <= k[0].t) return k[0].v;
  for (let i = 0; i < k.length - 1; i++) {
    const a = k[i], b = k[i + 1];
    if (local < b.t) {
      let p = (local - a.t) / Math.max(1e-6, b.t - a.t);
      if (a.e === 'smooth') p = smooth(p);
      return a.v + (b.v - a.v) * p;
    }
  }
  return k[k.length - 1].v;
}

/**
 * Expressão do FFmpeg para o valor em função de `tv` (tempo da timeline, ou local com t0 = 0).
 * Forma "soma de degraus": v0 + Σ (v[i+1]-v[i]) * progresso_i — sem ifs aninhados.
 */
function expr(kfs, tv = 't', t0 = 0) {
  let s = n(kfs[0].v);
  for (let i = 0; i < kfs.length - 1; i++) {
    const a = kfs[i], b = kfs[i + 1];
    const dv = b.v - a.v;
    if (Math.abs(dv) < 1e-9) continue;
    const P = `clip((${tv}-${n(t0 + a.t)})/${n(Math.max(1e-6, b.t - a.t))},0,1)`;
    const p = a.e === 'smooth' ? `(${P}*${P}*(3-2*${P}))` : P;
    s += `${dv < 0 ? '-' : '+'}${n(Math.abs(dv))}*${p}`;
  }
  return s;
}

/** Escala de referência: a maior do clipe (a exportação redimensiona uma vez nela e só reduz depois). */
function refScale(clip) {
  const k = list(clip, 'scale');
  const s = clip.transform && clip.transform.scale != null ? clip.transform.scale : 1;
  return k ? Math.max(0.01, ...k.map((f) => f.v)) : s;
}

/**
 * Clipe "parado" usado para a geometria quando há keyframes: escala de referência e opacidade 1
 * (a opacidade animada entra pela transparência do movimento). Sem keyframes visuais, o próprio clipe.
 */
function base(clip) {
  if (!hasVisual(clip)) return clip;
  const out = Object.assign({}, clip, { transform: Object.assign({}, clip.transform, { scale: refScale(clip) }) });
  if (list(clip, 'opacity')) out.opacity = 1;
  return out;
}

/** Partes do movimento (expressões em tv) para juntar com as transições. */
function motionParts(clip, tv = 't') {
  const tr = clip.transform || {};
  const out = { dx: null, dy: null, scale: null, alpha: null };
  const kx = list(clip, 'x'), ky = list(clip, 'y'), ks = list(clip, 'scale'), ko = list(clip, 'opacity');
  const x0 = tr.x == null ? 0.5 : tr.x, y0 = tr.y == null ? 0.5 : tr.y;
  if (kx) out.dx = `(${expr(kx, tv, clip.start)}-${n(x0)})`;
  if (ky) out.dy = `(${expr(ky, tv, clip.start)}-${n(y0)})`;
  if (ks) out.scale = `max(0.0001,(${expr(ks, tv, clip.start)})/${n(refScale(clip))})`;
  if (ko) out.alpha = `clip(${expr(ko, tv, clip.start)},0,1)`;
  return out;
}

/** Cópia rasa do clipe com os valores animados no tempo local (para desenhar e selecionar). */
function effective(clip, local) {
  if (!hasVisual(clip)) return clip;
  const tr = clip.transform || {};
  return Object.assign({}, clip, {
    transform: Object.assign({}, tr, {
      x: valueAt(clip, 'x', local, tr.x),
      y: valueAt(clip, 'y', local, tr.y),
      scale: valueAt(clip, 'scale', local, tr.scale == null ? 1 : tr.scale),
    }),
    opacity: valueAt(clip, 'opacity', local, clip.opacity == null ? 1 : clip.opacity),
  });
}

/** Índice do keyframe no tempo local (ou -1). */
function indexAt(clip, prop, local) {
  const k = list(clip, prop);
  if (!k) return -1;
  return k.findIndex((f) => Math.abs(f.t - local) < EPS);
}

/** Cria (ou troca o valor de) um keyframe. */
function set(clip, prop, local, v, e) {
  clip.keyframes = clip.keyframes || {};
  const k = (clip.keyframes[prop] = clip.keyframes[prop] || []);
  const i = k.findIndex((f) => Math.abs(f.t - local) < EPS);
  if (i >= 0) { k[i].v = v; if (e) k[i].e = e; return k[i]; }
  // um keyframe novo segue a curva do anterior
  const prev = k.filter((f) => f.t < local).pop();
  const f = { t: Number(local.toFixed(4)), v, e: e || (prev && prev.e) || 'linear' };
  k.push(f);
  k.sort((a, b) => a.t - b.t);
  return f;
}

/** Apaga o keyframe no tempo local; sem keyframes, a propriedade volta a ser fixa no último valor. */
function remove(clip, prop, local) {
  const k = list(clip, prop);
  if (!k) return;
  const i = indexAt(clip, prop, local);
  if (i < 0) return;
  const [f] = k.splice(i, 1);
  if (!k.length) { clear(clip, prop); setStatic(clip, prop, f.v); }
}

/** Remove todos os keyframes da propriedade, fixando o valor que ela tem agora. */
function clear(clip, prop, keepValueAt) {
  if (!clip.keyframes) return;
  if (keepValueAt != null && list(clip, prop)) setStatic(clip, prop, valueAt(clip, prop, keepValueAt));
  delete clip.keyframes[prop];
  if (!Object.keys(clip.keyframes).length) delete clip.keyframes;
}

function setStatic(clip, prop, v) {
  if (prop === 'x' || prop === 'y' || prop === 'scale') { clip.transform = clip.transform || {}; clip.transform[prop] = v; }
  else if (prop === 'opacity') clip.opacity = v;
  else if (prop === 'volume') { clip.audio = clip.audio || {}; clip.audio.volume = v; }
}

/** Todos os tempos (locais) com keyframe, sem repetir. */
function times(clip, props) {
  const out = [];
  for (const p of props || PROPS) for (const f of list(clip, p) || []) if (!out.some((t) => Math.abs(t - f.t) < EPS)) out.push(f.t);
  return out.sort((a, b) => a - b);
}

/** Desloca todos os keyframes (ex.: aparar o começo do clipe mantém cada keyframe no mesmo quadro do vídeo). */
function shift(clip, dt) {
  if (!clip.keyframes) return;
  for (const p of Object.keys(clip.keyframes)) for (const f of clip.keyframes[p]) f.t = Number((f.t + dt).toFixed(4));
}
/** Multiplica os tempos (mudança de velocidade). */
function scaleTimes(clip, k) {
  if (!clip.keyframes) return;
  for (const p of Object.keys(clip.keyframes)) for (const f of clip.keyframes[p]) f.t = Number((f.t * k).toFixed(4));
}
/**
 * Tira os keyframes que não fazem mais diferença: fora do clipe, só fica o mais próximo de
 * cada lado (ele ainda define a curva dentro do clipe).
 */
function prune(clip) {
  if (!clip.keyframes) return;
  for (const p of Object.keys(clip.keyframes)) {
    const k = clip.keyframes[p];
    const before = k.filter((f) => f.t < -EPS), after = k.filter((f) => f.t > clip.length + EPS);
    const inside = k.filter((f) => f.t >= -EPS && f.t <= clip.length + EPS);
    clip.keyframes[p] = [...before.slice(-1), ...inside, ...after.slice(0, 1)];
  }
}
/** Divide os keyframes no corte: a parte da direita recebe os tempos deslocados; a curva não muda. */
function split(left, right, d) {
  shift(right, -d);
  prune(left);
  prune(right);
}

const api = { PROPS, VISUAL_PROPS, EPS, list, has, hasVisual, valueAt, expr, refScale, base, motionParts, effective, indexAt, set, remove, clear, times, shift, scaleTimes, prune, split };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCKeys = api;
})();
