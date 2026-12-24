'use strict';
/**
 * maincut — quadros intermediários por fluxo óptico.
 *
 * Para inventar o quadro que falta entre A e B, calcula para onde cada ponto da imagem andou
 * (nos dois sentidos) e leva os pontos até o meio do caminho. O movimento é medido numa versão
 * pequena em tons de cinza, do grosso para o fino:
 *  1. blocos de 8x8 procuram a melhor posição por descida de gradiente inversa (a ideia do método
 *     DIS, de Kroeger e outros, 2016), aproveitando o resultado dos blocos vizinhos;
 *  2. o campo vira um vetor por ponto e é alisado sem borrar as bordas dos objetos.
 * Só JavaScript, sem dependências. O minterpolate do FFmpeg faz parecido, mas em Full HD é mais
 * lento e erra mais (medido tirando um quadro sim, um não de vídeos reais e comparando com o que saiu).
 *
 * Um quadro é { y, u, v, a }: planos de 8 bits de um yuv420p (a = transparência, opcional).
 */
const LONG_SIDE = 480; // lado maior da imagem em que o movimento é medido
const PATCH = 8, STRIDE = 4;

const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);

/** Reduz um plano de 8 bits por um fator inteiro (média dos pontos), em Float32. */
function shrink(src, W, H, f) {
  const w = Math.floor(W / f), h = Math.floor(H / f), out = new Float32Array(w * h), k = 1 / (f * f);
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    let s = 0;
    for (let j = 0, r = y * f * W + x * f; j < f; j++, r += W) for (let i = 0; i < f; i++) s += src[r + i];
    out[o] = s * k;
  }
  return { w, h, p: out };
}
function half(im) {
  const w = im.w >> 1, h = im.h >> 1, out = new Float32Array(w * h), W = im.w, p = im.p;
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    const r = 2 * y * W + 2 * x;
    out[o] = 0.25 * (p[r] + p[r + 1] + p[r + W] + p[r + W + 1]);
  }
  return { w, h, p: out };
}
/** Derivadas horizontal e vertical. */
function gradients(im) {
  const { w, h, p } = im, gx = new Float32Array(w * h), gy = new Float32Array(w * h);
  for (let y = 0, o = 0; y < h; y++) {
    const up = y > 0 ? -w : 0, dn = y < h - 1 ? w : 0;
    for (let x = 0; x < w; x++, o++) {
      gx[o] = 0.5 * (p[x < w - 1 ? o + 1 : o] - p[x > 0 ? o - 1 : o]);
      gy[o] = 0.5 * (p[o + dn] - p[o + up]);
    }
  }
  im.gx = gx; im.gy = gy;
}
function pyramid(yPlane, W, H) {
  const f = Math.max(1, Math.ceil(Math.max(W, H) / LONG_SIDE));
  const levels = [shrink(yPlane, W, H, f)];
  while (Math.min(levels[levels.length - 1].w, levels[levels.length - 1].h) >= 2 * PATCH * 2) levels.push(half(levels[levels.length - 1]));
  levels.forEach(gradients);
  return { f, levels };
}

/** Valor entre os pontos de uma imagem, repetindo a borda. */
function sample(p, w, h, x, y) {
  x = clamp(x, 0, w - 1.001); y = clamp(y, 0, h - 1.001);
  const xi = x | 0, yi = y | 0, fx = x - xi, fy = y - yi, o = yi * w + xi;
  const a = p[o] + (p[o + 1] - p[o]) * fx, b = p[o + w] + (p[o + w + 1] - p[o + w]) * fx;
  return a + (b - a) * fy;
}

