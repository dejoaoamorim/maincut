(function () {
'use strict';
/**
 * maincut — áreas que seguem o objeto. O caminho fica em ar.track.kf = [[tempo, x, y], ...]:
 * tempo no arquivo de mídia (segundos) e x/y do canto de cima à esquerda (0..1 no quadro do clipe).
 * Assim o caminho continua certo se o clipe for aparado ou dividido.
 */

/** Posição da área num tempo do arquivo (interpolação linear; fora do caminho, fica na ponta). */
function areaPos(ar, mt) {
  const kf = ar && ar.track && ar.track.kf;
  if (!kf || !kf.length) return { x: ar.x, y: ar.y };
  let x, y;
  if (mt <= kf[0][0]) { x = kf[0][1]; y = kf[0][2]; }
  else if (mt >= kf[kf.length - 1][0]) { const e = kf[kf.length - 1]; x = e[1]; y = e[2]; }
  else {
    let lo = 0, hi = kf.length - 1;
    while (hi - lo > 1) { const m = (lo + hi) >> 1; if (kf[m][0] <= mt) lo = m; else hi = m; }
    const a = kf[lo], b = kf[hi], f = (mt - a[0]) / ((b[0] - a[0]) || 1);
    x = a[1] + (b[1] - a[1]) * f;
    y = a[2] + (b[2] - a[2]) * f;
  }
  return { x: Math.max(0, Math.min(1 - ar.w, x)), y: Math.max(0, Math.min(1 - ar.h, y)) };
}

/** Tira pontos que quase não mudam o caminho (Ramer–Douglas–Peucker em x e y juntos). */
function simplify(kf, tol) {
  if (kf.length < 3) return kf.slice();
  const keep = new Uint8Array(kf.length);
  keep[0] = keep[kf.length - 1] = 1;
  const stack = [[0, kf.length - 1]];
  while (stack.length) {
    const [a, b] = stack.pop();
    let best = -1, bi = -1;
    for (let i = a + 1; i < b; i++) {
      const f = (kf[i][0] - kf[a][0]) / ((kf[b][0] - kf[a][0]) || 1);
      const dx = kf[i][1] - (kf[a][1] + (kf[b][1] - kf[a][1]) * f);
      const dy = kf[i][2] - (kf[a][2] + (kf[b][2] - kf[a][2]) * f);
      const d = Math.max(Math.abs(dx), Math.abs(dy));
      if (d > best) { best = d; bi = i; }
    }
    if (best > tol) { keep[bi] = 1; stack.push([a, bi], [bi, b]); }
  }
  return kf.filter((_, i) => keep[i]);
}

const n5 = (v) => Number(v.toFixed(5)).toString();
/**
 * Expressão do FFmpeg (em t, o tempo do quadro na cadeia do clipe) para x (axis 1) ou y (axis 2).
 * t = (tempo do arquivo - inPoint) / velocidade + shift. Sem "if" aninhado: soma de trechos
 * lineares com clip(), que o FFmpeg lê sem limite de profundidade.
 * No reverso (`outPoint` informado) o caminho é percorrido do fim para o começo.
 */
function pathExpr(ar, axis, inPoint, speed, shift, outPoint) {
  const back = outPoint != null;
  const kf = back ? ar.track.kf.slice().reverse() : ar.track.kf;
  const T = (mt) => (back ? outPoint - mt : mt - inPoint) / speed + shift;
  let e = n5(kf[0][axis]);
  for (let i = 0; i < kf.length - 1; i++) {
    const t0 = T(kf[i][0]), t1 = T(kf[i + 1][0]);
    const dv = kf[i + 1][axis] - kf[i][axis];
    if (Math.abs(dv) < 1e-6 || t1 - t0 < 1e-6) continue;
    const slope = dv / (t1 - t0);
    e += `${slope >= 0 ? '+' : '-'}${n5(Math.abs(slope))}*(clip(t,${n5(t0)},${n5(t1)})-${n5(t0)})`;
  }
  const max = 1 - (axis === 1 ? ar.w : ar.h);
  return `max(0,min(${n5(max)},${e}))`;
}

const api = { areaPos, simplify, pathExpr };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCAreas = api;
})();
