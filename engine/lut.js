(function () {
'use strict';
/**
 * maincut — LUTs de cor (.cube, padrão Adobe/Resolve). Funções puras, usadas pela prévia
 * (textura WebGL) e pela exportação (filtro lut3d do FFmpeg).
 */

/** Lê um .cube 3D -> { size, data: Float32Array (r mais rápido, depois g, depois b), title } */
function parseCube(text) {
  let size = 0, title = '';
  let dmin = [0, 0, 0], dmax = [1, 1, 1];
  const vals = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === '#') continue;
    const up = line.toUpperCase();
    if (up.startsWith('TITLE')) { title = line.replace(/^TITLE\s*/i, '').replace(/^"|"$/g, ''); continue; }
    if (up.startsWith('LUT_3D_SIZE')) { size = parseInt(line.split(/\s+/)[1], 10); continue; }
    if (up.startsWith('LUT_1D_SIZE')) throw new Error('LUT 1D não é suportada (use uma LUT 3D)');
    if (up.startsWith('DOMAIN_MIN')) { dmin = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (up.startsWith('DOMAIN_MAX')) { dmax = line.split(/\s+/).slice(1, 4).map(Number); continue; }
    if (/^[A-Z_]/.test(up)) continue; // outras palavras-chave
    const p = line.split(/\s+/);
    if (p.length < 3) continue;
    vals.push(Number(p[0]), Number(p[1]), Number(p[2]));
  }
  if (!(size >= 2 && size <= 256)) throw new Error('arquivo .cube sem LUT_3D_SIZE válido');
  if (vals.length < size * size * size * 3) throw new Error('arquivo .cube incompleto');
  const data = new Float32Array(size * size * size * 3);
  for (let i = 0; i < data.length; i++) {
    const c = i % 3;
    const v = vals[i];
    data[i] = Number.isFinite(v) ? (v - dmin[c]) / ((dmax[c] - dmin[c]) || 1) : 0;
  }
  return { size, data, title };
}

/** Mistura a LUT com a identidade (intensidade 0..1) e devolve o texto .cube. */
function cubeText(lut, amount) {
  const n = lut.size, a = amount == null ? 1 : Math.max(0, Math.min(1, amount));
  const out = ['TITLE "maincut"', `LUT_3D_SIZE ${n}`, 'DOMAIN_MIN 0 0 0', 'DOMAIN_MAX 1 1 1'];
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const id = [r / (n - 1), g / (n - 1), b / (n - 1)];
    const v = [0, 1, 2].map((k) => id[k] + (lut.data[i + k] - id[k]) * a);
    out.push(v.map((x) => x.toFixed(6)).join(' '));
    i += 3;
  }
  return out.join('\n') + '\n';
}

/**
 * Textura para a prévia: tira de n*n x n pixels RGBA (8 bits). A fatia de azul b fica em
 * x = b*n .. b*n+n-1; dentro dela x = vermelho e y = verde.
 */
function toStrip(lut) {
  const n = lut.size;
  const w = n * n, px = new Uint8Array(w * n * 4);
  let i = 0;
  for (let b = 0; b < n; b++) for (let g = 0; g < n; g++) for (let r = 0; r < n; r++) {
    const o = (g * w + b * n + r) * 4;
    for (let k = 0; k < 3; k++) px[o + k] = Math.round(Math.max(0, Math.min(1, lut.data[i + k])) * 255);
    px[o + 3] = 255;
    i += 3;
  }
  return { width: w, height: n, pixels: px, size: n };
}

/**
 * Caminho de arquivo dentro de um filtro do FFmpeg. São dois níveis de leitura: o das opções
 * do filtro (escapa \\ ' e :, como o "C:" do Windows) e o do grafo (entre aspas simples).
 */
function filterPath(p) {
  const opt = String(p).replace(/\\/g, '/').replace(/[\\':]/g, (m) => '\\' + m);
  return "'" + opt.replace(/'/g, "'\\''") + "'";
}

const api = { parseCube, cubeText, toStrip, filterPath };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCLut = api;
})();