/** Passo 1: um vetor por bloco. u/v: palpite por ponto (vem do nível mais grosso), atualizado no fim. */
function patches(A, B, u, v) {
  const { w, h } = A, I0 = A.p, I1 = B.p, gx = A.gx, gy = A.gy;
  const nx = Math.floor((w - PATCH) / STRIDE) + 1 + ((w - PATCH) % STRIDE ? 1 : 0);
  const ny = Math.floor((h - PATCH) / STRIDE) + 1 + ((h - PATCH) % STRIDE ? 1 : 0);
  const pu = new Float32Array(nx * ny), pv = new Float32Array(nx * ny);
  const N = PATCH * PATCH, r = new Float32Array(N);
  let mean = 0;
  /** Diferença do bloco em (x0,y0) deslocado por (du,dv), sem contar mudança de brilho. */
  const residual = (x0, y0, du, dv) => {
    const x = clamp(x0 + du, 0, w - PATCH - 0.001), y = clamp(y0 + dv, 0, h - PATCH - 0.001);
    const xi = Math.min(x | 0, w - PATCH - 1), yi = Math.min(y | 0, h - PATCH - 1), fx = x - xi, fy = y - yi;
    const a = (1 - fx) * (1 - fy), b = fx * (1 - fy), c = (1 - fx) * fy, d = fx * fy;
    let s = 0, q = 0;
    for (let j = 0, k = 0; j < PATCH; j++) {
      let o1 = (yi + j) * w + xi, o0 = (y0 + j) * w + x0;
      for (let i = 0; i < PATCH; i++, k++, o0++, o1++) {
        const e = a * I1[o1] + b * I1[o1 + 1] + c * I1[o1 + w] + d * I1[o1 + w + 1] - I0[o0];
        r[k] = e; s += e; q += e * e;
      }
    }
    mean = s / N;
    return q - s * mean;
  };
  for (let pass = 0; pass < 2; pass++) {
    const back = pass === 1;
    for (let m = 0; m < nx * ny; m++) {
      const id = back ? nx * ny - 1 - m : m;
      const ix = id % nx, iy = (id / nx) | 0;
      const x0 = Math.min(ix * STRIDE, w - PATCH), y0 = Math.min(iy * STRIDE, h - PATCH);
      if (!back) { const o = (y0 + 4) * w + x0 + 4; pu[id] = u[o]; pv[id] = v[o]; }
      let cu = pu[id], cv = pv[id], best = residual(x0, y0, cu, cv);
      const step = back ? 1 : -1;
      for (const nb of [ix + step >= 0 && ix + step < nx ? id + step : -1, iy + step >= 0 && iy + step < ny ? id + step * nx : -1]) {
        if (nb < 0 || (pu[nb] === cu && pv[nb] === cv)) continue;
        const e = residual(x0, y0, pu[nb], pv[nb]);
        if (e < best) { best = e; cu = pu[nb]; cv = pv[nb]; }
      }
      // matriz do bloco (sem a média, para ignorar mudança de brilho)
      let sx = 0, sy = 0, xx = 0, xy = 0, yy = 0;
      for (let j = 0; j < PATCH; j++) for (let i = 0, o = (y0 + j) * w + x0; i < PATCH; i++, o++) {
        const a = gx[o], b = gy[o];
        sx += a; sy += b; xx += a * a; xy += a * b; yy += b * b;
      }
      xx -= (sx * sx) / N; xy -= (sx * sy) / N; yy -= (sy * sy) / N;
      const lambda = 1 + 0.001 * (xx + yy);
      xx += lambda; yy += lambda;
      const det = 1 / (xx * yy - xy * xy);
      const u0 = cu, v0 = cv;
      let fu = cu, fv = cv, e = residual(x0, y0, fu, fv);
      for (let it = 0; it < (back ? 5 : 8); it++) {
        let bx = 0, by = 0;
        for (let j = 0, k = 0; j < PATCH; j++) for (let i = 0, o = (y0 + j) * w + x0; i < PATCH; i++, o++, k++) {
          const d = r[k] - mean;
          bx += gx[o] * d; by += gy[o] * d;
        }
        const du = (yy * bx - xy * by) * det, dv = (xx * by - xy * bx) * det;
        fu -= du; fv -= dv;
        if (Math.abs(fu - u0) > PATCH || Math.abs(fv - v0) > PATCH) break;
        e = residual(x0, y0, fu, fv);
        if (e < best) { best = e; cu = fu; cv = fv; } else break;
        if (du * du + dv * dv < 0.0004) break;
      }
      pu[id] = cu; pv[id] = cv;
    }
  }
  // um vetor por ponto: média dos blocos que passam por ele; quem combina melhor pesa mais
  const wt = new Float32Array(w * h);
  u.fill(0); v.fill(0);
  for (let id = 0; id < nx * ny; id++) {
    const x0 = Math.min((id % nx) * STRIDE, w - PATCH), y0 = Math.min(((id / nx) | 0) * STRIDE, h - PATCH);
    const cu = pu[id], cv = pv[id];
    residual(x0, y0, cu, cv);
    for (let j = 0, k = 0; j < PATCH; j++) for (let i = 0, o = (y0 + j) * w + x0; i < PATCH; i++, o++, k++) {
      const d = Math.abs(r[k] - mean), q = d < 1 ? 1 : 1 / d;
      wt[o] += q; u[o] += q * cu; v[o] += q * cv;
    }
  }
  for (let o = 0; o < w * h; o++) { const q = 1 / wt[o]; u[o] *= q; v[o] *= q; }
}

