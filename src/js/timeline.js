'use strict';
/* maincut — timeline com várias trilhas: arrastar, aparar, dividir, ímã, zoom */
(function () {
  const TRACK_H = { video: 80, audio: 52, text: 40 };
  const COMPACT_H = 26; // trilha encolhida: só a tarja com o nome, sem miniaturas nem onda
  const trackH = (t) => (t.compact ? COMPACT_H : TRACK_H[t.kind]);
  const WAVE_H = 20; // faixa do áudio colada embaixo do vídeo
  const scroll = document.getElementById('tlScroll');
  const content = document.getElementById('tlContent');
  const ruler = document.getElementById('ruler');
  const lanes = document.getElementById('lanes');
  const headers = document.getElementById('trackHeaders');
  const playhead = document.getElementById('playhead');
  const zoomInput = document.getElementById('zoom');
  const snapBtn = document.getElementById('snapToggle');
  const S = MC.state;
  const px = (t) => t * S.zoom;
  const tx = (p) => p / S.zoom;

  // ---------- desenho ----------
  let contentW = 0;
  let rulerHTML = '';
  function fitWidth() {
    const width = Math.max(scroll.clientWidth, px(MC.duration() + 30));
    if (width !== contentW) { contentW = width; content.style.width = width + 'px'; }
  }
  /** Régua: só os riscos perto da área visível (num projeto longo com zoom seriam dezenas de milhares). */
  function renderRuler() {
    const z = S.zoom;
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 14400];
    const major = steps.find((s) => s * z >= 90) || 14400;
    const parts = major >= 1 && major % 5 === 0 ? 5 : 4;
    const minor = major / parts;
    const i0 = Math.floor(tx(viewStart()) / minor), i1 = Math.floor(tx(Math.min(contentW, viewEnd())) / minor);
    let html = '';
    for (let i = i0; i <= i1; i++) {
      const isMajor = i % parts === 0;
      const t = i * minor;
      html += `<div class="tick" style="left:${px(t)}px;height:${isMajor ? 10 : 5}px"></div>`;
      if (isMajor) html += `<div class="label" style="left:${px(t)}px">${MC.fmtTime(t, major < 1)}</div>`;
    }
    html += rangeBand();
    if (html !== rulerHTML) { rulerHTML = html; ruler.innerHTML = html; }
  }

  // ---------- trecho a exportar (I / O) ----------
  const shade = document.getElementById('rangeShade');
  /** Faixa na régua entre as marcas; o que fica fora do trecho escurece na timeline. */
  function rangeBand() {
    const r = S.project.range;
    shade.innerHTML = '';
    document.querySelector('[data-action="clearMarks"]').hidden = !r;
    if (!r) return '';
    const a = r.in == null ? 0 : r.in;
    const b = r.out == null ? Math.max(a, MC.duration()) : r.out;
    shade.innerHTML = `<div style="left:0;width:${px(a)}px"></div><div style="left:${px(b)}px;right:0"></div>`;
    return `<div class="range-band${r.in == null ? '' : ' in'}${r.out == null ? '' : ' out'}" style="left:${px(a)}px;width:${px(b - a)}px"></div>`;
  }
  /** Marca o início ('in') ou o fim ('out') no cursor. Uma marca que ficaria do lado errado da outra sai. */
  function setMark(side) {
    const t = S.time;
    MC.edit((p) => {
      const r = { ...p.range, [side]: t };
      if (r.in != null && r.out != null && r.out - r.in < 0.01) delete r[side === 'in' ? 'out' : 'in'];
      p.range = r;
    });
  }
  MC.markIn = () => setMark('in');
  MC.markOut = () => setMark('out');
  MC.clearMarks = () => { if (S.project.range) MC.edit((p) => { delete p.range; }); };

  /**
   * HTML de um clipe, sem a posição e sem a seleção: as duas são aplicadas direto no elemento (syncClip),
   * para arrastar e selecionar não refazerem o clipe.
   */
  function clipHTML(clip, compact) {
    const media = clip.mediaId ? MC.mediaById(clip.mediaId) : null;
    const vis = media ? S.visuals[media.id] || {} : {};
    const muted = clip.audio && clip.audio.muted ? ' muted-audio' : '';
    let style = `width:${Math.max(4, px(clip.length))}px;`;
    let inner = '';
    let label = '';
    const fullW = media && media.duration ? px(media.duration / (clip.speed || 1)) : 0;
    const offX = media ? -px((clip.inPoint || 0) / (clip.speed || 1)) : 0;
    const waveBelow = clip.type === 'video' && media && media.hasAudio;
    // a onda cresce ou encolhe com o volume (a imagem usa escala de raiz quadrada) e some nos fades
    const au = clip.audio || {};
    const gain = Math.sqrt(MC.clamp(au.volume == null ? 1 : au.volume, 0, 4));
    const cw = Math.max(4, px(clip.length));
    const fi = Math.min(cw, px(au.fadeIn || 0)), fo = Math.min(cw, px(au.fadeOut || 0));
    const fadeMask = fi > 0.5 || fo > 0.5 ? `-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 ${fi.toFixed(1)}px,#000 ${(cw - fo).toFixed(1)}px,transparent ${cw}px);` : '';
    const waveBg = (url) => `background-image:url('${url}');background-size:${fullW}px ${(gain * 100).toFixed(1)}%;background-position:${offX}px center;${fadeMask}`;
    if (compact) {
      // trilha encolhida: nenhuma imagem nem onda para montar e desenhar
    } else if (clip.type === 'video' && vis.strip && vis.grid) {
      // quadros no formato certo, repetidos ao longo do clipe (desenhados em paintVisuals)
      inner += `<div class="thumbs" style="--strip:url('${MC.fileUrl(vis.strip)}');bottom:${waveBelow ? WAVE_H : 0}px"></div>`;
    } else if (clip.type === 'video' && vis.strip) {
      style += `background-image:url('${MC.fileUrl(vis.strip)}');background-size:${fullW}px ${waveBelow ? `calc(100% - ${WAVE_H}px)` : '100%'};background-position:${offX}px 0;`;
    } else if (clip.type === 'image' && vis.strip) {
      style += `background-image:url('${MC.fileUrl(vis.strip)}');background-size:auto 100%;`;
    }
    // barras do áudio (desenhadas em paintVisuals); sem os picos, usa a imagem da onda
    const waveInner = vis.peaks ? '<canvas class="bars"></canvas>' : vis.wave ? `<div class="wave-img" style="${waveBg(MC.fileUrl(vis.wave))}"></div>` : '';
    if (compact) {
      // sem onda
    } else if (waveBelow) {
      // vídeo com som: a onda fica numa faixa própria, embaixo das miniaturas
      inner += `<div class="wave below" style="height:${WAVE_H}px">${waveInner}</div>`;
    } else if (clip.type === 'audio' && (vis.wave || vis.peaks) && media.hasAudio) {
      inner += `<div class="wave">${waveInner}</div>`;
    }
    if (clip.type === 'text') label = MC.escape((clip.text.content || '').split('\n')[0] || 'Texto');
    else if (clip.type === 'shape') label = 'Forma';
    else if (clip.type === 'group') label = `${MC_icon('layers', 12)} ${MC.escape(clip.name || 'Grupo')} <span class="badge">${(clip.layers || []).length} camadas</span>`;
    else label = MC.escape(media ? media.name : '?');
    const badges = [];
    if ((clip.speed || 1) !== 1) badges.push(`${clip.speed}x`);
    if (MCTime.reversed(clip)) badges.push('reverso');
    if (MCTime.smoothing(clip)) badges.push(clip.smooth === 'flow' ? 'fluxo óptico' : 'mesclagem');
    const nl = clip.audio && MCEngine.noiseLevel(clip.audio);
    if (nl && media && media.hasAudio && !clip.audio.muted) badges.push('ruído ' + nl);
    if (clip.audio && clip.audio.voice && media && media.hasAudio && !clip.audio.muted) badges.push(clip.audio.voice === 'remove' ? 'sem voz' : 'só voz');
    if (clip.audio && (clip.audio.pitch || (clip.audio.reverse && !MCTime.reversed(clip)) || (clip.audio.eq && (clip.audio.eq.bass || clip.audio.eq.mid || clip.audio.eq.treble))) && media && media.hasAudio && !clip.audio.muted) badges.push('som');
    if (window.MCFX && MCFX.hasEffects(clip.adjust)) badges.push(clip.adjust.filter && MCEffects.FILTERS[clip.adjust.filter] ? MCEffects.FILTERS[clip.adjust.filter].name : 'efeitos');
    if (clip.areas && clip.areas.length) badges.push('áreas');
    if (clip.audio && clip.audio.muted && media && media.hasAudio) badges.push('sem som');
    if (clip.transition && MCTrans.TRANSITIONS[clip.transition.type] && (clip.type === 'video' || clip.type === 'image')) {
      const d = Math.min(clip.transition.dur || 0.8, clip.length);
      inner += `<div class="tr-zone" style="width:${px(d / 2)}px"></div><div class="tr-mark" title="Transição: ${MCTrans.TRANSITIONS[clip.transition.type].name}">${MC_icon('transition', 12)}</div>`;
      badges.push(MCTrans.TRANSITIONS[clip.transition.type].name.toLowerCase());
    }
    if (clip.anim && ((clip.anim.in && clip.anim.in.type !== 'none') || (clip.anim.out && clip.anim.out.type !== 'none')) && clip.type === 'image') badges.push('animação');
    if (clip.audio && clip.audio.fadeIn > 0) inner += `<div class="fade in" style="width:${px(clip.audio.fadeIn)}px"></div>`;
    if (clip.audio && clip.audio.fadeOut > 0) inner += `<div class="fade out" style="width:${px(clip.audio.fadeOut)}px"></div>`;
    // keyframes: losangos no pé do clipe (clique leva o cursor até eles)
    for (const kt of MCKeys.times(clip)) {
      if (kt < -1e-4 || kt > clip.length + 1e-4) continue;
      inner += `<div class="kf-mark" data-kft="${kt}" style="left:${px(kt).toFixed(1)}px" title="Keyframe em ${MC.fmtTime(kt)} — clique para ir até ele"></div>`;
    }
    if (MCKeys.has(clip)) badges.push('keyframes');
    // miniaturas ou onda ainda sendo geradas: o clipe já funciona, só falta o desenho
    const visLoading = !compact && vis.loading && ((clip.type === 'video' && !vis.strip) || (clip.type === 'audio' && !vis.peaks && !vis.wave));
    if (visLoading) badges.push('carregando miniaturas…');
    return `<div class="clip ${clip.type}${muted}${waveBelow && !compact ? ' has-wave' : ''}${visLoading ? ' loading-vis' : ''}" data-id="${clip.id}" style="${style}">${inner}
      <div class="label">${label}${badges.map((b) => `<span class="badge">${b}</span>`).join('')}</div>
      <div class="handle l" data-edge="l"></div><div class="handle r" data-edge="r"></div></div>`;
  }

  // Elementos já na tela. Num projeto grande, refazer todos a cada movimento do mouse trava a timeline:
  // cada clipe só é refeito quando o HTML dele muda.
  const nodes = new Map(); // clip.id -> { el, html, left, thumbs, bars }
  const laneEls = new Map(); // track.id -> elemento da trilha
  const maker = document.createElement('template');
  let headersHTML = '';

  /** Cria ou atualiza o elemento de um clipe. */
  function syncClip(clip, compact) {
    const html = clipHTML(clip, compact);
    let n = nodes.get(clip.id);
    if (!n || n.html !== html) {
      maker.innerHTML = html;
      const el = maker.content.firstElementChild;
      if (n) n.el.replaceWith(el);
      n = { el, html, left: null, thumbs: el.querySelector('.thumbs'), bars: el.querySelector('canvas.bars') };
      nodes.set(clip.id, n);
    }
    const left = px(clip.start);
    if (n.left !== left) { n.left = left; n.el.style.left = left + 'px'; }
    n.el.classList.toggle('selected', S.selection.has(clip.id));
    return n.el;
  }

  /** Deixa `parent` com exatamente estes filhos, nesta ordem, mexendo só no que mudou. */
  function syncChildren(parent, els) {
    const keep = new Set(els);
    for (const el of [...parent.children]) if (!keep.has(el)) el.remove();
    els.forEach((el, i) => { if (parent.children[i] !== el) parent.insertBefore(el, parent.children[i] || null); });
  }

  function render() {
    const p = S.project;
    fitWidth();
    renderRuler();
    let hh = '';
    const byTrack = new Map(p.tracks.map((t) => [t.id, []]));
    const compact = new Set(p.tracks.filter((t) => t.compact).map((t) => t.id));
    const ids = new Set();
    for (const c of p.clips) {
      ids.add(c.id);
      if (byTrack.has(c.trackId)) byTrack.get(c.trackId).push(syncClip(c, compact.has(c.trackId)));
    }
    for (const id of nodes.keys()) if (!ids.has(id)) nodes.delete(id);
    for (const id of laneEls.keys()) if (!byTrack.has(id)) laneEls.delete(id);
    for (const t of p.tracks) {
      const h = trackH(t);
      const color = t.kind === 'video' ? 'var(--clip-video)' : t.kind === 'audio' ? 'var(--clip-audio)' : 'var(--clip-text)';
      const showHide = t.kind !== 'audio';
      const showMute = t.kind !== 'text';
      hh += `<div class="track-header${t.locked ? ' locked' : ''}" data-track="${t.id}" style="height:${h}px">
        <span class="kind" style="background:${color}"></span>
        <span class="name" title="${MC.escape(t.name)}">${MC.escape(t.name)}</span>
        <button data-tact="lock" class="${t.locked ? 'off' : ''}" title="${t.locked ? 'Desbloquear trilha' : 'Bloquear trilha'}">${MC_icon(t.locked ? 'lock' : 'unlock', 14)}</button>
        ${showHide ? `<button data-tact="hide" class="${t.hidden ? 'off' : ''}" title="${t.hidden ? 'Mostrar trilha' : 'Ocultar trilha'}">${MC_icon(t.hidden ? 'eyeOff' : 'eye', 15)}</button>` : ''}
        ${showMute ? `<button data-tact="mute" class="${t.muted ? 'off' : ''}" title="${t.muted ? 'Ativar som' : 'Silenciar trilha'}">${MC_icon(t.muted ? 'volumeOff' : 'volume', 15)}</button>` : ''}
        <button data-tact="compact" class="${t.compact ? 'on' : ''}" title="${t.compact ? 'Voltar à altura normal' : 'Encolher trilha (oculta miniaturas e ondas)'}">${MC_icon(t.compact ? 'expandV' : 'collapseV', 14)}</button>
        <button data-tact="remove" title="Remover trilha">${MC_icon('x', 14)}</button>
      </div>`;
      let lane = laneEls.get(t.id);
      if (!lane) {
        lane = document.createElement('div');
        lane.dataset.track = t.id;
        laneEls.set(t.id, lane);
      }
      const cls = `lane ${t.kind}-lane${t.hidden ? ' hidden-track' : ''}${t.muted ? ' muted-track' : ''}${t.locked ? ' locked-track' : ''}${t.compact ? ' compact-track' : ''}`;
      if (lane.className !== cls) lane.className = cls;
      if (lane.dataset.kind !== t.kind) lane.dataset.kind = t.kind;
      if (lane.style.height !== h + 'px') lane.style.height = h + 'px';
      syncChildren(lane, byTrack.get(t.id));
    }
    if (hh !== headersHTML) { headersHTML = hh; headers.innerHTML = hh; }
    syncChildren(lanes, p.tracks.map((t) => laneEls.get(t.id)));
    centerTracks();
    updatePlayhead();
    paintVisuals();
  }

  // ---------- miniaturas e barras do áudio (só a parte visível de cada clipe) ----------
  const PAINT_MARGIN = 300; // px desenhados além da área visível
  const BAR = 4; // largura de cada barra + espaço
  // cores das barras: normal, perto do pico (amarelo) e estourado (vermelho)
  const LEVEL_HOT = 0.5; // -6 dBFS
  const LEVEL_CLIP = 0.97; // -0,3 dBFS
  const BAR_COLORS = { normal: '#8db3e8', hot: '#f2c14e', clip: '#ff4d4d' };
  MC.WAVE_LEVELS = { hot: LEVEL_HOT, clip: LEVEL_CLIP };

  // as bordas da parte desenhada andam em degraus, para rolar e arrastar não redesenharem a cada pixel
  const PAINT_STEP = 256;
  const viewStart = () => Math.max(0, scroll.scrollLeft - PAINT_MARGIN);
  const viewEnd = () => scroll.scrollLeft + scroll.clientWidth + PAINT_MARGIN;

  function paintVisuals() {
    const viewL = viewStart(), viewR = viewEnd();
    // primeiro só leituras de tamanho, depois só desenho: alternar as duas coisas obriga o
    // navegador a recalcular a timeline inteira a cada clipe
    const jobs = [];
    for (const clip of S.project.clips) {
      const n = nodes.get(clip.id);
      if (!n || (!n.thumbs && !n.bars)) continue;
      const media = clip.mediaId ? MC.mediaById(clip.mediaId) : null;
      const vis = media ? S.visuals[media.id] : null;
      if (!vis) continue;
      const L = px(clip.start), W = Math.max(4, px(clip.length));
      const x0 = Math.max(0, Math.floor((viewL - L) / PAINT_STEP) * PAINT_STEP);
      const x1 = Math.min(W, Math.ceil((viewR - L) / PAINT_STEP) * PAINT_STEP);
      const on = x1 > x0;
      jobs.push({ n, clip, media, vis, x0, x1: on ? x1 : x0, th: on && n.thumbs ? n.thumbs.clientHeight : 0, bh: on && n.bars ? n.bars.parentElement.clientHeight : 0 });
    }
    for (const j of jobs) {
      if (j.n.thumbs && j.vis.grid) paintThumbs(j.n, j.clip, j.media, j.vis.grid, j.x0, j.x1, j.th);
      if (j.n.bars && j.vis.peaks) paintBars(j.n, j.clip, j.vis.peaks, j.x0, j.x1, j.bh);
    }
  }

  function paintThumbs(n, clip, media, g, x0, x1, h) {
    const box = n.thumbs;
    if (!h || x1 <= x0 || !media.duration) {
      if (n.thumbKey) { n.thumbKey = ''; box.innerHTML = ''; }
      return;
    }
    const tw = h * (g.fw / g.fh);
    const k0 = Math.max(0, Math.floor(x0 / tw)), k1 = Math.ceil(x1 / tw);
    const key = `${k0}:${k1}:${S.zoom}:${h}:${clip.inPoint}:${clip.speed}:${clip.reverse ? clip.length : ''}:${media.duration}:${g.count}:${g.cols}:${g.fw}:${g.fh}`;
    if (n.thumbKey === key) return;
    n.thumbKey = key;
    let html = '';
    for (let k = k0; k < k1; k++) {
      // quadro mais perto do meio desta miniatura
      const src = MCTime.at(clip, tx((k + 0.5) * tw));
      const i = MC.clamp(Math.round((src / media.duration) * g.count - 0.5), 0, g.count - 1);
      const col = i % g.cols, row = Math.floor(i / g.cols);
      html += `<i style="left:${(k * tw).toFixed(1)}px;width:${tw.toFixed(1)}px;background-size:${(g.cols * tw).toFixed(1)}px ${g.rows * h}px;background-position:${(-col * tw).toFixed(1)}px ${-row * h}px"></i>`;
    }
    box.innerHTML = html;
  }

  /** Nível (0..1, já com volume e fades) de cada barra. */
  function barLevels(clip, pk, j0, j1) {
    const au = clip.audio || {};
    const vol = MC.clamp(au.volume == null ? 1 : au.volume, 0, 4);
    const speed = clip.speed || 1, inP = clip.inPoint || 0;
    const data = pk.data, rate = pk.rate;
    const out = new Float32Array(Math.max(0, j1 - j0));
    for (let j = j0; j < j1; j++) {
      const la = tx(j * BAR), lb = Math.min(clip.length, tx((j + 1) * BAR));
      const [sa, sb] = au.reverse ? [clip.length - lb, clip.length - la] : [la, lb];
      let a = Math.floor((inP + sa * speed) * rate), b = Math.ceil((inP + sb * speed) * rate);
      if (b <= a) b = a + 1;
      let m = 0;
      for (let i = Math.max(0, a); i < b && i < data.length; i++) if (data[i] > m) m = data[i];
      const mid = (la + lb) / 2;
      let g = vol;
      if (au.fadeIn > 0 && mid < au.fadeIn) g *= mid / au.fadeIn;
      if (au.fadeOut > 0 && mid > clip.length - au.fadeOut) g *= Math.max(0, (clip.length - mid) / au.fadeOut);
      out[j - j0] = m * g;
    }
    return out;
  }

  function paintBars(n, clip, pk, x0, x1, h) {
    const cv = n.bars;
    const j0 = Math.max(0, Math.floor(x0 / BAR)), j1 = Math.ceil(x1 / BAR);
    if (!h || x1 <= x0) {
      if (cv.dataset.key !== '') { cv.dataset.key = ''; cv.width = 0; }
      return;
    }
    const au = clip.audio || {};
    const dpr = window.devicePixelRatio || 1;
    const key = `${j0}:${j1}:${S.zoom}:${h}:${dpr}:${!!au.reverse}:${clip.inPoint}:${clip.speed}:${clip.length}:${au.volume}:${au.fadeIn}:${au.fadeOut}`;
    if (cv.dataset.key === key && n.peaks === pk) return;
    cv.dataset.key = key;
    n.peaks = pk;
    const w = (j1 - j0) * BAR;
    cv.style.left = j0 * BAR + 'px';
    cv.style.width = w + 'px';
    cv.style.height = h + 'px';
    cv.width = Math.round(w * dpr);
    cv.height = Math.round(h * dpr);
    const ctx = cv.getContext('2d');
    ctx.scale(dpr, dpr);
    const lv = barLevels(clip, pk, j0, j1);
    const top = 2, room = h - top;
    for (let j = 0; j < lv.length; j++) {
      const v = lv[j];
      if (v <= 0.002) continue;
      // raiz quadrada: falas baixas continuam visíveis
      const bh = Math.max(1, Math.min(1, Math.sqrt(v)) * room);
      ctx.fillStyle = v >= LEVEL_CLIP ? BAR_COLORS.clip : v >= LEVEL_HOT ? BAR_COLORS.hot : BAR_COLORS.normal;
      ctx.fillRect(j * BAR, h - bh, BAR - 1, bh);
    }
  }

  /** Trilhas no meio da altura da timeline (quando sobra espaço). */
  function centerTracks() {
    const total = S.project.tracks.reduce((h, t) => h + trackH(t), 0);
    const free = scroll.clientHeight - ruler.offsetHeight - total - 36; // 36: faixa livre embaixo (#lanes)
    const pad = Math.max(0, Math.floor(free / 2)) + 'px';
    if (lanes.style.paddingTop !== pad) { lanes.style.paddingTop = pad; headers.style.paddingTop = pad; }
  }

  function updatePlayhead() {
    playhead.style.left = px(S.time) + 'px';
    // destaca o keyframe que está sob o cursor
    for (const m of lanes.querySelectorAll('.kf-mark')) {
      const c = MC.clipById(m.parentElement.dataset.id);
      if (c) m.classList.toggle('here', Math.abs(S.time - c.start - Number(m.dataset.kft)) < MCKeys.EPS);
    }
    if (S.playing) {
      const x = px(S.time);
      const right = scroll.scrollLeft + scroll.clientWidth - 60;
      if ((S.rate || 1) > 0 && (x > right || x < scroll.scrollLeft)) scroll.scrollLeft = x - 60;
      // tocando para trás (J): a página vira para a esquerda
      if ((S.rate || 1) < 0 && (x < scroll.scrollLeft + 60 || x > right + 60)) scroll.scrollLeft = x - scroll.clientWidth + 60;
    }
  }

  // ---------- zoom ----------
  // O mínimo acompanha a duração: no zoom mínimo a timeline inteira cabe com folga na tela.
  const ZOOM_MAX = 400;
  const zoomMin = () => {
    const d = Math.max(1, MC.duration());
    return Math.max(0.005, Math.min(10, ((scroll.clientWidth || 800) - 40) / d / 2));
  };
  // a barra de zoom é logarítmica (0..1000), para ir de horas a quadros num só arraste
  const sliderFromZoom = (z) => {
    const lo = Math.log(zoomMin()), hi = Math.log(ZOOM_MAX);
    return Math.round(MC.clamp((Math.log(z) - lo) / (hi - lo), 0, 1) * 1000);
  };
  const zoomFromSlider = (v) => {
    const lo = Math.log(zoomMin()), hi = Math.log(ZOOM_MAX);
    return Math.exp(lo + (v / 1000) * (hi - lo));
  };
  function setZoom(z, anchorTime) {
    const anchor = anchorTime == null ? S.time : anchorTime;
    const anchorX = px(anchor) - scroll.scrollLeft;
    S.zoom = MC.clamp(z, zoomMin(), ZOOM_MAX);
    zoomInput.value = sliderFromZoom(S.zoom);
    // rola antes de desenhar, para desenhar uma vez só, já no lugar certo
    fitWidth();
    scroll.scrollLeft = px(anchor) - anchorX;
    render();
  }
  MC.zoomIn = () => setZoom(S.zoom * 1.25);
  MC.zoomOut = () => setZoom(S.zoom / 1.25);
  MC.zoomFit = () => {
    const d = MC.duration();
    if (d <= 0) return;
    setZoom((scroll.clientWidth - 40) / d, 0);
    scroll.scrollLeft = 0;
  };
  zoomInput.addEventListener('input', () => setZoom(zoomFromSlider(Number(zoomInput.value))));
  scroll.addEventListener('wheel', (e) => {
    if (e.ctrlKey) {
      e.preventDefault();
      const r = scroll.getBoundingClientRect();
      const t = tx(e.clientX - r.left + scroll.scrollLeft);
      setZoom(S.zoom * (e.deltaY < 0 ? 1.15 : 1 / 1.15), t);
    } else if (!e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && lanes.scrollHeight <= scroll.clientHeight) {
      e.preventDefault();
      scroll.scrollLeft += e.deltaY;
    }
  }, { passive: false });
  let paintQueued = false;
  scroll.addEventListener('scroll', () => {
    headers.style.transform = `translateY(${-scroll.scrollTop}px)`;
    if (!paintQueued) { paintQueued = true; requestAnimationFrame(() => { paintQueued = false; renderRuler(); paintVisuals(); }); }
  });

  snapBtn.classList.toggle('on', S.snap);
  snapBtn.addEventListener('click', () => { S.snap = !S.snap; snapBtn.classList.toggle('on', S.snap); });

  // ---------- cursor de tempo ----------
  function timeFromEvent(e) {
    const r = scroll.getBoundingClientRect();
    return Math.max(0, tx(e.clientX - r.left + scroll.scrollLeft));
  }
  function scrubFrom(e) {
    MC.pause();
    MC.seek(timeFromEvent(e));
    const move = (ev) => MC.seek(snapTime(timeFromEvent(ev), null, true));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  ruler.addEventListener('pointerdown', (e) => { if (e.button === 0) scrubFrom(e); });
  playhead.querySelector('.ph-head').addEventListener('pointerdown', (e) => { e.stopPropagation(); scrubFrom(e); });

  // ---------- ímã ----------
  let snapLine = null;
  function showSnap(t) {
    if (t == null) { if (snapLine) snapLine.remove(); snapLine = null; return; }
    if (!snapLine) { snapLine = document.createElement('div'); snapLine.className = 'snap-line'; content.appendChild(snapLine); }
    snapLine.style.left = px(t) + 'px';
  }
  function snapPoints(ignore) {
    const pts = [0, S.time];
    for (const t of Object.values(S.project.range || {})) pts.push(t);
    for (const c of S.project.clips) if (!ignore || !ignore.has(c.id)) pts.push(c.start, c.start + c.length);
    return pts;
  }
  function snapTime(t, ignore, noPlayhead) {
    if (!S.snap) return t;
    const thr = tx(8);
    let best = null;
    for (const p of snapPoints(ignore)) {
      if (noPlayhead && p === S.time) continue;
      if (Math.abs(p - t) < thr && (best === null || Math.abs(p - t) < Math.abs(best - t))) best = p;
    }
    return best === null ? t : best;
  }

  // ---------- arrastar clipes ----------
  function laneAt(clientY) {
    for (const el of lanes.children) {
      const r = el.getBoundingClientRect();
      if (clientY >= r.top && clientY < r.bottom) return el;
    }
    return null;
  }

  /** O ponteiro passou da última trilha do tipo? Vídeo e texto: acima da mais alta; áudio: abaixo da mais baixa. */
  function beyondKind(clientY, kind) {
    const els = [...lanes.children].filter((el) => el.dataset.kind === kind);
    if (!els.length) return false;
    if (kind === 'audio') return clientY >= els[els.length - 1].getBoundingClientRect().bottom;
    return clientY < els[0].getBoundingClientRect().top;
  }

  lanes.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    if (moveAllOn) { startMoveAll(e); return; }
    let clipEl = e.target.closest('.clip');
    if (clipEl && clipEl.closest('.locked-track')) clipEl = null; // trilha bloqueada: clipes não se mexem
    if (!clipEl) {
      // clique vazio: move o cursor e limpa a seleção (ou seleção por retângulo)
      startMarquee(e);
      return;
    }
    const id = clipEl.dataset.id;
    const clip = MC.clipById(id);
    if (!clip) return;
    const kfm = e.target.closest('.kf-mark');
    if (kfm) {
      // clique num keyframe: seleciona o clipe e leva o cursor até ele
      e.stopPropagation();
      MC.pause();
      if (!S.selection.has(id) || S.selection.size !== 1) { S.selection = new Set([id]); MC.emit('selection'); }
      MC.seek(clip.start + Number(kfm.dataset.kft));
      return;
    }
    const additive = e.ctrlKey || e.shiftKey;
    if (additive) {
      if (S.selection.has(id)) S.selection.delete(id); else S.selection.add(id);
      MC.emit('selection');
      return;
    }
    if (!S.selection.has(id)) { S.selection = new Set([id]); MC.emit('selection'); }
    MC.pause();
    const edge = e.target.dataset.edge;
    if (edge) startTrim(e, clip, edge);
    else startMove(e, clip);
  });

  lanes.addEventListener('dblclick', (e) => {
    const clipEl = e.target.closest('.clip');
    if (!clipEl || clipEl.closest('.locked-track')) return;
    const clip = MC.clipById(clipEl.dataset.id);
    if (clip && clip.type === 'text') MC.emit('focusText');
    if (clip && clip.type === 'group') MC.emit('editGroup', clip.id);
  });

  // ---------- mover do clipe em diante (B) ----------
  let moveAllOn = false;
  /** Troca a ferramenta do mouse: mover do clipe em diante (true) ou a setinha normal (false). */
  MC.setMoveAll = (on) => {
    moveAllOn = on;
    lanes.classList.toggle('move-all', on);
    document.querySelector('[data-action="moveAll"]').classList.toggle('on', on);
    document.querySelector('[data-action="pointer"]').classList.toggle('on', !on);
  };
  MC.toggleMoveAll = () => MC.setMoveAll(!moveAllOn);

  /**
   * Seleciona e arrasta o clipe clicado e tudo o que toca dali para frente, em todas as trilhas, mantendo a
   * distância entre eles. Entram também os clipes que começaram antes e ainda estão tocando no início do
   * clicado (uma música por baixo, por exemplo). Num ponto vazio, vale o instante clicado. Ficam parados os
   * clipes que já acabaram ali e as trilhas bloqueadas; para trás, o conjunto para ao encostar num clipe parado. As marcas I/O que estão dali para frente acompanham.
   */
  function startMoveAll(e) {
    MC.pause();
    const grabbedEl = e.target.closest('.clip');
    const hit = grabbedEl && MC.clipById(grabbedEl.dataset.id);
    const grabbed = hit && !MC.clipLocked(hit) ? hit : null;
    const from = grabbed ? grabbed.start : timeFromEvent(e);
    // meio quadro de tolerância: um clipe que acaba no corte pode passar um fio do início do clicado
    const eps = 0.5 / (S.project.canvas.fps || 30);
    const moving = [], still = [];
    for (const c of S.project.clips) (!MC.clipLocked(c) && (c === grabbed || c.start + c.length > from + eps) ? moving : still).push(c);
    const orig = moving.map((c) => ({ c, start: c.start }));
    const range = S.project.range && { ...S.project.range };
    const marksMove = { in: !!range && range.in >= from - eps, out: !!range && range.out > from + eps };
    S.selection = new Set(moving.map((c) => c.id));
    MC.emit('selection');

    // até onde dá para voltar: em cada trilha, o primeiro clipe do conjunto encosta no último parado (ou no zero)
    let room = Infinity, wall = 0, wallTrack = null;
    const firstOn = new Map(), endOn = new Map();
    for (const c of moving) firstOn.set(c.trackId, Math.min(c.start, firstOn.get(c.trackId) ?? Infinity));
    for (const c of still) endOn.set(c.trackId, Math.max(c.start + c.length, endOn.get(c.trackId) || 0));
    for (const [id, first] of firstOn) {
      const end = endOn.get(id) || 0;
      if (first - end < room) { room = Math.max(0, first - end); wall = end; wallTrack = id; }
    }
    // ímã: as pontas do conjunto e as bordas do clipe agarrado, no cursor, no zero, nos clipes e nas marcas parados
    const edges = [Math.min(...moving.map((c) => c.start)), Math.max(...moving.map((c) => c.start + c.length))];
    if (grabbed) edges.push(grabbed.start, grabbed.start + grabbed.length);
    const stops = [0, S.time];
    for (const c of still) stops.push(c.start, c.start + c.length);
    for (const side of ['in', 'out']) if (range && range[side] != null && !marksMove[side]) stops.push(range[side]);
    let started = false;
    let blocked = false; // tentou voltar sem ter espaço nenhum
    const move = (ev) => {
      if (!started && Math.abs(ev.clientX - e.clientX) < 3) return;
      if (!moving.length) return;
      if (!started) { started = true; MC.beginEdit(); }
      const want = tx(ev.clientX - e.clientX);
      let dt = want, snapped = null;
      if (S.snap) {
        let best = tx(8);
        for (const edge of edges) for (const s of stops) {
          const off = Math.abs(s - edge - want);
          if (off < best) { best = off; dt = s - edge; snapped = s; }
        }
      }
      blocked = room < 1e-4 && want < 0;
      if (dt < -room) { dt = -room; snapped = wall; }
      showSnap(snapped);
      for (const o of orig) o.c.start = o.start + dt;
      if (marksMove.in || marksMove.out) moveMarks(range, marksMove, dt);
      MC.emit('change', { live: true });
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      showSnap(null);
      if (started) {
        MC.endEdit();
        if (blocked) MC.toast(wall ? `Não dá para voltar mais: a trilha ${MC.trackById(wallTrack).name} já encosta no clipe de trás. Para deixar essa trilha parada, feche o cadeado dela.` : 'A timeline já começa no início. Arraste para a direita para abrir espaço.');
      } else if (Math.abs(ev.clientX - e.clientX) < 3) {
        if (!grabbed) MC.seek(timeFromEvent(ev)); // clique num ponto vazio também leva o cursor
      } else MC.toast(S.project.clips.length ? 'Não há clipes para mover dali para frente.' : 'A timeline está vazia.');
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }
  /** Desloca em dt, a partir de `range`, as marcas I/O escolhidas em `which`; um trecho que ficaria vazio some. */
  function moveMarks(range, which, dt) {
    const r = {};
    for (const side of ['in', 'out']) if (range[side] != null) r[side] = Math.max(0, range[side] + (which[side] ? dt : 0));
    if (r.out != null && r.out - (r.in || 0) < 0.01) delete S.project.range;
    else S.project.range = r;
  }

  function startMove(e, clip) {
    const startX = e.clientX;
    const moving = MC.selectedClips();
    const ignore = new Set(moving.map((c) => c.id));
    const orig = moving.map((c) => ({ c, start: c.start, trackId: c.trackId }));
    const single = moving.length === 1;
    const kind = MC.trackKindFor(clip.type);
    let started = false;
    let newTrack = null; // trilha criada durante o arraste (some se o clipe voltar)
    const dropNewTrack = () => {
      if (!newTrack) return;
      S.project.tracks = S.project.tracks.filter((t) => t !== newTrack);
      newTrack = null;
    };
    // vários clipes: todos sobem ou descem o mesmo número de trilhas (só os do tipo do clipe arrastado)
    const multi = single ? null : multiTrackMover(clip, orig, kind, e.clientY);
    const move = (ev) => {
      if (!started && Math.abs(ev.clientX - startX) < 3 && Math.abs(ev.clientY - e.clientY) < 3) return;
      if (!started) { started = true; MC.beginEdit(); }
      let dt = tx(ev.clientX - startX);
      // ímã: considera as bordas do clipe principal
      const base = orig.find((o) => o.c === clip);
      const ns = base.start + dt;
      const s1 = snapTime(ns, ignore), s2 = snapTime(ns + clip.length, ignore) - clip.length;
      let snapped = null;
      if (s1 !== ns && (s2 === ns || Math.abs(s1 - ns) <= Math.abs(s2 - ns))) { dt = s1 - base.start; snapped = s1; }
      else if (s2 !== ns) { dt = s2 - base.start; snapped = s2 + clip.length; }
      const minStart = Math.min(...orig.map((o) => o.start));
      if (minStart + dt < 0) dt = -minStart;
      showSnap(snapped);
      for (const o of orig) o.c.start = o.start + dt;
      if (single) {
        const lane = laneAt(ev.clientY);
        const target = lane && lane.dataset.kind === kind && !lane.classList.contains('locked-track') ? lane.dataset.track : null;
        if (target && (!newTrack || target !== newTrack.id)) {
          clip.trackId = target;
          dropNewTrack();
        } else if (!target && beyondKind(ev.clientY, kind)) {
          // passou da última trilha do tipo (acima para vídeo/texto, abaixo para áudio): cria uma nova
          if (!newTrack) newTrack = MC.addTrack(S.project, kind);
          clip.trackId = newTrack.id;
        }
      } else multi.move(ev.clientY);
      MC.emit('change', { live: true });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      showSnap(null);
      if (!started) return;
      if (newTrack && !S.project.clips.some((c) => c.trackId === newTrack.id)) dropNewTrack();
      if (multi) multi.dropUnused();
      // sem sobreposição na mesma trilha: se encostar, volta ao lugar
      const bad = moving.some((c) => MC.overlaps(c.trackId, c.start, c.start + c.length, ignore));
      if (bad) {
        if (single) {
          const spot = MC.freeSpot(clip.trackId, clip.start, clip.length);
          if (spot - clip.start < tx(80)) clip.start = spot;
          else { clip.start = orig[0].start; clip.trackId = orig[0].trackId; }
          if (MC.overlaps(clip.trackId, clip.start, clip.start + clip.length, ignore)) { clip.start = orig[0].start; clip.trackId = orig[0].trackId; }
        } else {
          for (const o of orig) { o.c.start = o.start; o.c.trackId = o.trackId; }
        }
        if (multi) multi.dropUnused();
        if (newTrack && !S.project.clips.some((c) => c.trackId === newTrack.id)) dropNewTrack();
        MC.toast('Não há espaço livre ali na trilha.');
      }
      MC.endEdit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  /**
   * Arraste de vários clipes entre trilhas. As trilhas do tipo ficam numa fila (de cima para baixo);
   * o clipe arrastado diz quantas posições todos andam. Vídeo e texto que passam da trilha mais alta
   * (ou áudio da mais baixa) ganham trilhas novas, que somem se ficarem vazias.
   */
  function multiTrackMover(main, orig, kind, startY) {
    const base = S.project.tracks.filter((t) => t.kind === kind).map((t) => t.id);
    const up = kind !== 'audio'; // vídeo e texto crescem para cima, áudio para baixo
    const created = []; // trilhas novas, da mais próxima para a mais distante
    const mine = orig.filter((o) => MC.trackKindFor(o.c.type) === kind).map((o) => ({ o, idx: base.indexOf(o.trackId) }));
    const idxMin = Math.min(...mine.map((m) => m.idx)), idxMax = Math.max(...mine.map((m) => m.idx));
    // posição na fila: as trilhas novas ficam antes da 0 (vídeo/texto) ou depois da última (áudio)
    const idOf = (i) => (i >= 0 && i < base.length ? base[i] : up ? created[-i - 1] : created[i - base.length]);
    const needFor = (d) => (up ? Math.max(0, -(idxMin + d)) : Math.max(0, idxMax + d - (base.length - 1)));
    // trilhas novas que não são mais usadas somem (das mais distantes para as mais próximas)
    const dropUnused = (keep = 0) => {
      while (created.length > keep) {
        const id = created[created.length - 1];
        if (S.project.clips.some((c) => c.trackId === id)) break;
        S.project.tracks = S.project.tracks.filter((t) => t.id !== id);
        created.pop();
      }
    };
    let delta = 0;
    const apply = (d) => {
      // não passa da trilha do lado que não cria (abaixo do vídeo 1, acima do áudio 1)
      d = up ? Math.min(d, base.length - 1 - idxMax) : Math.max(d, -idxMin);
      // trilhas novas: no máximo uma além da mais distante usada hoje (evita criar várias de uma vez)
      d = up ? Math.max(d, -idxMin - 1 - created.length) : Math.min(d, base.length - idxMax + created.length);
      if (d === delta) return;
      const need = needFor(d);
      while (created.length < need) created.push(MC.addTrack(S.project, kind).id);
      const dest = mine.map((m) => idOf(m.idx + d));
      if (dest.some((id) => MC.trackById(id).locked)) { dropUnused(needFor(delta)); return; } // trilha bloqueada: fica onde estava
      delta = d;
      mine.forEach((m, k) => { m.o.c.trackId = dest[k]; });
      dropUnused(need);
    };
    // conta pelo quanto o mouse andou na vertical (as trilhas mudam de lugar quando uma nova aparece)
    // e escolhe a trilha cujo meio fica mais perto; as alturas variam, porque uma trilha pode estar encolhida
    const heights = base.map((id) => trackH(MC.trackById(id)));
    const from = base.indexOf(main.trackId);
    const heightAt = (i) => heights[i] ?? TRACK_H[kind]; // além das que existem: trilha nova, altura normal
    const stepsFor = (dy) => {
      const dir = Math.sign(dy);
      let n = 0, left = Math.abs(dy);
      for (;;) {
        const gap = (heightAt(from + n * dir) + heightAt(from + (n + 1) * dir)) / 2;
        if (left < gap / 2) return n * dir;
        left -= gap;
        n++;
      }
    };
    return {
      move(clientY) { apply(stepsFor(clientY - startY)); },
      dropUnused: () => dropUnused(0),
    };
  }

  function startTrim(e, clip, edge) {
    const startX = e.clientX;
    const o = { start: clip.start, length: clip.length, inPoint: clip.inPoint || 0, kf: clip.keyframes ? MC.clone(clip.keyframes) : null };
    const media = clip.mediaId ? MC.mediaById(clip.mediaId) : null;
    const hasLimit = media && media.type !== 'image' && media.duration;
    const o0 = { ...clip }; // tempos do arquivo antes de aparar (no reverso as pontas se invertem)
    const room = hasLimit ? MCTime.room(o0, media.duration) : null;
    const ignore = new Set([clip.id]);
    // limites dos vizinhos na mesma trilha
    const others = MC.clipsOn(clip.trackId).filter((c) => c.id !== clip.id);
    const prevEnd = Math.max(0, ...others.filter((c) => c.start + c.length <= o.start + 1e-4).map((c) => c.start + c.length));
    const nextStart = Math.min(Infinity, ...others.filter((c) => c.start >= o.start + o.length - 1e-4).map((c) => c.start));
    MC.beginEdit();
    const move = (ev) => {
      const dt = tx(ev.clientX - startX);
      if (edge === 'l') {
        let ns = snapTime(o.start + dt, ignore);
        ns = Math.max(ns, prevEnd);
        if (hasLimit) ns = Math.max(ns, o.start - room.head);
        ns = Math.min(ns, o.start + o.length - 0.1);
        const d = ns - o.start;
        clip.start = ns;
        clip.length = o.length - d;
        if (media && media.type !== 'image') clip.inPoint = MCTime.trimmedIn(o0, d, 0);
        // os keyframes ficam no mesmo ponto da timeline (e do vídeo)
        if (o.kf) { clip.keyframes = MC.clone(o.kf); MCKeys.shift(clip, -d); }
        showSnap(ns);
      } else {
        let ne = snapTime(o.start + o.length + dt, ignore);
        ne = Math.min(ne, nextStart);
        if (hasLimit) ne = Math.min(ne, o.start + o.length + room.tail);
        ne = Math.max(ne, o.start + 0.1);
        clip.length = ne - o.start;
        if (media && media.type !== 'image') clip.inPoint = MCTime.trimmedIn(o0, 0, o.length - clip.length);
        showSnap(ne);
      }
      if (clip.audio) {
        clip.audio.fadeIn = Math.min(clip.audio.fadeIn || 0, clip.length);
        clip.audio.fadeOut = Math.min(clip.audio.fadeOut || 0, clip.length);
      }
      MC.emit('change', { live: true });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      showSnap(null);
      MC.endEdit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startMarquee(e) {
    const r0 = content.getBoundingClientRect();
    const x0 = e.clientX - r0.left, y0 = e.clientY - r0.top;
    let box = null;
    const add = e.ctrlKey || e.shiftKey;
    const before = new Set(S.selection);
    const move = (ev) => {
      const r = content.getBoundingClientRect();
      const x1 = ev.clientX - r.left, y1 = ev.clientY - r.top;
      if (!box && Math.hypot(x1 - x0, y1 - y0) < 5) return;
      if (!box) { box = document.createElement('div'); box.className = 'marquee'; content.appendChild(box); }
      const L = Math.min(x0, x1), T = Math.min(y0, y1), Wd = Math.abs(x1 - x0), Hd = Math.abs(y1 - y0);
      Object.assign(box.style, { left: L + 'px', top: T + 'px', width: Wd + 'px', height: Hd + 'px' });
      const sel = add ? new Set(before) : new Set();
      for (const el of lanes.querySelectorAll('.lane:not(.locked-track) .clip')) {
        const cr = el.getBoundingClientRect();
        const cl = cr.left - r.left, ct = cr.top - r.top;
        if (cl < L + Wd && cl + cr.width > L && ct < T + Hd && ct + cr.height > T) sel.add(el.dataset.id);
      }
      S.selection = sel;
      lanes.querySelectorAll('.clip').forEach((el) => el.classList.toggle('selected', sel.has(el.dataset.id)));
    };
    const up = (ev) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (box) { box.remove(); MC.emit('selection'); return; }
      if (!add) { S.selection.clear(); MC.emit('selection'); }
      MC.pause();
      MC.seek(timeFromEvent(ev));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  // ---------- cabeçalhos das trilhas ----------
  headers.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-tact]');
    if (!btn) return;
    const id = btn.closest('.track-header').dataset.track;
    const act = btn.dataset.tact;
    if (act === 'remove') {
      const has = S.project.clips.some((c) => c.trackId === id);
      if (has) {
        const r = await window.mc.confirm({ message: 'Remover esta trilha e os clipes dela?', buttons: ['Remover', 'Cancelar'] });
        if (r !== 0) return;
      }
      MC.edit((p) => {
        p.tracks = p.tracks.filter((t) => t.id !== id);
        p.clips = p.clips.filter((c) => c.trackId !== id);
      });
      return;
    }
    MC.edit((p) => {
      const t = p.tracks.find((x) => x.id === id);
      if (act === 'hide') t.hidden = !t.hidden;
      if (act === 'mute') t.muted = !t.muted;
      if (act === 'compact') t.compact = !t.compact;
      if (act === 'lock') {
        t.locked = !t.locked;
        // bloqueou: os clipes dela saem da seleção
        if (t.locked) for (const c of p.clips) if (c.trackId === id) S.selection.delete(c.id);
      }
    });
    if (act === 'lock') MC.emit('selection');
  });

  // ---------- soltar mídia na timeline ----------
  lanes.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('mc/media')) return;
    e.preventDefault();
    let lane = e.target.closest('.lane');
    if (lane && lane.classList.contains('locked-track')) lane = null;
    lanes.querySelectorAll('.drop-ok').forEach((l) => l !== lane && l.classList.remove('drop-ok'));
    if (lane) lane.classList.add('drop-ok');
  });
  lanes.addEventListener('dragleave', (e) => { if (!lanes.contains(e.relatedTarget)) lanes.querySelectorAll('.drop-ok').forEach((l) => l.classList.remove('drop-ok')); });
  lanes.addEventListener('drop', (e) => {
    const id = e.dataTransfer.getData('mc/media');
    if (!id) return;
    e.preventDefault();
    lanes.querySelectorAll('.drop-ok').forEach((l) => l.classList.remove('drop-ok'));
    const lane = e.target.closest('.lane');
    const t = snapTime(timeFromEvent(e));
    MC.addMediaToTimeline(MC.mediaById(id), t, lane && lane.dataset.track);
  });

  // ---------- ações de edição ----------
  MC.split = () => {
    const t = S.time;
    let targets = MC.selectedClips().filter((c) => t > c.start + 0.02 && t < c.start + c.length - 0.02);
    if (!targets.length) targets = S.project.clips.filter((c) => t > c.start + 0.02 && t < c.start + c.length - 0.02 && !MC.trackById(c.trackId).hidden && !MC.trackById(c.trackId).locked);
    if (!targets.length) { MC.toast('Posicione o cursor sobre um clipe para dividir.'); return; }
    MC.edit((p) => {
      const newSel = new Set();
      for (const c of targets) {
        const d = t - c.start;
        const right = MC.clone(c);
        right.id = MC.uid();
        right.start = t;
        right.length = c.length - d;
        if (c.type === 'video' || c.type === 'audio') {
          right.inPoint = MCTime.trimmedIn(c, d, 0);
          c.inPoint = MCTime.trimmedIn(c, 0, c.length - d);
        }
        c.length = d;
        delete right.transition; // a transição fica só no começo do clipe original
        MCKeys.split(c, right, d); // cada parte segue a mesma curva
        if (right.anim && right.anim.in) right.anim.in = { type: 'none', dur: right.anim.in.dur || 0.5 };
        if (c.anim && c.anim.out) c.anim.out = { type: 'none', dur: c.anim.out.dur || 0.5 };
        if (c.audio) { c.audio.fadeOut = 0; right.audio.fadeIn = 0; }
        p.clips.push(right);
        newSel.add(right.id);
      }
      S.selection = newSel;
    });
  };

  MC.deleteSelected = () => {
    if (!S.selection.size) return;
    MC.edit((p) => { p.clips = p.clips.filter((c) => !S.selection.has(c.id)); });
    S.selection.clear();
    MC.emit('selection');
  };

  /**
   * Recua d segundos tudo o que começa a partir de `from`, em todas as trilhas destravadas.
   * Cada trilha recua no máximo até encostar no que ficou parado nela (nunca sobrepõe);
   * devolve os nomes das trilhas que não tinham espaço para recuar tudo.
   */
  function rippleShift(p, from, d) {
    const short = [];
    for (const t of p.tracks) {
      if (t.locked) continue;
      const on = p.clips.filter((c) => c.trackId === t.id);
      const moving = on.filter((c) => c.start >= from - 1e-4);
      if (!moving.length) continue;
      const still = on.filter((c) => c.start < from - 1e-4);
      const firstStart = Math.min(...moving.map((c) => c.start));
      const stillEnd = Math.max(0, ...still.map((c) => c.start + c.length));
      const shift = Math.max(0, Math.min(d, firstStart - stillEnd));
      if (shift < d - 1e-3) short.push(t.name);
      if (shift > 0) for (const c of moving) c.start -= shift;
    }
    return short;
  }
  function warnShort(short) {
    if (short.length) MC.toast(`${short.join(', ')}: sem espaço para recuar tudo, ${short.length > 1 ? 'recuaram' : 'recuou'} só até encostar.`, 4500);
  }

  /**
   * Excluir e fechar o espaço (ripple delete): apaga os clipes selecionados; a trilha deles fecha
   * o buraco e as outras trilhas recuam o mesmo tanto dali em diante.
   */
  MC.rippleDeleteSelected = () => {
    const sel = MC.selectedClips().filter((c) => !MC.clipLocked(c));
    if (!sel.length) { MC.toast('Selecione um clipe para excluir e fechar o espaço.'); return; }
    // trechos apagados (juntando os que se encostam), do último para o primeiro
    const spans = sel.map((c) => [c.start, c.start + c.length]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const sp of spans) {
      const last = merged[merged.length - 1];
      if (last && sp[0] <= last[1] + 1e-4) last[1] = Math.max(last[1], sp[1]);
      else merged.push(sp.slice());
    }
    const short = new Set();
    MC.edit((p) => {
      const gone = new Set(sel.map((c) => c.id));
      p.clips = p.clips.filter((c) => !gone.has(c.id));
      for (const [a, b] of merged.reverse()) for (const n of rippleShift(p, a, b - a)) short.add(n);
    });
    S.selection.clear();
    MC.emit('selection');
    warnShort([...short]);
  };

  /** Espaço vazio da trilha no tempo t (entre dois clipes, ou do início até o primeiro), ou null. */
  MC.gapAt = (trackId, t) => {
    const list = MC.clipsOn(trackId);
    let prevEnd = 0;
    for (const c of list) {
      if (c.start > t + 1e-4) return c.start - prevEnd > 1e-3 ? { trackId, start: prevEnd, end: c.start } : null;
      prevEnd = Math.max(prevEnd, c.start + c.length);
      if (prevEnd > t) return null; // t está dentro de um clipe
    }
    return null; // depois do último clipe não há o que fechar
  };

  /** Fecha um espaço vazio: a trilha dele encosta e as outras recuam o mesmo tanto dali em diante. */
  MC.closeGap = (gap) => {
    if (!gap) return;
    let short = [];
    MC.edit((p) => { short = rippleShift(p, gap.start, gap.end - gap.start); });
    warnShort(short);
  };

  // ---------- botão direito na timeline ----------
  lanes.addEventListener('contextmenu', (e) => {
    const lane = e.target.closest('.lane');
    if (!lane) return;
    e.preventDefault();
    if (lane.classList.contains('locked-track')) return;
    const clipEl = e.target.closest('.clip');
    if (clipEl) {
      const id = clipEl.dataset.id;
      if (!S.selection.has(id)) { S.selection = new Set([id]); MC.emit('selection'); }
      const n = S.selection.size;
      MC.menu(e.clientX, e.clientY, [
        { label: n > 1 ? `Excluir e fechar espaço (${n} clipes)` : 'Excluir e fechar espaço', action: MC.rippleDeleteSelected },
        { label: 'Excluir', danger: true, action: MC.deleteSelected },
        '-',
        { label: 'Dividir no cursor', action: MC.split },
        { label: 'Duplicar', action: MC.duplicateSelected },
      ]);
      return;
    }
    const gap = MC.gapAt(lane.dataset.track, timeFromEvent(e));
    MC.menu(e.clientX, e.clientY, [
      { label: gap ? `Fechar espaço (${(gap.end - gap.start).toFixed(1).replace('.', ',')} s)` : 'Fechar espaço', disabled: !gap, action: () => MC.closeGap(gap) },
    ]);
  });

  MC.duplicateSelected = () => {
    const sel = MC.selectedClips();
    if (!sel.length) return;
    MC.edit((p) => {
      const newSel = new Set();
      for (const c of sel) {
        const copy = MC.clone(c);
        copy.id = MC.uid();
        delete copy.transition;
        const at = c.start + c.length;
        if (!MC.overlaps(c.trackId, at, at + c.length)) copy.start = at;
        else {
          const track = MC.trackWithRoom(p, MC.trackKindFor(c.type), c.start, c.length);
          copy.trackId = track.id;
          copy.start = MC.overlaps(track.id, c.start, c.start + c.length) ? MC.freeSpot(track.id, c.start, c.length) : c.start;
        }
        p.clips.push(copy);
        newSel.add(copy.id);
      }
      S.selection = newSel;
    });
  };

  /** Repete o clipe logo em seguida (efeito loop), empurrando o que vier depois. */
  MC.repeatSelected = () => {
    const sel = MC.selectedClips();
    if (sel.length !== 1) { MC.toast('Selecione um clipe para repetir.'); return; }
    const c = sel[0];
    MC.edit((p) => {
      const at = c.start + c.length;
      for (const o of p.clips) if (o.trackId === c.trackId && o.id !== c.id && o.start >= at - 1e-4) o.start += c.length;
      const copy = MC.clone(c);
      copy.id = MC.uid();
      delete copy.transition;
      copy.start = at;
      p.clips.push(copy);
      S.selection = new Set([copy.id]);
    });
    MC.toast('Clipe repetido. Use de novo para mais repetições.');
  };

  /** Separa o áudio do vídeo: cria um clipe de áudio na trilha de áudio e silencia o vídeo. */
  MC.detachAudio = () => {
    const sel = MC.selectedClips().filter((c) => c.type === 'video' && MC.mediaById(c.mediaId)?.hasAudio && !c.audio.muted);
    if (!sel.length) { MC.toast('Selecione um vídeo com som para separar o áudio.'); return; }
    MC.edit((p) => {
      const newSel = new Set();
      for (const c of sel) {
        const track = MC.trackWithRoom(p, 'audio', c.start, c.length);
        const a = MC.makeClip('audio', MC.mediaById(c.mediaId), track.id, c.start, {
          inPoint: c.inPoint, length: c.length, speed: c.speed, audio: MC.clone(c.audio),
        });
        if (MCKeys.has(c, 'volume')) a.keyframes = { volume: MC.clone(c.keyframes.volume) };
        p.clips.push(a);
        c.audio.muted = true;
        newSel.add(a.id);
      }
      S.selection = newSel;
    });
    MC.toast('Áudio separado na trilha de áudio.');
  };

  // ---------- grupos ----------
  const GROUPABLE = new Set(['text', 'shape', 'image']);
  /** Junta textos, formas e imagens selecionados num grupo (Ctrl+G). */
  MC.groupSelected = () => {
    const sel = MC.selectedClips();
    const ok = sel.filter((c) => GROUPABLE.has(c.type));
    if (!ok.length) { MC.toast('Selecione textos, formas ou imagens para agrupar (Ctrl+clique ou arraste um retângulo).'); return; }
    if (ok.length < sel.length) MC.toast('Vídeos e áudios ficam de fora do grupo: grupos juntam textos, formas e imagens.', 4000);
    let groupId = null;
    MC.edit((p) => {
      const start = Math.min(...ok.map((c) => c.start));
      const end = Math.max(...ok.map((c) => c.start + c.length));
      // ordem de desenho: de baixo para cima (trilha mais baixa primeiro)
      const order = (c) => -p.tracks.findIndex((t) => t.id === c.trackId);
      const layers = ok.slice().sort((a, b) => order(a) - order(b) || a.start - b.start).map((c) => {
        const l = {
          id: MC.uid(), type: c.type, mediaId: c.mediaId || null, start: c.start - start, length: c.length,
          transform: MC.clone(c.transform), opacity: c.opacity == null ? 1 : c.opacity,
          anim: c.anim ? MC.clone(c.anim) : { in: { type: 'none', dur: 0.5 }, out: { type: 'none', dur: 0.5 } },
        };
        if (c.text) l.text = MC.clone(c.text);
        if (c.shape) l.shape = MC.clone(c.shape);
        return l;
      });
      const topText = p.tracks.find((t) => t.kind === 'text' && !t.locked && ok.some((c) => c.trackId === t.id));
      const ids = new Set(ok.map((c) => c.id));
      p.clips = p.clips.filter((c) => !ids.has(c.id));
      const track = topText && !MC.overlaps(topText.id, start, end) ? topText : MC.trackWithRoom(p, 'text', start, end - start);
      const n = p.clips.filter((c) => c.type === 'group').length + 1;
      const g = MC.makeClip('group', null, track.id, start, { length: end - start, layers, name: `Grupo ${n}`, design: { w: p.canvas.w, h: p.canvas.h } });
      p.clips.push(g);
      groupId = g.id;
      S.selection = new Set([g.id]);
    });
    MC.emit('selection');
    MC.toast('Grupo criado. Clique duas vezes nele para editar as camadas.');
    return groupId;
  };

  /** Desfaz o grupo: as camadas voltam para a timeline como clipes (Ctrl+Shift+G). */
  MC.ungroupSelected = () => {
    const groups = MC.selectedClips().filter((c) => c.type === 'group');
    if (!groups.length) { MC.toast('Selecione um grupo para desagrupar.'); return; }
    MC.edit((p) => {
      const Wd = p.canvas.w, Hd = p.canvas.h;
      const newSel = new Set();
      for (const g of groups) {
        const gm = MC.groupMatrix(g, Wd, Hd);
        const F = MC.groupFrame(g, Wd, Hd);
        p.clips = p.clips.filter((c) => c.id !== g.id);
        for (const l of g.layers || []) {
          const pt = MC.groupToCanvas(gm, F.ox + l.transform.x * F.w, F.oy + l.transform.y * F.h, Wd, Hd);
          const start = g.start + (l.start || 0);
          const type = l.type;
          const media = l.mediaId ? MC.mediaById(l.mediaId) : null;
          if (type === 'image' && !media) continue;
          const track = MC.trackWithRoom(p, type === 'image' ? 'video' : 'text', start, l.length);
          const c = MC.makeClip(type, media, track.id, start, { length: l.length });
          c.transform = Object.assign(MC.clone(l.transform), {
            x: pt.x / Wd, y: pt.y / Hd,
            scale: (l.transform.scale || 1) * gm.s,
            rotation: (l.transform.rotation || 0) + (g.transform.rotation || 0),
          });
          c.opacity = (l.opacity == null ? 1 : l.opacity) * (g.opacity == null ? 1 : g.opacity);
          if (l.text) c.text = MC.clone(l.text);
          if (l.shape) c.shape = MC.clone(l.shape);
          if (l.anim && c.anim) c.anim = MC.clone(l.anim);
          p.clips.push(c);
          newSel.add(c.id);
        }
      }
      S.selection = newSel;
    });
    MC.emit('selection');
  };

  MC.addTrackOfKind = (kind) => MC.edit((p) => MC.addTrack(p, kind));

  // ---------- redimensionar a área da timeline ----------
  const area = document.getElementById('timelineArea');
  const grip = document.getElementById('resizeTimeline');
  grip.addEventListener('dblclick', () => document.body.style.removeProperty('--tl-h'));
  grip.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    const startY = e.clientY, startH = area.getBoundingClientRect().height;
    grip.classList.add('drag');
    document.body.style.cursor = 'ns-resize';
    const move = (ev) => {
      const h = MC.clamp(startH - (ev.clientY - startY), 180, window.innerHeight - 320);
      document.body.style.setProperty('--tl-h', h + 'px');
    };
    const up = () => { grip.classList.remove('drag'); document.body.style.cursor = ''; window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });

  zoomInput.value = sliderFromZoom(S.zoom);
  MC.on('change', () => { render(); zoomInput.value = sliderFromZoom(S.zoom); });
  MC.on('selection', render);
  MC.on('project', render);
  MC.on('visuals', render);
  MC.on('time', updatePlayhead);
  new ResizeObserver(render).observe(scroll);
  render();
})();
