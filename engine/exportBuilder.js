(function () {
'use strict';
/**
 * maincut — monta os argumentos do FFmpeg a partir do projeto.
 * Função pura (sem acesso a disco), para poder ser testada isoladamente.
 *
 * Convenções do projeto (iguais às da prévia em src/js/render.js):
 *  - clip.start / clip.length em segundos na timeline
 *  - clip.inPoint em segundos no arquivo de origem; trecho usado = length * speed
 *  - transform.x / transform.y = centro do clipe, 0..1 do quadro
 *  - adjust.blur em px na referência de 1080 px de altura
 */

const REF_H = 1080;

function even(n) {
  n = Math.max(2, Math.round(n));
  return n % 2 ? n + 1 : n;
}
function num(n, d = 4) {
  return Number(n.toFixed(d)).toString();
}
function hexColor(c) {
  return '0x' + String(c || '#000000').replace('#', '').slice(0, 6);
}

/** Tamanho final do vídeo exportado a partir da proporção do quadro e da resolução escolhida (lado menor). */
function outputSize(canvas, shortSide) {
  const cw = canvas.w, ch = canvas.h;
  const s = shortSide / Math.min(cw, ch);
  return { W: even(cw * s), H: even(ch * s) };
}

/** Geometria de um clipe visual dentro de um quadro W x H — compartilhada com a prévia. */
function clipGeometry(clip, media, W, H) {
  const t = clip.transform || {};
  const crop = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
  const mw = media.width || W, mh = media.height || H;
  const cw = Math.max(2, mw * (1 - crop.l - crop.r));
  const ch = Math.max(2, mh * (1 - crop.t - crop.b));
  const rad = ((t.rotation || 0) * Math.PI) / 180;
  const bw = Math.abs(cw * Math.cos(rad)) + Math.abs(ch * Math.sin(rad));
  const bh = Math.abs(cw * Math.sin(rad)) + Math.abs(ch * Math.cos(rad));
  const fit = t.fit === 'fill' ? Math.max(W / bw, H / bh) : Math.min(W / bw, H / bh);
  const scale = fit * (t.scale == null ? 1 : t.scale);
  return {
    cw, ch, rad,
    w: cw * scale,
    h: ch * scale,
    cx: (t.x == null ? 0.5 : t.x) * W,
    cy: (t.y == null ? 0.5 : t.y) * H,
  };
}

/** Converte os ajustes da interface (-100..100) para o filtro eq do FFmpeg. */
function eqValues(adjust) {
  const a = adjust || {};
  return {
    brightness: ((a.brightness || 0) / 100) * 0.3,
    contrast: 1 + (a.contrast || 0) / 100,
    saturation: 1 + (a.saturation || 0) / 100,
  };
}

/** Níveis da redução de ruído (os mesmos na prévia e na exportação). */
const NOISE_LEVELS = {
  // medido com ruído rosa: leve tira ~11 dB, moderado ~20 dB, intenso ~32 dB, preservando a voz
  leve: ['highpass=f=60', 'afftdn=nr=10:nf=-25:tn=1'],
  moderado: ['highpass=f=80', 'afftdn=nr=18:nf=-20:tn=1'],
  intenso: ['highpass=f=100', 'afftdn=nr=30:nf=-20:tn=1', 'afftdn=nr=15:nf=-20:tn=1'],
};
/** Nível do clipe; projetos antigos guardavam uma porcentagem em audio.denoise. */
function noiseLevel(audio) {
  const a = audio || {};
  if (a.noise) return NOISE_LEVELS[a.noise] ? a.noise : null;
  const d = a.denoise || 0;
  if (d <= 0) return null;
  return d < 34 ? 'leve' : d < 67 ? 'moderado' : 'intenso';
}
function noiseFilters(level) {
  return NOISE_LEVELS[level] ? NOISE_LEVELS[level].slice() : [];
}

function atempoChain(speed) {
  const parts = [];
  let s = speed;
  while (s > 2) { parts.push('atempo=2'); s /= 2; }
  while (s < 0.5) { parts.push('atempo=0.5'); s /= 0.5; }
  if (Math.abs(s - 1) > 1e-6) parts.push('atempo=' + num(s, 5));
  return parts;
}

function projectDuration(project) {
  let end = 0;
  for (const c of project.clips) end = Math.max(end, c.start + c.length);
  return end;
}

/**
 * @param {object} project
 * @param {object} opts { W, H, fps, format, encoder, output, textFiles: {clipId: pngPath}, range?: {start,end} }
 * @returns {{ args: string[], filter: string, total: number }}
 */
function buildExport(project, opts) {
  const { W, H } = opts;
  const fps = opts.fps || 30;
  const format = opts.format || 'mp4';
  const audioOnly = format === 'mp3' || format === 'wav';
  const mediaById = Object.fromEntries(project.media.map((m) => [m.id, m]));
  const trackOrder = project.tracks.map((t) => t.id);
  const trackById = Object.fromEntries(project.tracks.map((t) => [t.id, t]));
  const total = projectDuration(project);
  if (total <= 0) throw new Error('A timeline está vazia.');

  const inputs = [];
  const filters = [];
  const inputIndex = new Map(); // clip.id -> índice do input

  // Trilhas de baixo para cima = ordem de desenho. A lista de trilhas é guardada de cima para baixo.
  const visualTracks = project.tracks.filter((t) => t.kind === 'video' || t.kind === 'text').slice().reverse();
  const lowestVideoTrack = project.tracks.filter((t) => t.kind === 'video').slice(-1)[0];

  function addInput(clip) {
    if (inputIndex.has(clip.id)) return inputIndex.get(clip.id);
    const idx = inputs.length;
    if (clip.type === 'text') {
      const file = opts.textFiles && opts.textFiles[clip.id];
      if (!file) throw new Error('Imagem do texto não foi gerada: ' + clip.id);
      inputs.push(['-loop', '1', '-framerate', String(fps), '-t', num(clip.length, 3), '-i', file]);
    } else {
      const m = mediaById[clip.mediaId];
      if (!m) throw new Error('Arquivo de mídia não encontrado no projeto.');
      if (m.type === 'image') {
        inputs.push(['-loop', '1', '-framerate', String(fps), '-t', num(clip.length, 3), '-i', m.path]);
      } else {
        const srcLen = clip.length * (clip.speed || 1);
        inputs.push(['-ss', num(clip.inPoint || 0, 3), '-t', num(srcLen + 0.05, 3), '-i', m.path]);
      }
    }
    inputIndex.set(clip.id, idx);
    return idx;
  }

  // ---------- vídeo ----------
  let last = null;
  if (!audioOnly) {
    filters.push(`color=c=${hexColor(project.canvas.bg)}:s=${W}x${H}:r=${fps}:d=${num(total, 3)},format=yuv420p[base]`);
    last = 'base';
    let k = 0;
    for (const track of visualTracks) {
      if (track.hidden) continue;
      const clips = project.clips
        .filter((c) => c.trackId === track.id)
        .sort((a, b) => a.start - b.start);
      for (const clip of clips) {
        const idx = addInput(clip);
        const start = num(clip.start, 4);
        const end = num(clip.start + clip.length, 4);
        const enable = `enable='between(t,${start},${end})'`;

        if (clip.type === 'text') {
          filters.push(`[${idx}:v]scale=${W}:${H},format=rgba,setpts=PTS-STARTPTS+${start}/TB[v${k}]`);
          filters.push(`[${last}][v${k}]overlay=x=0:y=0:eof_action=pass:repeatlast=0:${enable}[o${k}]`);
          last = `o${k}`; k++;
          continue;
        }

        const m = mediaById[clip.mediaId];
        const g = clipGeometry(clip, m, W, H);
        const speed = clip.speed || 1;
        const crop = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
        const tr = clip.transform || {};
        const pre = [];
        pre.push(m.type === 'image' ? 'setpts=PTS-STARTPTS' : `setpts=(PTS-STARTPTS)/${num(speed, 5)}`);
        pre.push(`fps=${fps}`);
        if (crop.l || crop.t || crop.r || crop.b) {
          pre.push(`crop=w=iw*${num(1 - crop.l - crop.r)}:h=ih*${num(1 - crop.t - crop.b)}:x=iw*${num(crop.l)}:y=ih*${num(crop.t)}`);
        }
        if (tr.flipH) pre.push('hflip');
        if (tr.flipV) pre.push('vflip');
        const eq = eqValues(clip.adjust);
        if (eq.brightness || eq.contrast !== 1 || eq.saturation !== 1) {
          pre.push(`eq=brightness=${num(eq.brightness)}:contrast=${num(eq.contrast)}:saturation=${num(eq.saturation)}`);
        }

        const useBgBlur = project.canvas.bgBlur && lowestVideoTrack && track.id === lowestVideoTrack.id;
        const src = `s${k}`;
        if (useBgBlur) {
          filters.push(`[${idx}:v]${pre.join(',')},split=2[${src}][bg${k}]`);
          filters.push(
            `[bg${k}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=luma_radius=${Math.round(H / 30)}:luma_power=2,` +
              `setpts=PTS-STARTPTS+${start}/TB[bgv${k}]`
          );
          filters.push(`[${last}][bgv${k}]overlay=x=0:y=0:eof_action=pass:repeatlast=0:${enable}[ob${k}]`);
          last = `ob${k}`;
        } else {
          filters.push(`[${idx}:v]${pre.join(',')}[${src}]`);
        }

        const post = [];
        const blur = (clip.adjust && clip.adjust.blur) || 0;
        if (blur > 0) post.push(`gblur=sigma=${num((blur * H) / REF_H, 2)}`);
        post.push(`scale=${even(g.w)}:${even(g.h)}`);
        post.push('format=rgba');
        const opacity = clip.opacity == null ? 1 : clip.opacity;
        if (opacity < 1) post.push(`colorchannelmixer=aa=${num(opacity, 3)}`);
        if (Math.abs(g.rad) > 1e-4) post.push(`rotate=a=${num(g.rad, 5)}:ow=rotw(${num(g.rad, 5)}):oh=roth(${num(g.rad, 5)}):c=none`);
        post.push(`setpts=PTS-STARTPTS+${start}/TB`);
        filters.push(`[${src}]${post.join(',')}[v${k}]`);
        filters.push(
          `[${last}][v${k}]overlay=x=${num(g.cx, 2)}-overlay_w/2:y=${num(g.cy, 2)}-overlay_h/2:eof_action=pass:repeatlast=0:${enable}[o${k}]`
        );
        last = `o${k}`; k++;
      }
    }
    filters.push(`[${last}]format=yuv420p[vout]`);
  }

  // ---------- áudio ----------
  const audioLabels = [];
  let a = 0;
  for (const clip of project.clips) {
    const track = trackById[clip.trackId];
    if (!track || track.muted) continue;
    if (clip.type !== 'video' && clip.type !== 'audio') continue;
    const m = mediaById[clip.mediaId];
    if (!m || !m.hasAudio) continue;
    const au = clip.audio || {};
    if (au.muted || au.volume === 0) continue;
    const idx = addInput(clip);
    const chain = ['asetpts=PTS-STARTPTS', 'aformat=sample_rates=48000:channel_layouts=stereo'];
    // a limpeza vem antes da mudança de velocidade, igual ao arquivo da prévia
    const level = noiseLevel(au);
    if (level) chain.push(...noiseFilters(level));
    chain.push(...atempoChain(clip.speed || 1));
    chain.push(`atrim=0:${num(clip.length, 4)}`);
    if (au.volume != null && au.volume !== 1) chain.push(`volume=${num(au.volume, 3)}`);
    if (au.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${num(Math.min(au.fadeIn, clip.length), 3)}`);
    if (au.fadeOut > 0) {
      const d = Math.min(au.fadeOut, clip.length);
      chain.push(`afade=t=out:st=${num(clip.length - d, 3)}:d=${num(d, 3)}`);
    }
    const delay = Math.round(clip.start * 1000);
    if (delay > 0) chain.push(`adelay=delays=${delay}:all=1`);
    filters.push(`[${idx}:a]${chain.join(',')}[a${a}]`);
    audioLabels.push(`a${a}`);
    a++;
  }
  if (audioLabels.length === 0) {
    filters.push(`anullsrc=r=48000:cl=stereo,atrim=0:${num(total, 3)}[aout]`);
  } else if (audioLabels.length === 1) {
    filters.push(`[${audioLabels[0]}]apad,atrim=0:${num(total, 3)}[aout]`);
  } else {
    filters.push(
      `${audioLabels.map((l) => `[${l}]`).join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0:dropout_transition=0,apad,atrim=0:${num(total, 3)}[aout]`
    );
  }

  const filter = filters.join(';\n');

  const args = ['-hide_banner', '-y', '-nostdin'];
  for (const inp of inputs) args.push(...inp);
  args.push('-filter_complex_script', opts.filterFile || 'FILTER_FILE');
  if (!audioOnly) args.push('-map', '[vout]');
  args.push('-map', '[aout]', '-t', num(total, 3));

  if (format === 'mp3') {
    args.push('-c:a', 'libmp3lame', '-q:a', '2');
  } else if (format === 'wav') {
    args.push('-c:a', 'pcm_s16le');
  } else if (format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-crf', '32', '-b:v', '0');
    args.push('-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'libopus', '-b:a', '160k');
  } else {
    args.push(...videoEncoderArgs(opts.encoder || 'libx264', opts.quality || 'alta'));
    args.push('-pix_fmt', 'yuv420p', '-r', String(fps), '-c:a', 'aac', '-b:a', '192k');
    if (format === 'mp4') args.push('-movflags', '+faststart');
  }
  args.push('-progress', 'pipe:1', '-nostats', opts.output || 'OUTPUT');
  return { args, filter, total };
}

function videoEncoderArgs(encoder, quality) {
  const q = { alta: 0, media: 1, leve: 2 }[quality] ?? 0;
  switch (encoder) {
    case 'h264_nvenc':
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String([21, 25, 29][q]), '-b:v', '0'];
    case 'h264_qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'faster', '-global_quality', String([22, 26, 30][q])];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String([20, 24, 28][q]), '-qp_p', String([22, 26, 30][q])];
    default:
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String([20, 24, 28][q])];
  }
}

const api = { buildExport, clipGeometry, outputSize, eqValues, projectDuration, noiseLevel, noiseFilters, NOISE_LEVELS, REF_H };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCEngine = api; // a interface usa as mesmas contas na prévia
})();