/**
 * Passo 2: ajusta e alisa o campo (brilho e contorno constantes, com peso menor para quem foge).
 * Cada volta recalcula os pesos e resolve o sistema aos poucos (SOR).
 */
function refine(A, B, u, v, outer, inner) {
  const { w, h } = A, n = w * h, I0 = A.p;
  const F = () => new Float32Array(n);
  const a11 = F(), a12 = F(), a22 = F(), b1 = F(), b2 = F(), sm = F(), du = F(), dv = F();
  const ALPHA = 10, GAMMA = 5, EPS = 0.001, OMEGA = 1.7;
  const I1 = B.p, Gx = B.gx, Gy = B.gy, Ax = A.gx, Ay = A.gy;
  const wI = F(), wx = F(), wy = F();
  for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
    const px = clamp(x + u[o], 0, w - 1.001), py = clamp(y + v[o], 0, h - 1.001);
    const xi = px | 0, yi = py | 0, fx = px - xi, fy = py - yi, q = yi * w + xi;
    const c0 = (1 - fx) * (1 - fy), c1 = fx * (1 - fy), c2 = (1 - fx) * fy, c3 = fx * fy;
    wI[o] = c0 * I1[q] + c1 * I1[q + 1] + c2 * I1[q + w] + c3 * I1[q + w + 1];
    wx[o] = c0 * Gx[q] + c1 * Gx[q + 1] + c2 * Gx[q + w] + c3 * Gx[q + w + 1];
    wy[o] = c0 * Gy[q] + c1 * Gy[q + 1] + c2 * Gy[q + w] + c3 * Gy[q + w + 1];
  }
  const wim = { w, h, p: wI };
  gradients(wim);
  // segundas derivadas da imagem deslocada (contorno constante)
  const gxx = { w, h, p: wx }, gyy = { w, h, p: wy };
  gradients(gxx); gradients(gyy);
  for (let it = 0; it < outer; it++) {
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
      const ix = 0.5 * (wx[o] + Ax[o]), iy = 0.5 * (wy[o] + Ay[o]), iz = wI[o] - I0[o];
      const xx = gxx.gx[o], xy = gxx.gy[o], yy = gyy.gy[o], xz = wx[o] - Ax[o], yz = wy[o] - Ay[o];
      const e = iz + ix * du[o] + iy * dv[o], ex = xz + xx * du[o] + xy * dv[o], ey = yz + xy * du[o] + yy * dv[o];
      // fora do quadro não há o que comparar
      const px = x + u[o], py = y + v[o];
      const inside = px >= 0 && py >= 0 && px <= w - 1 && py <= h - 1 ? 1 : 0;
      const n0 = 1 / (ix * ix + iy * iy + 0.1), nx = 1 / (xx * xx + xy * xy + 0.1), ny = 1 / (xy * xy + yy * yy + 0.1);
      const pd = inside * 5 * n0 / Math.sqrt(e * e * n0 + EPS), pg = inside * GAMMA / Math.sqrt(ex * ex * nx + ey * ey * ny + EPS);
      a11[o] = pd * ix * ix + pg * (xx * xx * nx + xy * xy * ny);
      a12[o] = pd * ix * iy + pg * (xx * xy * nx + xy * yy * ny);
      a22[o] = pd * iy * iy + pg * (xy * xy * nx + yy * yy * ny);
      b1[o] = -(pd * ix * iz + pg * (xx * xz * nx + xy * yz * ny));
      b2[o] = -(pd * iy * iz + pg * (xy * xz * nx + yy * yz * ny));
      const r = x < w - 1 ? o + 1 : o, d = y < h - 1 ? o + w : o;
      const uo = u[o] + du[o], vo = v[o] + dv[o];
      const ux = u[r] + du[r] - uo, uy = u[d] + du[d] - uo, vx = v[r] + dv[r] - vo, vy = v[d] + dv[d] - vo;
      sm[o] = ALPHA / Math.sqrt(ux * ux + uy * uy + vx * vx + vy * vy + EPS);
    }
    for (let k = 0; k < inner; k++) {
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
        const so = sm[o];
        let sw = 0, su = 0, sv = 0;
        if (x > 0) { const q = o - 1, s = sm[q]; sw += s; su += s * (u[q] + du[q]); sv += s * (v[q] + dv[q]); }
        if (x < w - 1) { const q = o + 1; sw += so; su += so * (u[q] + du[q]); sv += so * (v[q] + dv[q]); }
        if (y > 0) { const q = o - w, s = sm[q]; sw += s; su += s * (u[q] + du[q]); sv += s * (v[q] + dv[q]); }
        if (y < h - 1) { const q = o + w; sw += so; su += so * (u[q] + du[q]); sv += so * (v[q] + dv[q]); }
        du[o] += OMEGA * ((b1[o] + su - sw * u[o] - a12[o] * dv[o]) / (a11[o] + sw) - du[o]);
        dv[o] += OMEGA * ((b2[o] + sv - sw * v[o] - a12[o] * du[o]) / (a22[o] + sw) - dv[o]);
      }
    }
  }
  for (let o = 0; o < n; o++) { u[o] += clamp(du[o], -4, 4); v[o] += clamp(dv[o], -4, 4); }
}

