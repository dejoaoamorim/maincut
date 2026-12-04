(function () {
'use strict';
/**
 * maincut — matemática dos efeitos, compartilhada pela prévia (shader WebGL)
 * e pela exportação (filtros do FFmpeg). Tudo que muda a imagem ou o som passa por aqui,
 * para a prévia e o arquivo final ficarem iguais.
 *
 * Ordem da imagem: chroma key (sobre a cor original) → exposição → pontos de preto/branco
 *   → brilho/contraste/saturação → equilíbrio de branco × filtro pronto → desbotado (lift)
 *   → LUT → nitidez → granulação → vinheta.
 */

const ADJUST_DEFAULTS = {
  brightness: 0, contrast: 0, saturation: 0, blur: 0,
  exposure: 0, blacks: 0, whites: 0,
  temperature: 0, tint: 0,
  filter: '', filterAmount: 100,
  sharpen: 0, vignette: 0,
  chroma: null, // { color: '#00ff00', similarity: 30, blend: 25 }
  lut: null, // { file, name, amount: 0..100 } — LUT .cube importada
  grain: 0, // granulação de filme 0..100
};

const FILTERS = {
  pb: { name: 'P&B', m: [0.299, 0.587, 0.114, 0.299, 0.587, 0.114, 0.299, 0.587, 0.114] },
  sepia: { name: 'Sépia', m: [0.393, 0.769, 0.189, 0.349, 0.686, 0.168, 0.272, 0.534, 0.131] },
  quente: { name: 'Quente', m: [1.1, 0, 0, 0, 1.02, 0, 0, 0, 0.85] },
  frio: { name: 'Frio', m: [0.88, 0, 0, 0, 1.0, 0, 0, 0.02, 1.12] },
  vintage: { name: 'Vintage', m: [0.85, 0.15, 0.05, 0.08, 0.82, 0.08, 0.05, 0.12, 0.68], lift: 0.06 },
  desbotado: { name: 'Desbotado', m: [0.75, 0.2, 0.05, 0.1, 0.85, 0.05, 0.1, 0.2, 0.7], lift: 0.1 },
  cinema: { name: 'Cinema', m: [1.08, -0.02, -0.06, -0.04, 1.02, 0.02, -0.08, 0.06, 1.06] },
  vivo: { name: 'Vivo', m: [1.25, -0.15, -0.1, -0.1, 1.2, -0.1, -0.1, -0.15, 1.25] },
};

const I3 = [1, 0, 0, 0, 1, 0, 0, 0, 1];

function normAdjust(a) {
  return Object.assign({}, ADJUST_DEFAULTS, a || {});
}
/** Chave da LUT de um clipe (arquivo + intensidade), para gerar cada arquivo misturado uma vez. */
function lutKey(adjust) {
  const l = adjust && adjust.lut;
  if (!l || !l.file) return null;
  const amt = l.amount == null ? 100 : Math.round(l.amount);
  return amt > 0 ? `${l.file}|${amt}` : null;
}

function mul3(a, b) {
  const r = new Array(9);
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) {
    r[i * 3 + j] = a[i * 3] * b[j] + a[i * 3 + 1] * b[3 + j] + a[i * 3 + 2] * b[6 + j];
  }
  return r;
}

/** Ganhos RGB do equilíbrio de branco (temperatura e matiz, -100..100). */
function wbGains(temperature, tint) {
  const t = (temperature || 0) / 100, g = (tint || 0) / 100;
  return [1 + 0.25 * t, 1 - 0.2 * g, 1 - 0.25 * t];
}

/** Temperatura e matiz que deixam neutra uma cor clicada com o conta-gotas (r,g,b 0..1). */
function neutralize(r, g, b) {
  r = Math.max(r, 1e-3); g = Math.max(g, 1e-3); b = Math.max(b, 1e-3);
  const k = b / r; // (1+0.25t)/(1-0.25t) = b/r
  let t = (k - 1) / (0.25 * (k + 1));
  t = Math.max(-1, Math.min(1, t));
  const rg = 1 + 0.25 * t;
  const gGain = (rg * r) / g; // g * gGain = r * rg
  let tint = (1 - gGain) / 0.2;
  tint = Math.max(-1, Math.min(1, tint));
  return { temperature: Math.round(t * 100), tint: Math.round(tint * 100) };
}

/** Parâmetros numéricos finais, usados pelo shader e pelos filtros. */
function colorParams(adjust) {
  const a = normAdjust(adjust);
  const ev = (a.exposure / 100) * 2;
  const black = a.blacks / 200;
  const white = 1 - a.whites / 200;
  const brightness = (a.brightness / 100) * 0.3;
  const contrast = 1 + a.contrast / 100;
  const saturation = 1 + a.saturation / 100;
  const gains = wbGains(a.temperature, a.tint);
  const f = FILTERS[a.filter];
  const amt = f ? Math.max(0, Math.min(1, (a.filterAmount == null ? 100 : a.filterAmount) / 100)) : 0;
  const fm = f ? f.m.map((v, i) => I3[i] + (v - I3[i]) * amt) : I3;
  const matrix = mul3(fm, [gains[0], 0, 0, 0, gains[1], 0, 0, 0, gains[2]]);
  const lift = f && f.lift ? f.lift * amt : 0;
  const sharpen = (a.sharpen / 100) * 1.5;
  const vignette = (a.vignette / 100) * (Math.PI / 2);
  let chroma = null;
  if (a.chroma && a.chroma.color) {
    const hex = a.chroma.color.replace('#', '');
    chroma = {
      rgb: [0, 2, 4].map((i) => parseInt(hex.substr(i, 2), 16) / 255),
      hex,
      similarity: Math.max(0.01, ((a.chroma.similarity == null ? 30 : a.chroma.similarity) / 100) * 0.4),
      blend: ((a.chroma.blend == null ? 25 : a.chroma.blend) / 100) * 0.3,
    };
  }
  // granulação: ruído uniforme no brilho; o noise do FFmpeg com força s varia ±0,575·s níveis de Y
  // (Y vai de 16 a 235, então cada nível vale 1/219 da escala RGB)
  const grainStrength = Math.max(0, Math.min(100, a.grain || 0)) * 0.4;
  const grain = (grainStrength * 0.575) / 219;
  const lut = a.lut && a.lut.file && (a.lut.amount == null || a.lut.amount > 0) ? { file: a.lut.file, amount: a.lut.amount == null ? 100 : a.lut.amount } : null;
  return { ev, black, white, brightness, contrast, saturation, matrix, lift, sharpen, vignette, chroma, grain, grainStrength, lut };
}

const n4 = (v) => Number(v.toFixed(4)).toString();
const isIdentity = (m) => m.every((v, i) => Math.abs(v - I3[i]) < 1e-4);

/**
 * Filtros do FFmpeg para a imagem de um clipe.
 * Retorna { before: [...], vignette: string|null, keyed: bool } — a vinheta sai separada
 * porque ela apaga a transparência do chroma key; o montador da exportação a protege.
 */
function videoFilters(adjust, ctx) {
  const p = colorParams(adjust);
  const out = [];
  if (p.chroma) out.push(`format=yuva444p,chromakey=0x${p.chroma.hex}:${n4(p.chroma.similarity)}:${n4(p.chroma.blend)}`);
  if (Math.abs(p.ev) > 1e-4) out.push(`exposure=exposure=${n4(p.ev)}`);
  if (p.black > 1e-4 || p.white < 1 - 1e-4) {
    out.push(`colorlevels=rimin=${n4(p.black)}:gimin=${n4(p.black)}:bimin=${n4(p.black)}:rimax=${n4(p.white)}:gimax=${n4(p.white)}:bimax=${n4(p.white)}`);
  }
  if (Math.abs(p.brightness) > 1e-4 || Math.abs(p.contrast - 1) > 1e-4 || Math.abs(p.saturation - 1) > 1e-4) {
    out.push(`eq=brightness=${n4(p.brightness)}:contrast=${n4(p.contrast)}:saturation=${n4(p.saturation)}`);
  }
  if (!isIdentity(p.matrix)) {
    const k = ['rr', 'rg', 'rb', 'gr', 'gg', 'gb', 'br', 'bg', 'bb'];
    out.push('colorchannelmixer=' + p.matrix.map((v, i) => `${k[i]}=${n4(v)}`).join(':'));
  }
  if (p.lift > 1e-4) out.push(`colorlevels=romin=${n4(p.lift)}:gomin=${n4(p.lift)}:bomin=${n4(p.lift)}`);
  // LUT: o montador da exportação entrega o arquivo (já misturado com a intensidade)
  const lutFile = p.lut && ctx && ctx.lutFile;
  if (lutFile) out.push(`lut3d=file=${ctx.filterPath(lutFile)}:interp=trilinear`);
  if (p.sharpen > 1e-4) out.push(`unsharp=5:5:${n4(p.sharpen)}:5:5:0`);

  const vignette = p.vignette > 1e-4 ? `vignette=angle=${n4(p.vignette)}` : null;
  // granulação: aplicada já no tamanho final do clipe (o grão fica do tamanho de um pixel, como na prévia)
  const grain = p.grainStrength > 0.05 ? [`format=${p.chroma ? 'yuva444p' : 'yuv444p'}`, `noise=c0s=${n4(p.grainStrength)}:c0f=t+u`] : null;
  return { before: out, vignette, keyed: !!p.chroma, grain };
}

// ---------------- áudio ----------------
const AUDIO_DEFAULTS = { pitch: 0, eq: { bass: 0, mid: 0, treble: 0 }, reverse: false };

const EQ_PRESETS = {
  voz: { name: 'Voz clara', bass: -4, mid: 3, treble: 3 },
  radio: { name: 'Rádio', bass: 4, mid: 2, treble: 3 },
  telefone: { name: 'Telefone', bass: -12, mid: 6, treble: -10 },
  graves: { name: 'Mais graves', bass: 7, mid: 0, treble: -1 },
  agudos: { name: 'Mais agudos', bass: -2, mid: 0, treble: 6 },
};

/**
 * Filtros de áudio do clipe que mudam o som (sem volume/fades/velocidade).
 * A prévia gera um arquivo com estes mesmos filtros; por isso ficam juntos.
 */
function audioFilters(audio, noiseFilters) {
  const a = audio || {};
  const eq = Object.assign({ bass: 0, mid: 0, treble: 0 }, a.eq || {});
  const out = [];
  if (a.reverse) out.push('areverse');
  if (noiseFilters && noiseFilters.length) out.push(...noiseFilters);
  if (eq.bass) out.push(`bass=g=${n4(eq.bass)}:f=120:w=0.7`);
  if (eq.mid) out.push(`equalizer=f=1500:t=o:w=1.5:g=${n4(eq.mid)}`);
  if (eq.treble) out.push(`treble=g=${n4(eq.treble)}:f=6000:w=0.7`);
  const st = Math.max(-12, Math.min(12, a.pitch || 0));
  if (st) {
    const f = Math.pow(2, st / 12);
    out.push(`asetrate=${Math.round(48000 * f)}`, 'aresample=48000', `atempo=${n4(1 / f)}`);
  }
  return out;
}

const api = { ADJUST_DEFAULTS, FILTERS, EQ_PRESETS, AUDIO_DEFAULTS, normAdjust, lutKey, colorParams, videoFilters, audioFilters, wbGains, neutralize, mul3 };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCEffects = api;
})();
