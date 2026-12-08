(function () {
'use strict';
/**
 * maincut — transições entre clipes e animações de entrada/saída de imagens.
 *
 * Tudo aqui é escrito como expressões no formato do FFmpeg (variável t = tempo da timeline).
 * A exportação usa as expressões direto nos filtros (overlay, scale, geq) e a prévia avalia
 * as MESMAS expressões com o pequeno interpretador abaixo. Assim a prévia é igual ao arquivo.
 */

const TRANSITIONS = {
  fade: { name: 'Dissolver', overlap: true },
  black: { name: 'Para preto', overlap: false, color: '#000000' },
  white: { name: 'Para branco', overlap: false, color: '#ffffff' },
  zoomIn: { name: 'Zoom in', overlap: true },
  zoomOut: { name: 'Zoom out', overlap: true },
  zoomBlur: { name: 'Zoom com desfoque', overlap: false },
  slide: { name: 'Deslizar', overlap: true },
  push: { name: 'Empurrar', overlap: true },
  wipe: { name: 'Cortina', overlap: true },
};
const VISUAL = new Set(['video', 'image']);
const KF = () => (typeof module !== 'undefined' && module.exports ? require('./keyframes') : window.MCKeys);

// ---------- interpretador de expressões (subconjunto do FFmpeg) ----------
const FN = {
  clip: (x, a, b) => Math.min(b, Math.max(a, x)),
  if: (c, a, b) => (c ? a : b === undefined ? 0 : b),
  lt: (a, b) => (a < b ? 1 : 0),
  gt: (a, b) => (a > b ? 1 : 0),
  lte: (a, b) => (a <= b ? 1 : 0),
  gte: (a, b) => (a >= b ? 1 : 0),
  between: (x, a, b) => (x >= a && x <= b ? 1 : 0),
  pow: Math.pow, min: Math.min, max: Math.max, abs: Math.abs, trunc: Math.trunc,
};
const cache = new Map();
function compile(src) {
  let f = cache.get(src);
  if (f) return f;
  if (cache.size > 3000) cache.clear();
  let i = 0;
  const s = src.replace(/\s+/g, '');
  const peek = () => s[i];
  function primary() {
    if (peek() === '(') { i++; const v = expr(); i++; return v; }
    if (peek() === '-') { i++; const v = primary(); return (env) => -v(env); }
    const m = /^(\d+\.?\d*(?:e-?\d+)?|[a-zA-Z_]\w*)/.exec(s.slice(i));
    if (!m) throw new Error('expressão inválida: ' + src);
    i += m[0].length;
    const tok = m[0];
    if (/^\d/.test(tok)) { const n = Number(tok); return () => n; }
    if (peek() === '(') {
      i++;
      const args = [];
      if (peek() !== ')') { args.push(expr()); while (peek() === ',') { i++; args.push(expr()); } }
      i++;
      const fn = FN[tok];
      if (!fn) throw new Error('função desconhecida: ' + tok);
      if (tok === 'if') return (env) => (args[0](env) ? args[1](env) : args[2] ? args[2](env) : 0);
      return (env) => fn(...args.map((a) => a(env)));
    }
    return (env) => env[tok];
  }
  function power() {
    const b = primary();
    if (peek() === '^') { i++; const e = power(); return (env) => Math.pow(b(env), e(env)); }
    return b;
  }
  function term() {
    let v = power();
    while (peek() === '*' || peek() === '/') {
      const op = s[i++], r = power(), l = v;
      v = op === '*' ? (env) => l(env) * r(env) : (env) => l(env) / r(env);
    }
    return v;
  }
  function expr() {
    let v = term();
    while (peek() === '+' || peek() === '-') {
      const op = s[i++], r = term(), l = v;
      v = op === '+' ? (env) => l(env) + r(env) : (env) => l(env) - r(env);
    }
    return v;
  }
  f = expr();
  cache.set(src, f);
  return f;
}
function evalExpr(src, t) { return compile(src)({ t }); }

// ---------- peças das expressões ----------
const n = (v) => Number(Number(v).toFixed(4)).toString();
const P = (a, d, tv) => `clip((${tv}-${n(a)})/${n(d)},0,1)`; // progresso 0..1 de a até a+d
const easeInOut = (p) => `if(lt(${p},0.5),4*pow(${p},3),1-pow(2-2*${p},3)/2)`;
const easeOut = (p) => `(1-pow(1-${p},3))`;
const backOut = (p) => `(1+2.70158*pow(${p}-1,3)+1.70158*pow(${p}-1,2))`;
const inWin = (a, b, tv, inside, outside) => `if(between(${tv},${n(a)},${n(b)}),${inside},${outside})`;

/**
 * Plano das transições: para cada clipe, quanto ele se estende antes/depois (quadro congelado)
 * e quais janelas de transição o afetam. A transição fica no clipe que ENTRA e usa o clipe
 * imediatamente anterior na mesma trilha (se houver).
 */
function plan(project) {
  const out = {};
  const get = (id) => (out[id] = out[id] || { pre: 0, post: 0, in: null, out: null });
  for (const b of project.clips) {
    const tr = b.transition;
    if (!tr || !TRANSITIONS[tr.type] || !VISUAL.has(b.type)) continue;
    const a = project.clips.find((c) => c.id !== b.id && c.trackId === b.trackId && VISUAL.has(c.type) && Math.abs(c.start + c.length - b.start) < 0.05);
    let d = Math.max(0.1, Math.min(tr.dur || 0.8, 3, b.length, a ? a.length : Infinity));
    const T = b.start, wa = T - d / 2, wb = T + d / 2;
    const info = { type: tr.type, T, wa, wb, d };
    const eb = get(b.id);
    eb.in = info;
    if (TRANSITIONS[tr.type].overlap) eb.pre = d / 2;
    if (a) {
      const ea = get(a.id);
      ea.out = info;
      if (TRANSITIONS[tr.type].overlap) ea.post = d / 2;
    }
  }
  return out;
}

/** Animações de entrada e saída de imagens (as mesmas dos textos, em expressões). */
function animParts(clip, tv) {
  const parts = { alpha: [], dx: [], dy: [], scale: [], wipe: [], windows: [] };
  const an = clip.anim || {};
  const len = clip.length;
  const add = (a, dir) => {
    if (!a || !a.type || a.type === 'none' || a.type === 'typewriter') return;
    const d = Math.max(0.05, Math.min(a.dur || 0.5, len));
    // entrada: progresso de 0 a 1 no início; saída: de 1 a 0 no fim
    const s = dir === 'in' ? clip.start : clip.start + len - d;
    const p = dir === 'in' ? P(s, d, tv) : `(1-${P(s, d, tv)})`;
    const e = easeOut(p);
    const w = (v, neutral) => inWin(s, s + d, tv, v, neutral);
    parts.windows.push([s, s + d]);
    switch (a.type) {
      case 'fade': parts.alpha.push(w(e, 1)); break;
      case 'slideLeft': parts.dx.push(w(`-(1-${e})*0.3`, 0)); parts.alpha.push(w(`min(1,${p}*3)`, 1)); break;
      case 'slideRight': parts.dx.push(w(`(1-${e})*0.3`, 0)); parts.alpha.push(w(`min(1,${p}*3)`, 1)); break;
      case 'slideUp': parts.dy.push(w(`(1-${e})*0.2`, 0)); parts.alpha.push(w(`min(1,${p}*3)`, 1)); break;
      case 'slideDown': parts.dy.push(w(`-(1-${e})*0.2`, 0)); parts.alpha.push(w(`min(1,${p}*3)`, 1)); break;
      case 'zoom': parts.scale.push(w(`(0.6+0.4*${e})`, 1)); parts.alpha.push(w(e, 1)); break;
      case 'pop': parts.scale.push(w(`max(0.01,${backOut(p)})`, 1)); parts.alpha.push(w(`min(1,${p}*4)`, 1)); break;
      case 'wipe': parts.wipe.push(w(e, 1)); break;
    }
  };
  add(an.in, 'in');
  add(an.out, 'out');
  return parts;
}

/**
 * Movimento completo de um clipe visual (vídeo ou imagem): transições + animações.
 * Devolve expressões em t (ou null quando não há nada).
 *  alpha 0..1 · dx/dy em fração da tela · scale · wipe (fração visível a partir da esquerda)
 *  color { hex, expr } quantidade de cor (para preto/branco) · blur 0..1 (zoom com desfoque)
 */
function motion(clip, pl, tv = 't') {
  const e = pl && pl[clip.id];
  const parts = animParts(clip, tv);
  let color = null;
  const blur = [];
  const side = (info, role) => {
    if (!info) return;
    const { type, T, wa, wb, d } = info;
    const p = P(wa, d, tv);
    const half1 = P(wa, d / 2, tv), half2 = P(T, d / 2, tv);
    parts.windows.push([wa, wb]);
    const w = (v, neutral) => inWin(wa, wb, tv, v, neutral);
    if (type === 'fade') { if (role === 'in') parts.alpha.push(w(p, 1)); }
    else if (type === 'black' || type === 'white') {
      const hex = TRANSITIONS[type].color;
      color = { hex, expr: role === 'in' ? w(`(1-${half2})`, 0) : w(half1, 0) };
    } else if (type === 'slide') { if (role === 'in') parts.dx.push(w(`(1-${easeInOut(p)})`, 0)); }
    else if (type === 'push') parts.dx.push(w(role === 'in' ? `(1-${easeInOut(p)})` : `-${easeInOut(p)}`, 0));
    else if (type === 'wipe') { if (role === 'in') parts.wipe.push(w(easeInOut(p), 1)); }
    else if (type === 'zoomIn') {
      if (role === 'in') parts.alpha.push(w(p, 1));
      else parts.scale.push(w(`(1+0.6*${easeInOut(p)})`, 1));
    } else if (type === 'zoomOut') {
      if (role === 'in') { parts.alpha.push(w(p, 1)); parts.scale.push(w(`(1+0.6*(1-${easeInOut(p)}))`, 1)); }
    } else if (type === 'zoomBlur') {
      if (role === 'in') { parts.scale.push(w(`(1+0.5*pow(1-${half2},2))`, 1)); blur.push(w(`(1-${half2})`, 0)); }
      else { parts.scale.push(w(`(1+0.5*pow(${half1},2))`, 1)); blur.push(w(half1, 0)); }
    }
  };
  if (e) { side(e.in, 'in'); side(e.out, 'out'); }
  // deslocamento só das transições/animações (o fundo desfocado segue estes, não os keyframes)
  const tdx = parts.dx.length ? parts.dx.join('+') : null, tdy = parts.dy.length ? parts.dy.join('+') : null;
  // keyframes de posição, escala e opacidade (valem o clipe inteiro, inclusive a extensão da transição)
  const kf = KF().motionParts(clip, tv);
  if (kf.dx) parts.dx.push(kf.dx);
  if (kf.dy) parts.dy.push(kf.dy);
  if (kf.scale) parts.scale.push(kf.scale);
  if (kf.alpha) {
    parts.alpha.push(kf.alpha);
    parts.windows.push([clip.start - (e ? e.pre : 0), clip.start + clip.length + (e ? e.post : 0)]);
  }
  const mul = (a) => (a.length ? a.join('*') : null);
  const sum = (a) => (a.length ? a.join('+') : null);
  return {
    alpha: mul(parts.alpha), dx: sum(parts.dx), dy: sum(parts.dy), scale: mul(parts.scale),
    wipe: parts.wipe.length ? (parts.wipe.length === 1 ? parts.wipe[0] : `min(${parts.wipe.join(',')})`) : null,
    color, blur: sum(blur), windows: parts.windows, tdx, tdy,
    pre: e ? e.pre : 0, post: e ? e.post : 0,
  };
}

/** Valores numéricos do movimento no tempo t (para a prévia). */
function motionAt(m, t) {
  const v = (x, d) => (x ? evalExpr(x, t) : d);
  return {
    alpha: MathClamp(v(m.alpha, 1)), dx: v(m.dx, 0), dy: v(m.dy, 0), tdx: v(m.tdx, 0), tdy: v(m.tdy, 0), scale: Math.max(0.01, v(m.scale, 1)),
    wipe: MathClamp(v(m.wipe, 1)), color: m.color ? { hex: m.color.hex, amt: MathClamp(evalExpr(m.color.expr, t)) } : null,
    blur: MathClamp(v(m.blur, 0)),
  };
}
const MathClamp = (x) => Math.min(1, Math.max(0, x));
const hasMotion = (m) => !!(m.alpha || m.dx || m.dy || m.scale || m.wipe || m.color || m.blur || m.pre || m.post);

const api = { TRANSITIONS, plan, motion, motionAt, hasMotion, evalExpr, compile };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCTrans = api;
})();
