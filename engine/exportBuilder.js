(function () {
'use strict';
/**
 * maincut — monta os argumentos do FFmpeg a partir do projeto.
 * Função pura (sem acesso a disco), para poder ser testada isoladamente.
 *
 * Convenções do projeto (iguais às da prévia em src/js/render.js):
 *  - clip.start / clip.length em segundos na timeline
 *  - clip.inPoint em segundos no arquivo de origem; trecho usado = length * speed
 *  - clip.reverse: o vídeo vai do fim ao começo do trecho (cópia invertida em opts.reversed, ver reverse.js)
 *  - clip.smooth: com a velocidade mudada, o vídeo vem de uma cópia já na velocidade certa (opts.smoothed, ver smooth.js)
 *  - transform.x / transform.y = centro do clipe, 0..1 do quadro
 *  - adjust.blur em px na referência de 1080 px de altura
 */

const REF_H = 1080;
const GRAPHIC = new Set(['text', 'shape', 'group']); // desenhados pela interface (PNG ou sequência de PNG)
// módulo de efeitos: require no Node, window.MCEffects na interface
const FX = () => (typeof module !== 'undefined' && module.exports ? require('./effects') : window.MCEffects);
const TR = () => (typeof module !== 'undefined' && module.exports ? require('./transitions') : window.MCTrans);
const AREAS = () => (typeof module !== 'undefined' && module.exports ? require('./areas') : window.MCAreas);
const TIME = () => (typeof module !== 'undefined' && module.exports ? require('./clip-time') : window.MCTime);
const KF = () => (typeof module !== 'undefined' && module.exports ? require('./keyframes') : window.MCKeys);
const LUT = () => (typeof module !== 'undefined' && module.exports ? require('./lut') : window.MCLut);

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
 * @param {object} opts { W, H, fps, format, encoder, output, textFiles: {clipId: pngPath},
 *   reversed: {clipId: {path, to}} (cópias invertidas dos vídeos em reverso),
 *   smoothed: {clipId: {path}} (cópias com o movimento suavizado, já na velocidade do clipe),
 *   part?: 'video' (só a imagem, exatamente `frames` quadros) ou 'audio' (só o som, sem compressão), para a
 *   exportação em partes de engine/chunks.js; grain? granulação em alguma das partes;
 *   lead?, duration? } — trecho recortado por engine/range.js: descarta `lead` segundos e exporta `duration`
 * @returns {{ args: string[], filter: string, total: number }}
 */
function buildExport(project, opts) {
  const { W, H } = opts;
  const fps = opts.fps || 30;
  const format = opts.format || 'mp4';
  const audioOnly = opts.part === 'audio' || (!opts.part && (format === 'mp3' || format === 'wav'));
  const videoOnly = opts.part === 'video';
  const mediaById = Object.fromEntries(project.media.map((m) => [m.id, m]));
  const trackOrder = project.tracks.map((t) => t.id);
  const trackById = Object.fromEntries(project.tracks.map((t) => [t.id, t]));
  const lead = opts.lead || 0;
  const length = opts.duration || projectDuration(project); // duração do arquivo
  const total = lead + length; // duração montada nos filtros
  if (total <= 0) throw new Error('A timeline está vazia.');

  const inputs = [];
  const filters = [];
  const tplan = TR().plan(project); // transições: quanto cada clipe se estende e as janelas
  const inputIndex = new Map(); // clip.id -> índice do input

  // Trilhas de baixo para cima = ordem de desenho. A lista de trilhas é guardada de cima para baixo.
  const visualTracks = project.tracks.filter((t) => t.kind === 'video' || t.kind === 'text').slice().reverse();
  const lowestVideoTrack = project.tracks.filter((t) => t.kind === 'video').slice(-1)[0];

  function addInput(clip) {
    if (inputIndex.has(clip.id)) return inputIndex.get(clip.id);
    const idx = inputs.length;
    if (GRAPHIC.has(clip.type)) {
      const file = opts.textFiles && opts.textFiles[clip.id];
      if (!file) throw new Error('Imagem do gráfico não foi gerada: ' + clip.id);
      if (typeof file === 'string') inputs.push(['-loop', '1', '-framerate', String(fps), '-t', num(clip.length, 3), '-i', file]);
      else inputs.push(['-framerate', String(fps), '-start_number', String(file.start || 0), '-i', file.pattern]); // animação quadro a quadro
    } else {
      const m = mediaById[clip.mediaId];
      if (!m) throw new Error('Arquivo de mídia não encontrado no projeto.');
      if (m.type === 'image') {
        const e = tplan[clip.id] || {};
        inputs.push(['-loop', '1', '-framerate', String(fps), '-t', num(clip.length + (e.pre || 0) + (e.post || 0), 3), '-i', m.path]);
      } else if (TIME().smoothing(clip)) {
        const s = opts.smoothed && opts.smoothed[clip.id];
        if (!s) throw new Error('A cópia com o movimento suavizado não foi gerada: ' + clip.id);
        inputs.push([...(m.alpha ? ['-c:v', 'libvpx-vp9'] : []), ...(s.from ? ['-ss', num(s.from, 3)] : []), '-i', s.path]);
      } else if (clip.type === 'video' && TIME().reversed(clip)) {
        const r = opts.reversed && opts.reversed[clip.id];
        if (!r) throw new Error('A cópia invertida do vídeo não foi gerada: ' + clip.id);
        inputs.push([...(m.alpha ? ['-c:v', 'libvpx-vp9'] : []), '-ss', num(Math.max(0, r.to - TIME().outPoint(clip)), 3), '-i', r.path]);
      } else {
        const srcLen = clip.length * (clip.speed || 1);
        // GIF animado vira WebM com transparência: precisa do decodificador libvpx para manter o alfa
        inputs.push([...(m.alpha ? ['-c:v', 'libvpx-vp9'] : []), '-ss', num(clip.inPoint || 0, 3), '-t', num(srcLen + 0.05, 3), '-i', m.path]);
      }
    }
    inputIndex.set(clip.id, idx);
    return idx;
  }

  // ---------- vídeo ----------
  let last = null;
  if (!audioOnly) {
    filters.push(`color=c=${hexColor(project.canvas.bg)}:s=${W}x${H}:r=${fps}:d=${num(total + (videoOnly ? 0.1 : 0), 3)},format=yuv420p[base]`);
    last = 'base';
    let k = 0;
    for (const track of visualTracks) {
      if (track.hidden) continue;
      if (track.subtitles && opts.subtitleLists && opts.subtitleLists[track.id]) {
        // legendas: todas as imagens da trilha numa lista do concat (um único vídeo transparente)
        const idx = inputs.length;
        inputs.push(['-f', 'concat', '-safe', '0', '-i', opts.subtitleLists[track.id]]);
        filters.push(`[${idx}:v]fps=${fps},scale=${W}:${H},format=rgba[v${k}]`);
        filters.push(`[${last}][v${k}]overlay=x=0:y=0:eof_action=pass:repeatlast=0[o${k}]`);
        last = `o${k}`; k++;
        continue;
      }
      const clips = project.clips
        .filter((c) => c.trackId === track.id)
        .sort((a, b) => a.start - b.start);
      for (const clip of clips) {
        const idx = addInput(clip);
        const mo = GRAPHIC.has(clip.type) ? null : TR().motion(clip, tplan);
        const preX = mo ? mo.pre : 0, postX = mo ? mo.post : 0;
        const start = num(clip.start - preX, 4);
        const end = num(clip.start + clip.length + postX, 4);
        const enable = `enable='between(t,${start},${end})'`;

        if (GRAPHIC.has(clip.type)) {
          filters.push(`[${idx}:v]scale=${W}:${H},format=rgba,setpts=PTS-STARTPTS+${start}/TB[v${k}]`);
          filters.push(`[${last}][v${k}]overlay=x=0:y=0:eof_action=pass:repeatlast=0:${enable}[o${k}]`);
          last = `o${k}`; k++;
          continue;
        }

        const m = mediaById[clip.mediaId];
        // com keyframes, a geometria usa a maior escala do clipe (o movimento só reduz depois)
        const kb = KF().base(clip);
        const g = clipGeometry(kb, m, W, H);
        const speed = clip.speed || 1;
        const crop = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
        const tr = clip.transform || {};
        const pre = [];
        pre.push(m.type === 'image' ? 'setpts=PTS-STARTPTS' : `setpts=(PTS-STARTPTS)/${num(TIME().smoothing(clip) ? 1 : speed, 5)}`);
        pre.push(`fps=${fps}`);
        // transição: o clipe aparece um pouco antes / fica um pouco depois, com o quadro congelado
        if ((mo.pre || mo.post) && m.type !== 'image') {
          pre.push(`trim=duration=${num(clip.length, 4)}`);
          const tp = [];
          if (mo.pre) tp.push(`start_mode=clone:start_duration=${num(mo.pre, 4)}`);
          if (mo.post) tp.push(`stop_mode=clone:stop_duration=${num(mo.post, 4)}`);
          pre.push('tpad=' + tp.join(':'));
        }
        if (crop.l || crop.t || crop.r || crop.b) {
          pre.push(`crop=w=iw*${num(1 - crop.l - crop.r)}:h=ih*${num(1 - crop.t - crop.b)}:x=iw*${num(crop.l)}:y=ih*${num(crop.t)}`);
        }
        if (tr.flipH) pre.push('hflip');
        if (tr.flipV) pre.push('vflip');
        // ----- cadeia com áreas (desfoque / logotipo) e efeitos; pode ocupar várias linhas do grafo -----
        let cur = `[${idx}:v]`;
        let chain = pre;
        let part = 0;
        const flush = () => {
          const label = `c${k}_${part++}`;
          filters.push(`${cur}${chain.length ? chain.join(',') : 'null'}[${label}]`);
          cur = `[${label}]`;
          chain = [];
          return label;
        };
        const cwPx = Math.max(2, Math.floor((m.width || W) * (1 - crop.l - crop.r)));
        const chPx = Math.max(2, Math.floor((m.height || H) * (1 - crop.t - crop.b)));
        (clip.areas || []).forEach((ar, ai) => {
          const ax = Math.max(0, Math.min(1, ar.x)), ay = Math.max(0, Math.min(1, ar.y));
          const aw = Math.max(0.01, Math.min(1 - ax, ar.w)), ah = Math.max(0.01, Math.min(1 - ay, ar.h));
          if (ar.type === 'logo') {
            const x = Math.max(1, Math.floor(ax * cwPx)), y = Math.max(1, Math.floor(ay * chPx));
            const w = Math.max(4, Math.min(cwPx - x - 2, Math.round(aw * cwPx))), h = Math.max(4, Math.min(chPx - y - 2, Math.round(ah * chPx)));
            if (w >= 4 && h >= 4) chain.push(`delogo=x=${x}:y=${y}:w=${w}:h=${h}`);
          } else {
            const base = flush();
            const sigma = Math.max(1, ((ar.strength == null ? 50 : ar.strength) / 100) * 40 * (chPx / REF_H) * 1.5);
            filters.push(`[${base}]split=2[${base}m][${base}r]`);
            if (ar.track && ar.track.kf && ar.track.kf.length > 1 && m.type !== 'image') {
              // a área segue o objeto: posição em função do tempo do quadro (t), mesma conta da prévia
              const shift = (mo.pre || mo.post) ? (mo.pre || 0) : 0;
              const out = TIME().reversed(clip) ? TIME().outPoint(clip) : null;
              const ex = AREAS().pathExpr({ ...ar, w: aw, h: ah }, 1, clip.inPoint || 0, speed, shift, out);
              const ey = AREAS().pathExpr({ ...ar, w: aw, h: ah }, 2, clip.inPoint || 0, speed, shift, out);
              filters.push(`[${base}r]crop=w=iw*${num(aw)}:h=ih*${num(ah)}:x='iw*${ex}':y='ih*${ey}',gblur=sigma=${num(sigma, 2)}[${base}b]`);
              filters.push(`[${base}m][${base}b]overlay=x='main_w*${ex}':y='main_h*${ey}'[${base}a${ai}]`);
            } else {
              filters.push(`[${base}r]crop=w=iw*${num(aw)}:h=ih*${num(ah)}:x=iw*${num(ax)}:y=ih*${num(ay)},gblur=sigma=${num(sigma, 2)}[${base}b]`);
              filters.push(`[${base}m][${base}b]overlay=x=main_w*${num(ax)}:y=main_h*${num(ay)}[${base}a${ai}]`);
            }
            cur = `[${base}a${ai}]`;
          }
        });
        const lk = FX().lutKey(clip.adjust);
        const fx = FX().videoFilters(clip.adjust, { lutFile: lk && opts.lutFiles ? opts.lutFiles[lk] : null, filterPath: LUT().filterPath });
        chain.push(...fx.before);
        if (fx.vignette) {
          if (fx.keyed) {
            // a vinheta apaga a transparência do chroma key: separa o alfa e devolve depois
            const base = flush();
            filters.push(`[${base}]format=rgba,split=2[${base}c][${base}k]`);
            filters.push(`[${base}k]alphaextract[${base}al]`);
            filters.push(`[${base}c]${fx.vignette},format=rgba[${base}v]`);
            filters.push(`[${base}v][${base}al]alphamerge[${base}vm]`);
            cur = `[${base}vm]`;
          } else chain.push(fx.vignette);
        }

        const useBgBlur = project.canvas.bgBlur && lowestVideoTrack && track.id === lowestVideoTrack.id;
        const src = `s${k}`;
        if (useBgBlur) {
          filters.push(`${cur}${chain.length ? chain.join(',') + ',' : ''}split=2[${src}][bg${k}]`);
          const bgGeq = motionGeq(clip, tplan, mo, true);
          filters.push(
            `[bg${k}]scale=${W}:${H}:force_original_aspect_ratio=increase,crop=${W}:${H},boxblur=luma_radius=${Math.round(H / 30)}:luma_power=2,` +
              `setpts=PTS-STARTPTS+${start}/TB${bgGeq ? ',format=rgba,' + bgGeq : ''}[bgv${k}]`
          );
          filters.push(`[${last}][bgv${k}]overlay=x=${offExpr(0, mo.tdx, W)}:y=${offExpr(0, mo.tdy, H)}:eof_action=pass:repeatlast=0:${enable}[ob${k}]`);
          last = `ob${k}`;
        } else {
          filters.push(`${cur}${chain.length ? chain.join(',') : 'null'}[${src}]`);
        }

        const post = [];
        const blur = (clip.adjust && clip.adjust.blur) || 0;
        if (blur > 0) post.push(`gblur=sigma=${num((blur * H) / REF_H, 2)}`);
        post.push(`scale=${even(g.w)}:${even(g.h)}`);
        if (fx.grain) post.push(...fx.grain);
        post.push('format=rgba');
        const opacity = kb.opacity == null ? 1 : kb.opacity;
        if (opacity < 1) post.push(`colorchannelmixer=aa=${num(opacity, 3)}`);
        if (Math.abs(g.rad) > 1e-4) post.push(`rotate=a=${num(g.rad, 5)}:ow=rotw(${num(g.rad, 5)}):oh=roth(${num(g.rad, 5)}):c=none`);
        post.push(`setpts=PTS-STARTPTS+${start}/TB`);
        let vlabel = `v${k}`;
        if (mo.blur) {
          // zoom com desfoque: mistura uma cópia desfocada, com o peso variando no tempo
          filters.push(`[${src}]${post.join(',')}[pb${k}]`);
          filters.push(`[pb${k}]split=2[pbs${k}][pbb${k}]`);
          const bT = TR().motion(clip, tplan, 'T').blur;
          filters.push(`[pbb${k}]gblur=sigma=${num(H / 40, 2)},geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='alpha(X,Y)*(${bT})':${geqEnable(mo)}[pbw${k}]`);
          filters.push(`[pbs${k}][pbw${k}]overlay=x=0:y=0:format=rgb:eof_action=pass[pbm${k}]`);
          const rest = motionTail(clip, tplan, mo);
          filters.push(`[pbm${k}]${rest.length ? rest.join(',') : 'null'}[v${k}]`);
        } else {
          post.push(...motionTail(clip, tplan, mo));
          filters.push(`[${src}]${post.join(',')}[${vlabel}]`);
        }
        filters.push(
          `[${last}][v${k}]overlay=x=${offExpr(g.cx, mo.dx, W)}-overlay_w/2:y=${offExpr(g.cy, mo.dy, H)}-overlay_h/2:eof_action=pass:repeatlast=0:${enable}[o${k}]`
        );
        last = `o${k}`; k++;
      }
    }
    filters.push(`[${last}]${lead ? `trim=start=${num(Math.max(0, lead - 0.001))},setpts=PTS-STARTPTS,` : ''}format=yuv420p[vout]`);
  }

  // ---------- áudio ----------
  const audioLabels = [];
  let a = 0;
  for (const clip of videoOnly ? [] : project.clips) {
    const track = trackById[clip.trackId];
    if (!track || track.muted) continue;
    if (clip.type !== 'video' && clip.type !== 'audio') continue;
    const m = mediaById[clip.mediaId];
    if (!m || !m.hasAudio) continue;
    const au = clip.audio || {};
    if (au.muted || (au.volume === 0 && !KF().list(clip, 'volume'))) continue;
    // voz removida ou isolada: o som vem do áudio separado pela IA (mesma duração do original)
    const stem = (au.voice === 'remove' || au.voice === 'isolate') && opts.stems && opts.stems[clip.mediaId];
    let idx;
    // numa transição a imagem é cortada no ponto exato, e o FFmpeg 6.1 fechava o arquivo ali: o som perdia os últimos 30 ms
    const e = !audioOnly && clip.type === 'video' && tplan[clip.id];
    if (stem || (e && (e.in || e.out)) || TIME().smoothing(clip) || (clip.type === 'video' && TIME().reversed(clip))) { // as cópias preparadas não têm som
      idx = inputs.length;
      const srcLen = clip.length * (clip.speed || 1);
      inputs.push(['-ss', num(clip.inPoint || 0, 3), '-t', num(srcLen + 0.05, 3), '-i', !stem ? m.path : au.voice === 'remove' ? stem.music : stem.voice]);
    } else idx = addInput(clip);
    const chain = ['asetpts=PTS-STARTPTS', 'aformat=sample_rates=48000:channel_layouts=stereo'];
    // o trecho exato do arquivo, depois os efeitos que mudam o som (os mesmos do arquivo da prévia),
    // e só então a velocidade
    chain.push(`atrim=0:${num(clip.length * (clip.speed || 1), 4)}`);
    const level = noiseLevel(au);
    chain.push(...FX().audioFilters(au, level ? noiseFilters(level) : []));
    const kv = KF().list(clip, 'volume');
    // volume com keyframes: antes da mudança de velocidade, t é o tempo no trecho do arquivo
    // (começa em 0); dividido pela velocidade vira o tempo do clipe na timeline
    const sp = clip.speed || 1;
    if (kv) chain.push(`volume='${KF().expr(kv, Math.abs(sp - 1) > 1e-6 ? `(t/${num(sp, 5)})` : 't', 0)}':eval=frame`);
    chain.push(...atempoChain(sp));
    chain.push(`atrim=0:${num(clip.length, 4)}`);
    if (kv) { /* já aplicado */ }
    else if (au.volume != null && au.volume !== 1) chain.push(`volume=${num(au.volume, 3)}`);
    if (au.fadeIn > 0) chain.push(`afade=t=in:st=0:d=${num(Math.min(au.fadeIn, clip.length), 3)}`);
    if (au.fadeOut > 0) {
      const d = Math.min(au.fadeOut, clip.length);
      chain.push(`afade=t=out:st=${num(clip.length - d, 3)}:d=${num(d, 3)}`);
    }
    const delay = Math.round(clip.start * 1000);
    // tempos contados pelas amostras: depois do atempo, o atrim final descartava o silêncio
    // do adelay e o clipe com velocidade mudada tocava adiantado
    if (delay > 0) chain.push(`adelay=delays=${delay}:all=1`, 'asetpts=N/SR/TB');
    filters.push(`[${idx}:a]${chain.join(',')}[a${a}]`);
    audioLabels.push(`a${a}`);
    a++;
  }
  const acut = lead ? `atrim=${num(lead)}:${num(total)},asetpts=PTS-STARTPTS` : `atrim=0:${num(total, 3)}`;
  // silêncio só até o fim: com o apad sem limite, o FFmpeg 7 às vezes não percebe que acabou e roda para sempre
  const pad = `apad=whole_dur=${num(total, 3)}`;
  if (videoOnly) {
    // o som é misturado à parte
  } else if (audioLabels.length === 0) {
    filters.push(`anullsrc=r=48000:cl=stereo,${acut}[aout]`);
  } else if (audioLabels.length === 1) {
    filters.push(`[${audioLabels[0]}]${pad},${acut}[aout]`);
  } else {
    filters.push(
      `${audioLabels.map((l) => `[${l}]`).join('')}amix=inputs=${audioLabels.length}:duration=longest:normalize=0:dropout_transition=0,${pad},${acut}[aout]`
    );
  }

  const filter = filters.join(';\n');

  const args = ['-hide_banner', '-y', '-nostdin'];
  for (const inp of inputs) args.push(...inp);
  args.push('-filter_complex_script', opts.filterFile || 'FILTER_FILE');
  if (!audioOnly) args.push('-map', '[vout]');
  if (videoOnly) args.push('-frames:v', String(opts.frames));
  else args.push('-map', '[aout]', '-t', num(length, 3));

  if (opts.part === 'audio') {
    args.push('-c:a', 'pcm_f32le', '-rf64', 'auto', '-f', 'wav'); // em ponto flutuante a soma passa de 100% sem estourar
  } else if (audioOnly) {
    args.push(...outputArgs(format));
  } else if (format === 'webm') {
    args.push('-c:v', 'libvpx-vp9', '-deadline', 'realtime', '-cpu-used', '8', '-row-mt', '1', '-crf', '32', '-b:v', '0');
    args.push('-pix_fmt', 'yuv420p', '-r', String(fps));
    if (!videoOnly) args.push(...outputArgs(format));
  } else if (videoOnly && opts.encoder === 'h264_nvenc_old') {
    // placa NVIDIA antiga: este FFmpeg só desenha os quadros e entrega sem compressão ao que sabe usá-la
    args.push('-pix_fmt', 'yuv420p', '-r', String(fps), '-c:v', 'rawvideo', '-f', 'nut', 'pipe:1');
    const encode = ['-hide_banner', '-y', '-nostdin', '-f', 'nut', '-i', 'pipe:0', ...videoEncoderArgs(opts.encoder, opts.quality || 'alta'),
      '-pix_fmt', 'yuv420p', '-r', String(fps), '-video_track_timescale', '90000', '-f', 'mp4', '-progress', 'pipe:1', '-nostats', opts.output || 'OUTPUT'];
    return { args, encode, filter, total: length };
  } else {
    args.push(...videoEncoderArgs(opts.encoder || 'libx264', opts.quality || 'alta'));
    // com granulação, o x264 é ajustado para não alisar o grão
    if ((opts.encoder || 'libx264') === 'libx264' && (opts.grain || project.clips.some((c) => c.adjust && c.adjust.grain > 0))) args.push('-tune', 'grain');
    args.push('-pix_fmt', 'yuv420p', '-r', String(fps));
    if (videoOnly) args.push('-video_track_timescale', '90000', '-f', 'mp4');
    else args.push(...outputArgs(format));
  }
  args.push('-progress', 'pipe:1', '-nostats', opts.output || 'OUTPUT');
  return { args, filter, total: length };
}

/** Compressão do som e ajustes do arquivo final, por formato. */
function outputArgs(format) {
  switch (format) {
    case 'mp3': return ['-c:a', 'libmp3lame', '-q:a', '2'];
    case 'wav': return ['-c:a', 'pcm_s16le'];
    case 'webm': return ['-c:a', 'libopus', '-b:a', '160k'];
    case 'mov': return ['-c:a', 'aac', '-b:a', '192k'];
    default: return ['-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart'];
  }
}

/** Deslocamento da transição/animação na overlay: centro + fração da tela (expressão em t). */
function offExpr(center, dExpr, size) {
  if (!dExpr) return num(center, 2);
  return `'${num(center, 2)}+${size}*(${dExpr})'`;
}
/** enable do geq: só nas janelas de transição/animação (fora delas o quadro passa direto). */
function geqEnable(mo) {
  const w = mo.windows.map(([a, b]) => `between(t,${num(a, 4)},${num(b, 4)})`).join('+');
  return `enable='${w || 0}'`;
}
/** geq que aplica opacidade, cortina e cor (preto/branco) da transição; null se não precisa. */
function motionGeq(clip, tplan, mo, isBg) {
  if (!mo.alpha && !mo.wipe && !mo.color) return null;
  const m = TR().motion(clip, tplan, 'T');
  let r = 'r(X,Y)', g = 'g(X,Y)', b = 'b(X,Y)';
  if (m.color) {
    const hex = m.color.hex.replace('#', '');
    const c = [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16));
    const A = `(${m.color.expr})`;
    r = `r(X,Y)*(1-${A})+${c[0]}*${A}`; g = `g(X,Y)*(1-${A})+${c[1]}*${A}`; b = `b(X,Y)*(1-${A})+${c[2]}*${A}`;
  }
  let a = 'alpha(X,Y)';
  if (m.alpha) a += `*(${m.alpha})`;
  if (m.wipe) a += `*lt(X,W*(${m.wipe}))`;
  return `geq=r='${r}':g='${g}':b='${b}':a='${a}':${geqEnable(mo)}`;
}
/** Filtros depois do setpts: zoom (escala que muda com o tempo) e o geq de opacidade/cortina/cor. */
function motionTail(clip, tplan, mo) {
  const out = [];
  // o geq vem antes do zoom: ele precisa de quadros do mesmo tamanho
  const gq = motionGeq(clip, tplan, mo, false);
  if (gq) out.push(gq);
  if (mo.scale) out.push(`scale=w='max(2,trunc(iw*(${mo.scale})/2)*2)':h='max(2,trunc(ih*(${mo.scale})/2)*2)':eval=frame`);
  return out;
}

function videoEncoderArgs(encoder, quality) {
  const q = { alta: 0, media: 1, leve: 2 }[quality] ?? 0;
  switch (encoder) {
    case 'h264_nvenc':
    case 'h264_nvenc_old': // o mesmo gravador, no programa para drivers antigos (engine/ffmpeg.js)
      return ['-c:v', 'h264_nvenc', '-preset', 'p4', '-rc', 'vbr', '-cq', String([21, 25, 29][q]), '-b:v', '0'];
    case 'h264_qsv':
      return ['-c:v', 'h264_qsv', '-preset', 'faster', '-global_quality', String([22, 26, 30][q])];
    case 'h264_amf':
      return ['-c:v', 'h264_amf', '-quality', 'balanced', '-rc', 'cqp', '-qp_i', String([20, 24, 28][q]), '-qp_p', String([22, 26, 30][q])];
    default:
      return ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', String([20, 24, 28][q])];
  }
}

/**
 * Estimativa do tamanho do arquivo exportado, em bytes. O x264/NVENC trabalham por qualidade
 * constante (CRF/CQ), então o tamanho real depende do conteúdo: aqui vai uma média para vídeo
 * comum (entrevista, reportagem). `factor` corrige pela experiência das exportações anteriores.
 */
function estimateSize({ W, H, fps = 30, format = 'mp4', quality = 'alta', encoder = 'libx264', duration = 0, factor = 1 }) {
  const secs = Math.max(0, Number(duration) || 0);
  const audioKbps = { mp3: 190, wav: 1536, webm: 160 }[format] || 192;
  let videoKbps = 0;
  if (format !== 'mp3' && format !== 'wav') {
    // kbps em 1080p a 30 fps; a taxa cresce menos que o número de pixels
    const base = format === 'webm' ? 3000 : ({ alta: 5000, media: 3200, leve: 2000 }[quality] || 5000);
    const px = Math.max(1, (W || 1920) * (H || 1080)) / (1920 * 1080);
    const enc = format === 'webm' ? 1 : ({ h264_nvenc: 1.3, h264_nvenc_old: 1.3, h264_qsv: 1.2, h264_amf: 1.3 }[encoder] || 1);
    videoKbps = base * Math.pow(px, 0.75) * Math.pow((fps || 30) / 30, 0.5) * enc * (factor > 0 ? factor : 1);
  }
  return Math.round(((videoKbps + audioKbps) * 1000 / 8) * secs * 1.01); // +1% do contêiner
}

/** "≈ 450 MB", "≈ 1,2 GB" (padrão brasileiro, base 1024 como o Windows mostra). */
function formatSize(bytes, approx = true) {
  const pre = approx ? '≈ ' : '';
  const mb = bytes / 1048576;
  if (mb < 1) return approx ? 'menos de 1 MB' : Math.max(1, Math.round(bytes / 1024)) + ' KB';
  if (mb < 1024) return pre + (mb < 10 ? mb.toFixed(1).replace('.', ',') : String(Math.round(mb))) + ' MB';
  const gb = mb / 1024;
  return pre + (gb < 10 ? gb.toFixed(1) : String(Math.round(gb))).replace('.', ',') + ' GB';
}

const api = { buildExport, outputArgs, videoEncoderArgs, estimateSize, formatSize, clipGeometry, outputSize, eqValues, projectDuration, noiseLevel, noiseFilters, NOISE_LEVELS, REF_H };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCEngine = api; // a interface usa as mesmas contas na prévia
})();