/** Campo de movimento de A para B, em pontos da imagem de medição. */
function flow(PA, PB) {
  let u = null, v = null;
  for (let l = PA.levels.length - 1; l >= 0; l--) {
    const A = PA.levels[l], B = PB.levels[l], n = A.w * A.h;
    const nu = new Float32Array(n), nv = new Float32Array(n);
    if (u) {
      const C = PA.levels[l + 1];
      for (let y = 0, o = 0; y < A.h; y++) for (let x = 0; x < A.w; x++, o++) {
        const cx = (x - 0.5) / 2, cy = (y - 0.5) / 2;
        nu[o] = 2 * sample(u, C.w, C.h, cx, cy); nv[o] = 2 * sample(v, C.w, C.h, cx, cy);
      }
    }
    u = nu; v = nv;
    patches(A, B, u, v);
    refine(A, B, u, v, 1, 4); // mais voltas não melhoram o resultado e demoram o dobro
  }
  return { u, v };
}

/** Média numa janela de (2r+1) x (2r+1) pontos. */
function blur(src, w, h, r) {
  const tmp = new Float32Array(w * h), out = new Float32Array(w * h), k = 1 / (2 * r + 1);
  for (let y = 0; y < h; y++) {
    const o = y * w;
    let s = 0;
    for (let i = -r; i <= r; i++) s += src[o + clamp(i, 0, w - 1)];
    for (let x = 0; x < w; x++) { tmp[o + x] = s * k; s += src[o + Math.min(w - 1, x + r + 1)] - src[o + Math.max(0, x - r)]; }
  }
  for (let x = 0; x < w; x++) {
    let s = 0;
    for (let i = -r; i <= r; i++) s += tmp[clamp(i, 0, h - 1) * w + x];
    for (let y = 0; y < h; y++) { out[y * w + x] = s * k; s += tmp[Math.min(h - 1, y + r + 1) * w + x] - tmp[Math.max(0, y - r) * w + x]; }
  }
  return out;
}
/**
 * Onde o movimento não é confiável numa região (rápido demais, borrado), quanto usar da mistura
 * simples dos dois quadros (0 a 1): fica um rastro suave em vez de pedaços soltos da imagem.
 */
