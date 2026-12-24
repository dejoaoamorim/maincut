(function () {
'use strict';
/**
 * maincut — exportar só um trecho da timeline (marcas de início e fim, teclas I e O).
 *
 * Em vez de montar a timeline inteira e jogar fora o que não interessa, o projeto é recortado:
 * clipes fora do trecho saem e os que já estavam tocando no início dele começam no ponto certo do
 * arquivo. Assim, 1 minuto no meio de uma entrevista de 1 hora exporta como um vídeo de 1 minuto.
 *
 * Um clipe não pode ser cortado no meio de um fade, transição ou animação (o efeito recomeçaria).
 * Nesse caso o recorte começa um pouco antes, e essa sobra (`lead`) é descartada na exportação.
 */
const mod = (name, global) => (typeof module !== 'undefined' && module.exports ? require(name) : window[global]);
const GRAPHIC = new Set(['text', 'shape', 'group']);
const EPS = 1e-4;

/** Intervalos da timeline em que o clipe não pode ser cortado. */
function busyWindows(clip, plan) {
  if (GRAPHIC.has(clip.type)) return []; // desenhados quadro a quadro: podem começar em qualquer ponto
  const start = clip.start, end = clip.start + clip.length;
  const au = clip.audio || {};
  // imagem num sentido e som no outro: cada um perderia uma ponta diferente do arquivo
  if (!!au.reverse !== mod('./clip-time', 'MCTime').reversed(clip)) return [[start, end]];
  const out = [];
  if (au.fadeIn > 0) out.push([start, start + au.fadeIn]);
  if (au.fadeOut > 0) out.push([end - au.fadeOut, end]);
  const an = clip.anim || {};
  const animated = (a) => a && a.type && a.type !== 'none';
  const dur = (a) => Math.max(0.05, Math.min(a.dur || 0.5, clip.length));
  if (animated(an.in)) out.push([start, start + dur(an.in)]);
  if (animated(an.out)) out.push([end - dur(an.out), end]);
  // a duração da transição é limitada pelo tamanho dos dois clipes: sobra pelo menos `d` do que sai
  const e = plan[clip.id] || {};
  for (const tr of [e.in, e.out]) if (tr) out.push([tr.T - tr.d, tr.wb]);
  return out.map(([a, b]) => [Math.max(start, a), b]);
}

/** Último ponto antes de `t` (em quadros inteiros) em que todos os clipes podem ser cortados. */
function safeStart(project, plan, t, fps) {
  const windows = project.clips.flatMap((c) => busyWindows(c, plan));
  let at = t;
  for (;;) {
    const hit = windows.find(([a, b]) => a < at - EPS && at < b - EPS);
    if (!hit) return at;
    at = Math.max(0, t - Math.ceil((t - hit[0]) * fps - 1e-6) / fps);
  }
}

/** Cópia do clipe sem os primeiros `d` segundos. */
function cutHead(clip, d) {
  const c = JSON.parse(JSON.stringify(clip));
  c.length = clip.length - d;
  if (GRAPHIC.has(c.type)) {
    // o desenho continua sendo o do clipe inteiro, a partir de `from`
    c.cut = { from: d, length: clip.length };
    return c;
  }
  if (c.type === 'video' || c.type === 'audio') c.inPoint = mod('./clip-time', 'MCTime').trimmedIn(clip, d, 0);
  delete c.transition;
  if (c.anim && c.anim.in) c.anim.in = { type: 'none' };
  if (c.audio) c.audio.fadeIn = 0;
  const KF = mod('./keyframes', 'MCKeys');
  KF.shift(c, -d);
  KF.prune(c);
  return c;
}

/**
 * Recorta o projeto para exportar de range.start a range.end.
 * @returns {{ project: object, lead: number, duration: number }} projeto com o tempo começando em 0,
 *   segundos a descartar no começo e duração do arquivo final (opts.lead e opts.duration do buildExport).
 */
function cutProject(project, range, fps) {
  const plan = mod('./transitions', 'MCTrans').plan(project);
  const from = safeStart(project, plan, range.start, fps);
  const clips = [];
  for (const c of project.clips) {
    const e = plan[c.id];
    const appears = e && e.in ? Math.min(e.in.wa, c.start) : c.start;
    if (c.start + c.length <= from + EPS || appears >= range.end - EPS) continue;
    const d = from - c.start;
    const cut = d > EPS ? cutHead(c, d) : { ...c };
    cut.start = Math.max(0, c.start - from);
    // textos e GCs animados: não desenha os quadros depois do fim do trecho
    if (GRAPHIC.has(c.type)) {
      const visible = range.end - from - cut.start;
      if (cut.length > visible) {
        cut.cut = cut.cut || { from: 0, length: c.length };
        cut.length = visible;
      }
    }
    clips.push(cut);
  }
  return { project: { ...project, clips }, lead: range.start - from, duration: range.end - range.start };
}

const api = { cutProject, safeStart };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCRange = api;
})();