function trust(bad, w, h) {
  const m = blur(blur(bad, w, h, 6), w, h, 6);
  for (let o = 0; o < m.length; o++) { const x = clamp((m[o] - 0.12) / 0.2, 0, 1); m[o] = x * x * (3 - 2 * x); }
  return blur(m, w, h, 4);
}

/** Diferença média entre duas imagens pequenas e o quanto a distribuição de tons mudou (0 a 1). */
function change(A, B) {
  const n = A.p.length, h = new Int32Array(32);
  let s = 0, hd = 0;
  for (let i = 0; i < n; i++) { s += Math.abs(A.p[i] - B.p[i]); h[A.p[i] >> 3]++; h[B.p[i] >> 3]--; }
  for (const x of h) hd += Math.abs(x);
  return { diff: s / n, hist: hd / (2 * n) };
}

/** Cria o gerador de quadros intermediários para um tamanho de imagem. */
function createInterpolator(W, H) {
  const cw = (W + 1) >> 1, ch = (H + 1) >> 1;
  const pyr = (fr) => fr.pyr || (fr.pyr = pyramid(fr.y, W, H));

  /** Corte de cena entre dois quadros vizinhos: não faz sentido misturar nem interpolar. */
  function isCut(a, b) {
    if (b.cutFrom === a) return b.cut;
    const A = pyr(a), B = pyr(b), l = Math.min(2, A.levels.length - 1);
    const c = change(A.levels[l], B.levels[l]);
    b.cutFrom = a;
    b.cut = c.diff > 12 && c.hist > 0.35;
    return b.cut;
  }

  /** Movimento entre dois quadros vizinhos, nos dois sentidos. */
  function motion(a, b) {
    if (b.motionFrom === a) return b.motion;
    const A = pyr(a), B = pyr(b);
    b.motionFrom = a;
    b.motion = { f: A.f, w: A.levels[0].w, h: A.levels[0].h, A: A.levels[0].p, B: B.levels[0].p, ab: flow(A, B), ba: flow(B, A) };
    return b.motion;
  }

  /**
   * Movimento e pesos vistos do instante t (0 = a, 1 = b), por ponto da imagem de medição.
   * Cada ponto dos dois quadros é levado ao seu lugar em t; onde caem dois, fica o que combina
   * melhor nos dois quadros. O que só existe num deles (apareceu ou sumiu atrás de algo) vem só dele.
   */
  function middle(m, t) {
    const { w, h, A, B, ab, ba } = m, n = w * h;
    const mu = new Float32Array(n), mv = new Float32Array(n), cost = new Float32Array(n).fill(1e9), wa = new Float32Array(n), bad = new Float32Array(n);
    const splat = (fu, fv, s, tt) => { // s = +1: a partir de A; -1: a partir de B
      for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
        const u = s * fu[o], v = s * fv[o]; // sempre no sentido A -> B
        const ax = x - (s > 0 ? 0 : u), ay = y - (s > 0 ? 0 : v), bx = ax + u, by = ay + v;
        const X = ax + t * u, Y = ay + t * v;
        const xi = Math.floor(X), yi = Math.floor(Y);
        if (xi < -1 || yi < -1 || xi >= w || yi >= h) continue;
        const ra = sample(A, w, h, ax, ay), rb = sample(B, w, h, bx, by);
        const e = Math.abs(ra - rb) + 0.02 * tt;
        for (let j = 0; j < 2; j++) for (let i = 0; i < 2; i++) {
          const qx = xi + i, qy = yi + j;
          if (qx < 0 || qy < 0 || qx >= w || qy >= h) continue;
          const q = qy * w + qx;
          // pontos mais longe do lugar certo pesam menos
          const c = e + 2 * (Math.abs(X - qx) + Math.abs(Y - qy));
          if (c < cost[q]) { cost[q] = c; mu[q] = u; mv[q] = v; }
        }
      }
    };
    splat(ab.u, ab.v, 1, t); splat(ba.u, ba.v, -1, 1 - t);
    // buracos: o vizinho preenchido mais próximo na linha (o de menor movimento costuma ser o fundo)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const o = y * w + x;
        if (cost[o] < 1e9) continue;
        let e = x; while (e < w && cost[y * w + e] >= 1e9) e++;
        const L = x > 0 ? o - 1 : -1, R = e < w ? y * w + e : -1;
        const pick = L < 0 ? R : R < 0 ? L : mu[L] ** 2 + mv[L] ** 2 <= mu[R] ** 2 + mv[R] ** 2 ? L : R;
        for (let k = x; k < e; k++) { const q = y * w + k; mu[q] = pick < 0 ? 0 : mu[pick]; mv[q] = pick < 0 ? 0 : mv[pick]; cost[q] = 1e8; }
        x = e;
      }
    }
    // de onde vem cada ponto: o quadro mais próximo pesa mais, e quem está escondido não pesa
    for (let y = 0, o = 0; y < h; y++) for (let x = 0; x < w; x++, o++) {
      const u = mu[o], v = mv[o], ax = x - t * u, ay = y - t * v, bx = ax + u, by = ay + v;
      const ea = Math.hypot(sample(ab.u, w, h, ax, ay) - u, sample(ab.v, w, h, ax, ay) - v);
      const eb = Math.hypot(sample(ba.u, w, h, bx, by) + u, sample(ba.v, w, h, bx, by) + v);
      const inA = ax >= -0.5 && ay >= -0.5 && ax <= w - 0.5 && ay <= h - 0.5 ? 1 : 0.001;
      const inB = bx >= -0.5 && by >= -0.5 && bx <= w - 0.5 && by <= h - 0.5 ? 1 : 0.001;
      const ka = (1 - t) * inA * Math.exp(-ea * ea) + 1e-4 * (1 - t), kb = t * inB * Math.exp(-eb * eb) + 1e-4 * t;
      wa[o] = ka / (ka + kb);
      // os dois sentidos discordam, ou os pontos não se parecem: o movimento medido não é confiável
      const off = Math.min(ea, eb) / 3, dif = Math.abs(sample(A, w, h, ax, ay) - sample(B, w, h, bx, by)) / 60;
      bad[o] = Math.min(1, inA < 1 || inB < 1 ? 0 : Math.max(off, dif * Math.min(1, ea, eb)));
    }
    return { mu: blur(mu, w, h, 1), mv: blur(mv, w, h, 1), wa: blur(wa, w, h, 1), mix: trust(bad, w, h) };
  }

  /** Leva um plano de a e b até t. sx: pontos do plano por ponto da imagem de medição. */
  function warp(pa, pb, pw, ph, m, mid, t, scale, out) {
    const { w, h } = m, { mu, mv, wa, mix } = mid, inv = 1 / scale;
    // colunas da imagem de medição para cada x, com fração
    const X0 = new Int32Array(pw), FX = new Float32Array(pw);
    for (let x = 0; x < pw; x++) { const s = clamp((x + 0.5) * inv - 0.5, 0, w - 1.001); X0[x] = s | 0; FX[x] = s - X0[x]; }
    const maxX = pw - 1, maxY = ph - 1;
    for (let y = 0, o = 0; y < ph; y++) {
      const s = clamp((y + 0.5) * inv - 0.5, 0, h - 1.001), y0 = s | 0, fy = s - y0, r0 = y0 * w, gy = 1 - fy;
      for (let x = 0; x < pw; x++, o++) {
        const q = r0 + X0[x], fx = FX[x], gx = 1 - fx;
        const k0 = gx * gy, k1 = fx * gy, k2 = gx * fy, k3 = fx * fy;
        const u = scale * (k0 * mu[q] + k1 * mu[q + 1] + k2 * mu[q + w] + k3 * mu[q + w + 1]);
        const v = scale * (k0 * mv[q] + k1 * mv[q + 1] + k2 * mv[q + w] + k3 * mv[q + w + 1]);
        const a = k0 * wa[q] + k1 * wa[q + 1] + k2 * wa[q + w] + k3 * wa[q + w + 1];
        let ax = x - t * u, ay = y - t * v, bx = ax + u, by = ay + v;
        ax = ax < 0 ? 0 : ax > maxX ? maxX : ax; ay = ay < 0 ? 0 : ay > maxY ? maxY : ay;
        bx = bx < 0 ? 0 : bx > maxX ? maxX : bx; by = by < 0 ? 0 : by > maxY ? maxY : by;
        let i = ax | 0, j = ay | 0, f = ax - i, g = ay - j, p = j * pw + i;
        let dx = i < maxX ? 1 : 0, dy = j < maxY ? pw : 0;
        const va = (pa[p] * (1 - f) + pa[p + dx] * f) * (1 - g) + (pa[p + dy] * (1 - f) + pa[p + dy + dx] * f) * g;
        i = bx | 0; j = by | 0; f = bx - i; g = by - j; p = j * pw + i;
        dx = i < maxX ? 1 : 0; dy = j < maxY ? pw : 0;
        const vb = (pb[p] * (1 - f) + pb[p + dx] * f) * (1 - g) + (pb[p + dy] * (1 - f) + pb[p + dy + dx] * f) * g;
        const c = k0 * mix[q] + k1 * mix[q + 1] + k2 * mix[q + w] + k3 * mix[q + w + 1];
        const r = va * a + vb * (1 - a);
        out[o] = r + c * (pa[o] * (1 - t) + pb[o] * t - r) + 0.5;
      }
    }
  }

  /** Quadro no instante t entre a e b (0 < t < 1), pelo movimento. */
  function between(a, b, t) {
    const m = motion(a, b), mid = middle(m, t);
    const out = { y: new Uint8Array(W * H), u: new Uint8Array(cw * ch), v: new Uint8Array(cw * ch), a: a.a ? new Uint8Array(W * H) : null };
    warp(a.y, b.y, W, H, m, mid, t, m.f, out.y);
    warp(a.u, b.u, cw, ch, m, mid, t, m.f / 2, out.u);
    warp(a.v, b.v, cw, ch, m, mid, t, m.f / 2, out.v);
    if (a.a) warp(a.a, b.a, W, H, m, mid, t, m.f, out.a);
    return out;
  }

  /** Média de vários quadros com pesos (que somam 1). */
  function average(frames, weights) {
    if (frames.length === 1) return frames[0];
    const mix = (key) => {
      if (!frames[0][key]) return null;
      const n = frames[0][key].length, out = new Uint8Array(n), acc = new Float32Array(n).fill(0.5);
      frames.forEach((fr, i) => { const p = fr[key], k = weights[i]; for (let o = 0; o < n; o++) acc[o] += p[o] * k; });
      for (let o = 0; o < n; o++) out[o] = acc[o];
      return out;
    };
    return { y: mix('y'), u: mix('u'), v: mix('v'), a: mix('a') };
  }

  return { isCut, between, average };
}

module.exports = { createInterpolator };
