'use strict';
/* maincut — prévia em tempo real (canvas). Textos, formas e grupos: src/js/graphics.js.
   As contas de posição e tamanho são as mesmas da exportação (MCEngine.clipGeometry). */
(function () {
  const E = window.MCEngine;
  const canvas = document.getElementById('preview');
  const ctx = canvas.getContext('2d');
  const wrap = document.getElementById('previewWrap');
  const els = new Map(); // clip.id -> HTMLMediaElement
  const images = new Map(); // caminho do arquivo -> HTMLImageElement
  let W = 0, H = 0; // tamanho interno do canvas (pixels)
  let playStartWall = 0, playStartTime = 0;
  let needsDraw = true;

  // ---------- tamanho da prévia ----------
  function layout() {
    const cv = MC.state.project.canvas;
    const rw = wrap.clientWidth - 32, rh = wrap.clientHeight - 32;
    if (rw <= 0 || rh <= 0) return;
    const s = Math.min(rw / cv.w, rh / cv.h);
    const cssW = Math.floor(cv.w * s), cssH = Math.floor(cv.h * s);
    const q = MC.state.previewQuality || 1; // Total = 1, Metade = 0.5, Um quarto = 0.25
    const dpr = Math.min(window.devicePixelRatio || 1, 2) * q;
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    W = Math.max(2, Math.round(cssW * dpr)); H = Math.max(2, Math.round(cssH * dpr));
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    needsDraw = true;
  }
  new ResizeObserver(layout).observe(wrap);
  MC.setPreviewQuality = (q) => {
    MC.state.previewQuality = q;
    try { localStorage.setItem('mc.previewQuality', String(q)); } catch (_) {}
    layout();
  };
  MC.layoutPreview = layout;

  // ---------- medidor de áudio: o som da prévia passa por um analisador ----------
  let actx = null, master = null, anL = null, anR = null;
  const buf = new Float32Array(2048);
  function route(el) {
    if (!actx || el._routed) return;
    try {
      // cada elemento passa por um ganho próprio: o volume do <video>/<audio> para em 100%,
      // o ganho deixa a prévia ir até 400% como na exportação
      const g = actx.createGain();
      const node = actx.createMediaElementSource(el);
      node.connect(g);
      g.connect(master);
      el._gain = g; el._node = node; el._routed = true;
    } catch (_) { /* segue sem medidor */ }
  }
  /** Volume do elemento na prévia (0..4). Acima de 100% só com o ganho do áudio ligado. */
  /** Ganho que a prévia está aplicando no som do clipe (usado nos testes). */
  MC.previewGain = (clipId) => {
    const el = cleanEls.get(clipId) || els.get(clipId);
    return el ? (el._gain ? el._gain.gain.value : el.volume) : null;
  };
  function setGain(el, g) {
    if (el._gain) { el.volume = 1; if (Math.abs(el._gain.gain.value - g) > 1e-4) el._gain.gain.value = g; }
    else el.volume = MC.clamp(g, 0, 1);
  }
  function startAudioGraph() {
    if (actx) { if (actx.state === 'suspended') actx.resume().catch(() => {}); return; }
    try {
      actx = new AudioContext();
      master = actx.createGain();
      master.channelCount = 2; master.channelCountMode = 'explicit'; master.channelInterpretation = 'speakers';
      const split = actx.createChannelSplitter(2);
      anL = actx.createAnalyser(); anR = actx.createAnalyser();
      anL.fftSize = anR.fftSize = 2048;
      master.connect(actx.destination);
      master.connect(split);
      split.connect(anL, 0); split.connect(anR, 1);
      for (const el of els.values()) route(el);
      for (const el of cleanEls.values()) route(el);
    } catch (_) { actx = null; }
  }
  /** Pico de cada canal em dB (L, R). */
  MC.audioLevels = () => {
    if (!actx) return null;
    return [anL, anR].map((an) => {
      an.getFloatTimeDomainData(buf);
      let m = 0;
      for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > m) m = v; }
      return m > 1e-5 ? 20 * Math.log10(m) : -90;
    });
  };

  // ---------- elementos de mídia ----------
  /** Fecha o arquivo de um elemento e solta a memória dele. */
  function release(map, id) {
    const el = map.get(id);
    if (!el) return;
    el.pause();
    el.removeAttribute('src');
    el.load();
    if (el._gain) { el._node.disconnect(); el._gain.disconnect(); }
    map.delete(id);
  }
  const MAX_IDLE = 24; // elementos longe do cursor que ficam prontos
  /**
   * Cada clipe por onde o cursor passa abre o próprio <video>/<audio>. Num projeto com centenas de clipes
   * isso enche a memória: os mais antigos longe do cursor são fechados (e reabertos se o cursor voltar).
   */
  function dropFar(map) {
    if (map.size <= MAX_IDLE) return;
    const t = MC.state.time;
    const far = [...map.keys()].filter((id) => {
      const c = MC.clipById(id);
      return !c || t < c.start - 5 || t > c.start + c.length + 5;
    });
    for (const id of far.slice(0, Math.max(0, far.length - MAX_IDLE))) release(map, id);
  }
  /** Quantos elementos de mídia a prévia mantém abertos (usado nos testes). */
  MC.openMedia = () => els.size + cleanEls.size;

  // ---------- vídeo em reverso ----------
  // O navegador não toca vídeo para trás: a prévia usa uma cópia leve já invertida (engine/reverse.js),
  // feita com uma sobra de cada lado para aparar o clipe sem refazer. Até ela ficar pronta, os
  // quadros são buscados um a um no arquivo.
  const reversals = []; // { id, path, from, to, state: 'loading'|'ready'|'error', p, file }
  const REV_MARGIN = 2;
  let revSeq = 0, revHold = false, liveEdit = false;
  MC.on('change', (d) => { liveEdit = !!(d && d.live); });
  window.mc.on('reverse:progress', ({ id, p }) => {
    const e = reversals.find((x) => x.id === id);
    if (e) { e.p = p; MC.emit('reverse'); }
  });
  function reversalFor(clip, media) {
    const from = clip.inPoint || 0, to = MCTime.outPoint(clip);
    const fits = reversals.filter((e) => e.path === media.path && e.from <= from + 1e-3 && (e.to >= to - 1e-3 || e.to >= media.duration - 1e-3));
    let e = fits.find((x) => x.state === 'ready') || fits[0];
    if (e || revHold || liveEdit || MC.state.missing.has(media.id)) return e || null;
    e = { id: ++revSeq, path: media.path, from: Math.max(0, Math.floor(from - REV_MARGIN)), to: Math.min(media.duration, Math.ceil(to + REV_MARGIN)), state: 'loading', p: 0 };
    reversals.push(e);
    window.mc.reverseCopy({ id: e.id, file: media.path, source: MC.previewPath(media), from: e.from, to: e.to, alpha: !!media.alpha }, MC.state.path).then((r) => {
      if (!reversals.includes(e)) return;
      if (r.error) e.state = 'error';
      else Object.assign(e, { state: 'ready', p: 1, file: r.path, end: r.to });
      needsDraw = true;
      MC.emit('reverse');
    });
    return e;
  }
  /** Andamento da prévia de um clipe em reverso (pede a cópia, se ainda não foi pedida). */
  MC.reverseState = (clip) => reversalFor(clip, MC.mediaById(clip.mediaId)) || { state: 'loading', p: 0 };
  const forget = (keep) => { for (let i = reversals.length - 1; i >= 0; i--) if (!keep(reversals[i])) reversals.splice(i, 1); };
  /** Tenta de novo as cópias que falharam. */
  MC.retryReverse = () => forget((e) => e.state !== 'error');
  /** Para as cópias em andamento (ex.: ao abrir outro projeto). */
  MC.resetReverse = () => { window.mc.reverseCancel(); forget((e) => e.state === 'ready'); window.mc.smoothCancel(); forgetSmooth((e) => e.state === 'ready'); };
  /** Solta todas as cópias, para poderem ser apagadas; devolve a função que volta a permitir pedidos. */
  MC.dropReverse = () => {
    revHold = true;
    window.mc.reverseCancel(); forget(() => false);
    window.mc.smoothCancel(); forgetSmooth(() => false);
    return () => { revHold = false; needsDraw = true; };
  };

  // ---------- movimento suave (mesclagem de quadros e fluxo óptico) ----------
  // A prévia toca uma cópia do trecho já na velocidade do clipe (engine/smooth.js), com uma pequena
  // sobra de cada lado. Até ela ficar pronta, toca o vídeo com a velocidade mudada, sem suavizar.
  const smooths = []; // { id, path, from, to, speed, mode, fps, state: 'loading'|'ready'|'error', p, file }
  const SMOOTH_MARGIN = 0.5;
  let smoothSeq = 0;
  const forgetSmooth = (keep) => { for (let i = smooths.length - 1; i >= 0; i--) if (!keep(smooths[i])) smooths.splice(i, 1); };
  window.mc.on('smooth:progress', ({ id, p }) => {
    const e = smooths.find((x) => x.id === id);
    if (e) { e.p = p; MC.emit('smooth'); }
  });
  /** Trecho que a cópia do clipe precisa ter: do arquivo ou, no reverso, da cópia invertida `rev`. */
  function smoothWant(clip, media, rev) {
    const a = clip.inPoint || 0, b = MCTime.outPoint(clip);
    return {
      path: rev ? rev.file : media.path, from: rev ? Math.max(0, rev.end - b) : a, to: rev ? rev.end - a : b,
      speed: clip.speed, mode: MCTime.smoothing(clip), fps: MC.state.project.canvas.fps || 30, end: rev ? rev.end : media.duration,
    };
  }
  const smoothFits = (e, w) => e.path === w.path && e.speed === w.speed && e.mode === w.mode && e.fps === w.fps
    && e.from <= w.from + 1e-3 && (e.to >= w.to - 1e-3 || e.to >= w.end - 1e-3);
  /** Cópia invertida pronta que serve ao clipe, sem pedir uma nova. */
  const readyReversal = (clip, media) => reversals.find((e) => e.state === 'ready' && e.path === media.path && e.from <= (clip.inPoint || 0) + 1e-3 && (e.to >= MCTime.outPoint(clip) - 1e-3 || e.to >= media.duration - 1e-3));
  /** Para as cópias que nenhum clipe usa mais (a pessoa trocou a velocidade ou a opção no meio). */
  function dropUnusedSmooth() {
    const wants = MC.state.project.clips.filter((c) => MCTime.smoothing(c)).map((c) => {
      const m = MC.mediaById(c.mediaId), rev = m && MCTime.reversed(c) ? readyReversal(c, m) : null;
      return m && (rev || !MCTime.reversed(c)) ? smoothWant(c, m, rev) : null;
    }).filter(Boolean);
    forgetSmooth((e) => {
      if (e.state !== 'loading' || wants.some((w) => smoothFits(e, w))) return true;
      window.mc.smoothCancel(e.id);
      return false;
    });
  }
  MC.on('change', (d) => { if (!(d && d.live) && smooths.some((e) => e.state === 'loading')) dropUnusedSmooth(); });
  function smoothFor(clip, media, rev) {
    const w = smoothWant(clip, media, rev);
    const fits = smooths.filter((e) => smoothFits(e, w));
    let e = fits.find((x) => x.state === 'ready') || fits[0];
    if (e || revHold || liveEdit || MC.state.missing.has(media.id)) return e || null;
    // meio em meio segundo, para aparar um pouco o clipe sem refazer
    const from = Math.max(0, Math.floor((w.from - SMOOTH_MARGIN) * 2) / 2), to = Math.min(w.end, Math.ceil((w.to + SMOOTH_MARGIN) * 2) / 2);
    e = { ...w, from, to, id: ++smoothSeq, state: 'loading', p: 0 };
    smooths.push(e);
    window.mc.smoothCopy({ id: e.id, file: w.path, source: rev ? w.path : MC.previewPath(media), from, to, speed: w.speed, fps: w.fps, mode: w.mode, alpha: !!media.alpha }, MC.state.path).then((r) => {
      if (!smooths.includes(e)) return;
      if (r.cancelled) forgetSmooth((x) => x !== e);
      else if (r.error) e.state = 'error';
      else Object.assign(e, { state: 'ready', p: 1, file: r.path });
      needsDraw = true;
      MC.emit('smooth');
    });
    return e;
  }
  /** Andamento da prévia suave de um clipe (pede a cópia, se ainda não foi pedida). */
  MC.smoothState = (clip) => {
    const media = MC.mediaById(clip.mediaId);
    const rev = MCTime.reversed(clip) ? reversalFor(clip, media) : null;
    if (rev && rev.state === 'error') return { state: 'error', p: 0 };
    if (MCTime.reversed(clip) && !(rev && rev.state === 'ready')) return { state: 'loading', p: 0 };
    return smoothFor(clip, media, rev) || { state: 'loading', p: 0 };
  };
  /** Tenta de novo as cópias que falharam. */
  MC.retrySmooth = () => forgetSmooth((e) => e.state !== 'error');

  /**
   * Cópia preparada que a prévia toca no lugar do arquivo, ou null: { file, time(mt), rate }.
   * time leva um tempo do arquivo ao tempo da cópia; rate é a velocidade com que ela toca.
   */
  function preparedFor(clip, media) {
    const e = MCTime.reversed(clip) ? reversalFor(clip, media) : null;
    const rev = e && e.state === 'ready' ? e : null;
    if (MCTime.reversed(clip) && !rev) return null;
    const s = MCTime.smoothing(clip) ? smoothFor(clip, media, rev) : null;
    if (s && s.state === 'ready') return { file: s.file, time: (mt) => Math.max(0, ((rev ? rev.end - mt : mt) - s.from) / s.speed), rate: 1 };
    return rev ? { file: rev.file, time: (mt) => Math.max(0, rev.end - mt), rate: clip.speed || 1 } : null;
  }

  function elementFor(clip, media, copy) {
    let el = els.get(clip.id);
    // vídeo pesado toca o proxy (cópia leve) quando ele fica pronto; a exportação usa o original
    const file = copy ? copy.file : media.type === 'video' && MC.previewPath ? MC.previewPath(media) : media.path;
    if (el && el.dataset.src !== file) { release(els, clip.id); el = null; }
    if (!el) {
      el = document.createElement(media.type === 'audio' ? 'audio' : 'video');
      el.preload = 'auto';
      el.playsInline = true;
      el.src = MC.fileUrl(file);
      el.dataset.src = file;
      el.addEventListener('seeked', () => { needsDraw = true; });
      el.addEventListener('loadeddata', () => { needsDraw = true; });
      els.set(clip.id, el);
      dropFar(els);
      route(el);
    }
    return el;
  }
  function imageFor(media) {
    let img = images.get(media.path);
    if (!img) {
      img = new Image();
      img.onload = () => { needsDraw = true; };
      img.src = MC.fileUrl(media.path);
      images.set(media.path, img);
    }
    return img;
  }
  function cleanup() {
    const ids = new Set(MC.state.project.clips.map((c) => c.id));
    for (const map of [els, cleanEls]) {
      for (const id of [...map.keys()]) if (!ids.has(id)) release(map, id);
    }
  }

  function fadeGain(clip, local) {
    const a = clip.audio || {};
    let g = MCKeys.valueAt(clip, 'volume', local, a.volume == null ? 1 : a.volume);
    if (a.fadeIn > 0 && local < a.fadeIn) g *= local / a.fadeIn;
    if (a.fadeOut > 0 && local > clip.length - a.fadeOut) g *= Math.max(0, (clip.length - local) / a.fadeOut);
    return MC.clamp(g, 0, 4);
  }

  // ---------- áudio com redução de ruído na prévia ----------
  // O app gera (uma vez, em segundo plano) o áudio do arquivo já limpo, com os mesmos
  // filtros da exportação, e toca esse áudio no lugar do original.
  const clean = new Map(); // "caminho|nível" -> { state: 'loading'|'ready'|'error', file }
  const cleanEls = new Map(); // clip.id -> HTMLAudioElement do áudio limpo
  /** Efeitos de som do clipe que a prévia precisa processar (ruído, equalizador, tom, inverter). */
  function soundFx(clip) {
    const a = clip.audio || {};
    const level = E.noiseLevel(a);
    const eq = a.eq || {};
    const voice = a.voice === 'remove' || a.voice === 'isolate' ? a.voice : '';
    const fx = { noise: level || '', eq: { bass: eq.bass || 0, mid: eq.mid || 0, treble: eq.treble || 0 }, pitch: a.pitch || 0, reverse: !!a.reverse, voice };
    const any = fx.noise || fx.eq.bass || fx.eq.mid || fx.eq.treble || fx.pitch || fx.reverse || fx.voice;
    return any ? fx : null;
  }
  MC.soundFx = soundFx;
  /** Estado do áudio processado da prévia para um clipe: null, 'loading', 'ready' ou 'error'. */
  MC.audioFxState = (clip) => {
    const fx = soundFx(clip);
    const media = clip.mediaId && MC.mediaById(clip.mediaId);
    if (!fx || !media) return null;
    const e = clean.get(media.path + '|' + JSON.stringify(fx));
    return e ? e.state : 'loading';
  };
  // progresso da separação de voz (por arquivo)
  MC.sepProgress = {};
  window.mc.on('separate:progress', ({ file, p }) => { MC.sepProgress[file] = p; MC.emit('cleanaudio'); });
  function processedFileFor(media, fx) {
    const key = media.path + '|' + JSON.stringify(fx);
    let e = clean.get(key);
    if (!e) {
      e = { state: 'loading', file: null };
      clean.set(key, e);
      MC.emit('cleanaudio');
      window.mc.processedAudio(media.path, fx, media.duration)
        .then((file) => { e.state = 'ready'; e.file = file; })
        .catch(() => { e.state = 'error'; })
        .finally(() => { MC.emit('cleanaudio'); needsDraw = true; });
    }
    return e.state === 'ready' ? e.file : null;
  }
  function cleanElementFor(clip, file) {
    let el = cleanEls.get(clip.id);
    if (el && el.dataset.src !== file) { release(cleanEls, clip.id); el = null; }
    if (!el) {
      el = document.createElement('audio');
      el.preload = 'auto';
      el.src = MC.fileUrl(file);
      el.dataset.src = file;
      cleanEls.set(clip.id, el);
      dropFar(cleanEls);
      route(el);
    }
    return el;
  }

  /** Leva um elemento de mídia ao ponto certo (tocando ou parado). */
  function drive(el, clip, active, src, playing, startAt, rate) {
    const first = startAt == null ? clip.inPoint || 0 : startAt;
    if (!active) { // pré-carrega o próximo clipe parado no primeiro quadro
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - first) > 0.05 && el.readyState >= 1 && !el.seeking) el.currentTime = first;
      return;
    }
    if (playing) {
      const pr = (rate || clip.speed || 1) * Math.max(0.0625, MC.state.rate || 1);
      if (el.playbackRate !== pr) el.playbackRate = pr;
      if (Math.abs(el.currentTime - src) > 0.3 && !el.seeking) el.currentTime = src;
      if (el.paused) el.play().catch(() => {});
    } else {
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - src) > 0.02 && el.readyState >= 1 && !el.seeking) el.currentTime = src;
    }
  }

  /** Mantém cada elemento de mídia no ponto certo. */
  function syncMedia(t) {
    const p = MC.state.project;
    // para trás os elementos ficam parados e só acompanham o cursor (o navegador não toca ao contrário)
    const playing = MC.state.playing && (MC.state.rate || 1) > 0;
    const tplan = MCTrans.plan(p);
    for (const clip of p.clips) {
      if (clip.type !== 'video' && clip.type !== 'audio') continue;
      const media = MC.mediaById(clip.mediaId);
      if (!media || MC.state.missing.has(media.id)) continue;
      const track = MC.trackById(clip.trackId);
      const active = t >= clip.start && t < clip.start + clip.length;
      const back = clip.type === 'video' && MCTime.reversed(clip);
      // cópia pronta, invertida ou com movimento suave (toca normalmente); sem ela, `back` busca os quadros no arquivo
      const near = t >= clip.start - 1.5 && t < clip.start + clip.length + 1.5;
      const copy = clip.type === 'video' && near ? preparedFor(clip, media) : null;
      const post = (tplan[clip.id] && tplan[clip.id].post) || 0;
      if (post && t >= clip.start + clip.length && t < clip.start + clip.length + post) {
        // transição: o vídeo que sai fica parado no último quadro
        const el = elementFor(clip, media, copy);
        el.muted = true;
        const end = MCTime.at(clip, clip.length);
        const last = copy ? copy.time(end) - 1 / 30 : back ? end : end - 1 / 30;
        drive(el, clip, false, last, false, last);
        continue;
      }
      if (!active && !(t >= clip.start - 1.5 && t < clip.start)) {
        const el = els.get(clip.id); if (el && !el.paused) el.pause();
        const ce = cleanEls.get(clip.id); if (ce && !ce.paused) ce.pause();
        continue;
      }
      const local = Math.max(0, t - clip.start);
      const src = (clip.inPoint || 0) + local * (clip.speed || 1);
      const silent = !media.hasAudio || (clip.audio && clip.audio.muted) || (track && track.muted);
      const fx = !silent && soundFx(clip);
      const fxFile = fx ? processedFileFor(media, fx) : null;
      // a imagem vem de uma cópia sem som (ou, no reverso, aos saltos): o som toca à parte
      const cleanFile = fxFile || ((back || copy) && !silent ? media.path : null);
      const gain = fadeGain(clip, local);

      // vídeo (ou o áudio original enquanto o limpo não fica pronto)
      if (clip.type === 'video' || !cleanFile) {
        const el = elementFor(clip, media, copy);
        el.muted = !!silent || !!cleanFile || !active;
        setGain(el, gain);
        if (copy) drive(el, clip, active, copy.time(MCTime.at(clip, local)), playing, copy.time(MCTime.at(clip, 0)), copy.rate);
        else if (back) {
          const frame = (mt) => Math.max(clip.inPoint || 0, mt - 1 / 30); // o quadro que termina em mt
          drive(el, clip, active, frame(MCTime.at(clip, local)), false, frame(MCTime.outPoint(clip)));
        } else drive(el, clip, active, src, playing);
      } else {
        const el = els.get(clip.id); if (el && !el.paused) el.pause();
      }
      const ce = cleanEls.get(clip.id);
      if (cleanFile) {
        const a = cleanElementFor(clip, cleanFile);
        a.muted = !active;
        setGain(a, gain);
        if (fxFile && fx.reverse) {
          // o arquivo processado está invertido por inteiro: o trecho do clipe fica espelhado
          const span = clip.length * (clip.speed || 1);
          const rStart = Math.max(0, (media.duration || 0) - (clip.inPoint || 0) - span);
          drive(a, clip, active, rStart + local * (clip.speed || 1), playing, rStart);
        } else drive(a, clip, active, src, playing);
      } else if (ce && !ce.paused) ce.pause();
    }
  }

  function filterFor(clip) {
    const a = clip.adjust || {};
    const parts = [];
    if (a.brightness) parts.push(`brightness(${(1 + (a.brightness / 100) * 0.6).toFixed(3)})`);
    if (a.contrast) parts.push(`contrast(${(1 + a.contrast / 100).toFixed(3)})`);
    if (a.saturation) parts.push(`saturate(${(1 + a.saturation / 100).toFixed(3)})`);
    if (a.blur > 0) parts.push(`blur(${((a.blur * H) / E.REF_H).toFixed(2)}px)`);
    return parts.length ? parts.join(' ') : 'none';
  }

  function sourceOf(clip, media) {
    if (media.type === 'image') {
      const img = imageFor(media);
      return img.complete && img.naturalWidth ? { el: img, w: img.naturalWidth, h: img.naturalHeight } : null;
    }
    const el = els.get(clip.id);
    if (!el || el.readyState < 2 || !el.videoWidth) return null;
    return { el, w: el.videoWidth, h: el.videoHeight };
  }

  const geoms = new Map(); // clip.id -> última geometria desenhada (para áreas e conta-gotas)
  const areaBuf = document.createElement('canvas');

  /** Cor da transição (para preto / para branco) por cima de uma área já desenhada. */
  function colorOver(mo, x, y, w, h) {
    if (!mo || !mo.color || mo.color.amt <= 0.001) return;
    ctx.save();
    ctx.filter = 'none';
    ctx.globalAlpha *= mo.color.amt;
    ctx.fillStyle = mo.color.hex;
    ctx.fillRect(x, y, w, h);
    ctx.restore();
  }

  /** Área na posição do instante atual (se ela segue o objeto, pelo caminho gravado). */
  function areaNow(clip, ar) {
    if (!ar.track || !ar.track.kf || !window.MCAreas) return ar;
    const mt = MCTime.at(clip, MC.state.time - clip.start);
    const p = window.MCAreas.areaPos(ar, mt);
    return Object.assign({}, ar, { x: p.x, y: p.y });
  }
  MC.areaNow = areaNow;

  function drawVisual(clip0, media, bgBlur, mo) {
    const src = sourceOf(clip0, media);
    // com keyframes: geometria na escala de referência; o movimento (mo) leva aos valores do instante
    const clip = MCKeys.base(clip0);
    if (!src) return;
    const crop = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
    const sx = crop.l * src.w, sy = crop.t * src.h;
    const sw = Math.max(1, src.w * (1 - crop.l - crop.r)), sh = Math.max(1, src.h * (1 - crop.t - crop.b));
    const tr = clip.transform;
    if (mo && mo.alpha <= 0.001) return E.clipGeometry(clip, { width: src.w, height: src.h }, W, H);
    if (bgBlur) {
      const s = Math.max(W / sw, H / sh);
      ctx.save();
      if (mo) {
        ctx.globalAlpha *= mo.alpha;
        ctx.translate(mo.tdx * W, mo.tdy * H); // o fundo segue a transição, não os keyframes
        if (mo.wipe < 1) { ctx.beginPath(); ctx.rect(0, 0, W * mo.wipe, H); ctx.clip(); }
      }
      ctx.save();
      ctx.filter = `blur(${Math.round(H / 30)}px)`;
      ctx.drawImage(src.el, sx, sy, sw, sh, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s);
      ctx.restore();
      colorOver(mo, 0, 0, W, H);
      ctx.restore();
    }
    const g = E.clipGeometry(clip, { width: src.w, height: src.h }, W, H);
    // áreas e conta-gotas usam a posição do instante (com os keyframes)
    const ge = clip0 === clip ? g : E.clipGeometry(MCKeys.effective(clip0, MC.state.time - clip0.start), { width: src.w, height: src.h }, W, H);
    geoms.set(clip.id, { g: ge, src, sx, sy, sw, sh });

    // efeitos de cor pelo WebGL (mesmas contas da exportação); sem WebGL, cai no filtro do CSS
    let img = src.el, ix = sx, iy = sy, iw = sw, ih = sh;
    let cssFilter = filterFor(clip);
    if (window.MCFX && window.MCFX.hasEffects(clip.adjust)) {
      const ow = Math.min(sw, Math.max(2, g.w)), oh = Math.min(sh, Math.max(2, g.h));
      const out = window.MCFX.process(src.el, src.w, src.h, sx, sy, sw, sh, ow, oh, clip.adjust);
      if (out) {
        img = out; ix = 0; iy = 0; iw = out.width; ih = out.height;
        if ((clip.areas || []).length) {
          // copia o resultado para um canvas 2D: o desfoque das áreas lê dessa cópia
          if (areaBuf.width !== iw || areaBuf.height !== ih) { areaBuf.width = iw; areaBuf.height = ih; }
          const bctx = areaBuf.getContext('2d');
          bctx.clearRect(0, 0, iw, ih);
          bctx.drawImage(out, 0, 0);
          img = areaBuf;
        }
        const blur = (clip.adjust && clip.adjust.blur) || 0;
        cssFilter = blur > 0 ? `blur(${((blur * H) / E.REF_H).toFixed(2)}px)` : 'none';
      }
    }
    const fx = tr.flipH ? -1 : 1, fy = tr.flipV ? -1 : 1;
    ctx.save();
    ctx.globalAlpha = (clip.opacity == null ? 1 : clip.opacity) * (mo ? mo.alpha : 1);
    ctx.filter = cssFilter;
    ctx.translate(g.cx + (mo ? mo.dx * W : 0), g.cy + (mo ? mo.dy * H : 0));
    if (mo && mo.scale !== 1) ctx.scale(mo.scale, mo.scale);
    if (mo && mo.wipe < 1) {
      // cortina: revela da esquerda para a direita (caixa já girada, como na exportação)
      const bw = Math.abs(g.w * Math.cos(g.rad)) + Math.abs(g.h * Math.sin(g.rad));
      const bh = Math.abs(g.w * Math.sin(g.rad)) + Math.abs(g.h * Math.cos(g.rad));
      ctx.beginPath(); ctx.rect(-bw / 2, -bh / 2, bw * mo.wipe, bh); ctx.clip();
    }
    ctx.rotate(g.rad);
    ctx.save();
    ctx.scale(fx, fy);
    ctx.drawImage(img, ix, iy, iw, ih, -g.w / 2, -g.h / 2, g.w, g.h);
    if (mo && mo.blur > 0.001) {
      // zoom com desfoque: mistura uma cópia desfocada (mesmo peso da exportação)
      ctx.save();
      ctx.globalAlpha *= mo.blur;
      ctx.filter = `blur(${(H / 40).toFixed(1)}px)`;
      ctx.drawImage(img, ix, iy, iw, ih, -g.w / 2, -g.h / 2, g.w, g.h);
      ctx.restore();
    }
    ctx.restore();
    colorOver(mo, -g.w / 2, -g.h / 2, g.w, g.h);
    // áreas de desfoque e de logotipo (coordenadas no quadro já espelhado)
    for (const ar0 of clip.areas || []) {
      const ar = areaNow(clip, ar0);
      const rx = -g.w / 2 + ar.x * g.w, ry = -g.h / 2 + ar.y * g.h, rw = ar.w * g.w, rh = ar.h * g.h;
      const strength = ar.type === 'logo' ? 100 : ar.strength == null ? 50 : ar.strength;
      // mesmo desfoque da exportação (sigma no tamanho do arquivo), convertido para o tamanho na tela
      const px = Math.max(2, (strength / 100) * 60 * (g.h / E.REF_H));
      ctx.save();
      ctx.beginPath();
      ctx.rect(rx, ry, rw, rh);
      ctx.clip();
      ctx.filter = `blur(${px.toFixed(1)}px)`;
      ctx.scale(fx, fy);
      ctx.drawImage(img, ix, iy, iw, ih, -g.w / 2, -g.h / 2, g.w, g.h);
      ctx.restore();
    }
    ctx.restore();
    return g;
  }

  // ---------- edição de áreas e conta-gotas ----------
  /** Ponto do canvas -> coordenadas 0..1 no quadro do clipe (já espelhado). */
  function clipLocal(pt, clipId) {
    const info = geoms.get(clipId);
    if (!info) return null;
    const { g } = info;
    const dx = pt.x - g.cx, dy = pt.y - g.cy, c = Math.cos(-g.rad), s = Math.sin(-g.rad);
    const lx = dx * c - dy * s, ly = dx * s + dy * c;
    return { u: lx / g.w + 0.5, v: ly / g.h + 0.5, info };
  }
  MC.clipLocal = clipLocal;

  function drawAreaOverlay() {
    const id = MC.state.areaEdit;
    if (!id || MC.state.playing) return;
    const clip = MC.clipById(id);
    const info = geoms.get(id);
    if (!clip || !info || !(clip.areas || []).length) return;
    const { g } = info;
    ctx.save();
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.rad);
    const lw = Math.max(1.5, W / 700), hs = Math.max(8, W / 110);
    (clip.areas || []).forEach((ar0) => {
      const ar = areaNow(clip, ar0);
      const rx = -g.w / 2 + ar.x * g.w, ry = -g.h / 2 + ar.y * g.h, rw = ar.w * g.w, rh = ar.h * g.h;
      const sel = MC.state.areaSel === ar.id;
      ctx.setLineDash(sel ? [] : [6, 4]);
      ctx.lineWidth = lw;
      ctx.strokeStyle = ar.type === 'logo' ? '#ffd33d' : '#5bd1ff';
      ctx.strokeRect(rx, ry, rw, rh);
      ctx.setLineDash([]);
      ctx.font = `600 ${Math.max(11, W / 90)}px "Segoe UI", sans-serif`;
      ctx.fillStyle = ctx.strokeStyle;
      ctx.fillText(ar.type === 'logo' ? 'Remover logo' : ar.track ? 'Desfocar (segue o objeto)' : 'Desfocar', rx + 4, ry - 6);
      if (sel) { ctx.fillStyle = '#fff'; ctx.fillRect(rx + rw - hs / 2, ry + rh - hs / 2, hs, hs); }
    });
    ctx.restore();
  }

  /** Clique na prévia enquanto edita áreas: mover / redimensionar a área. Retorna true se tratou. */
  function areaPointerDown(e, pt) {
    const id = MC.state.areaEdit;
    const clip = id && MC.clipById(id);
    if (!clip || !(clip.areas || []).length) return false;
    const loc = clipLocal(pt, id);
    if (!loc) return false;
    const { g } = loc.info;
    const tol = Math.max(10, W / 80) / g.w, tolV = Math.max(10, W / 80) / g.h;
    let hit = null, mode = 'move';
    for (const ar0 of clip.areas.slice().reverse()) {
      const ar = areaNow(clip, ar0);
      if (Math.abs(loc.u - (ar.x + ar.w)) < tol && Math.abs(loc.v - (ar.y + ar.h)) < tolV) { hit = ar0; mode = 'size'; break; }
      if (loc.u >= ar.x && loc.u <= ar.x + ar.w && loc.v >= ar.y && loc.v <= ar.y + ar.h) { hit = ar0; break; }
    }
    if (!hit) return false;
    MC.state.areaSel = hit.id;
    MC.emit('areasel');
    const now = areaNow(clip, hit);
    // área que segue o objeto: mover desloca o caminho inteiro
    const kf0 = hit.track && hit.track.kf ? hit.track.kf.map((k) => k.slice()) : null;
    const o = { x: now.x, y: now.y, w: hit.w, h: hit.h, u: loc.u, v: loc.v };
    canvas.setPointerCapture(e.pointerId);
    const move = (ev) => {
      const q = clipLocal(toCanvas(ev), id);
      if (!q) return;
      MC.live(() => {
        if (mode === 'move') {
          const nx = MC.clamp(o.x + q.u - o.u, 0, 1 - hit.w), ny = MC.clamp(o.y + q.v - o.v, 0, 1 - hit.h);
          if (kf0) hit.track.kf = kf0.map((k) => [k[0], k[1] + nx - o.x, k[2] + ny - o.y]);
          hit.x = nx;
          hit.y = ny;
        } else {
          hit.w = MC.clamp(o.w + q.u - o.u, 0.02, 1 - hit.x);
          hit.h = MC.clamp(o.h + q.v - o.v, 0.02, 1 - hit.y);
        }
      });
    };
    const up = () => { canvas.removeEventListener('pointermove', move); canvas.removeEventListener('pointerup', up); MC.endEdit(); };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    return true;
  }

  /** Conta-gotas: lê a cor original do vídeo no ponto clicado (média de 5x5 pixels). */
  const pickCanvas = document.createElement('canvas');
  pickCanvas.width = 5; pickCanvas.height = 5;
  function pickColor(pt) {
    const pk = MC.state.picker;
    if (!pk) return false;
    const loc = clipLocal(pt, pk.clipId);
    MC.state.picker = null;
    canvas.style.cursor = '';
    if (!loc || loc.u < 0 || loc.u > 1 || loc.v < 0 || loc.v > 1) { MC.toast('Clique dentro do vídeo selecionado.'); MC.emit('picker'); return true; }
    const clip = MC.clipById(pk.clipId);
    const { src, sx, sy, sw, sh } = loc.info;
    let u = loc.u, v = loc.v;
    if (clip.transform.flipH) u = 1 - u;
    if (clip.transform.flipV) v = 1 - v;
    const x = sx + u * sw, y = sy + v * sh;
    try {
      const c = pickCanvas.getContext('2d', { willReadFrequently: true });
      c.clearRect(0, 0, 5, 5);
      c.drawImage(src.el, x - 2, y - 2, 5, 5, 0, 0, 5, 5);
      const d = c.getImageData(0, 0, 5, 5).data;
      let r = 0, gg = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) { r += d[i]; gg += d[i + 1]; b += d[i + 2]; }
      const n = d.length / 4;
      pk.cb([r / n / 255, gg / n / 255, b / n / 255]);
    } catch (err) {
      MC.toast('Não foi possível ler a cor desse ponto.');
    }
    MC.emit('picker');
    return true;
  }
  /** Estatísticas do quadro atual de um clipe (para a correção automática). */
  const anaCanvas = document.createElement('canvas');
  anaCanvas.width = 96; anaCanvas.height = 54;
  MC.analyzeFrame = (clipId) => {
    const info = geoms.get(clipId);
    const clip = MC.clipById(clipId);
    if (!info || !clip || MC.state.time < clip.start || MC.state.time >= clip.start + clip.length) return null;
    try {
      const c = anaCanvas.getContext('2d', { willReadFrequently: true });
      c.drawImage(info.src.el, info.sx, info.sy, info.sw, info.sh, 0, 0, 96, 54);
      const d = c.getImageData(0, 0, 96, 54).data;
      const lum = [];
      let r = 0, g = 0, b = 0;
      for (let i = 0; i < d.length; i += 4) {
        r += d[i]; g += d[i + 1]; b += d[i + 2];
        lum.push((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255);
      }
      lum.sort((x, y) => x - y);
      const n = lum.length;
      return { lo: lum[Math.floor(n * 0.01)], hi: lum[Math.floor(n * 0.99)], r: r / n / 255, g: g / n / 255, b: b / n / 255 };
    } catch (_) { return null; }
  };

  MC.startPicker = (clipId, cb) => {
    MC.pause();
    MC.state.picker = { clipId, cb };
    canvas.style.cursor = 'crosshair';
    MC.toast('Clique na prévia sobre a cor desejada.');
    MC.emit('picker');
  };

  /** Retângulo (no canvas) do clipe selecionado, para a moldura de seleção e arrastar. */
  let selBox = null;
  /**
   * Os vídeos ativos já estão com o quadro certo? Enquanto um vídeo busca o quadro
   * (depois de pausar, pular ou dividir), não limpamos a tela: fica o último quadro
   * desenhado em vez de um quadro preto. Depois de 600 ms desenha de qualquer jeito.
   */
  let waitingSince = 0;
  function framesReady(t) {
    const p = MC.state.project;
    for (const clip of p.clips) {
      if (clip.type !== 'video' || t < clip.start || t >= clip.start + clip.length) continue;
      const track = MC.trackById(clip.trackId);
      if (!track || track.hidden) continue;
      const media = MC.mediaById(clip.mediaId);
      if (!media || MC.state.missing.has(media.id)) continue;
      const el = els.get(clip.id);
      if (!el || el.readyState < 2 || el.seeking) return false;
    }
    return true;
  }

  function draw() {
    const p = MC.state.project, t = MC.state.time;
    if (!framesReady(t)) {
      const now = performance.now();
      if (!waitingSince) waitingSince = now;
      if (now - waitingSince < 600) return false;
    }
    waitingSince = 0;
    ctx.save();
    ctx.fillStyle = p.canvas.bg || '#000';
    ctx.fillRect(0, 0, W, H);
    const lowestVideo = p.tracks.filter((tr) => tr.kind === 'video').slice(-1)[0];
    const visualTracks = p.tracks.filter((tr) => tr.kind !== 'audio').slice().reverse();
    const tplan = MCTrans.plan(p);
    selBox = null;
    for (const track of visualTracks) {
      if (track.hidden) continue;
      for (const clip of MC.clipsOn(track.id)) {
        const ext = tplan[clip.id] || { pre: 0, post: 0 };
        if (t < clip.start - ext.pre || t >= clip.start + clip.length + ext.post) continue;
        let box = null;
        if (MC.isGraphic(clip.type)) {
          if (t < clip.start || t >= clip.start + clip.length) continue;
          box = MC.drawGraphic(ctx, clip, W, H, t - clip.start);
        } else {
          const media = MC.mediaById(clip.mediaId);
          if (!media || MC.state.missing.has(media.id)) continue;
          const m = MCTrans.motion(clip, tplan);
          const mo = MCTrans.hasMotion(m) ? MCTrans.motionAt(m, t) : null;
          box = drawVisual(clip, media, p.canvas.bgBlur && lowestVideo && track.id === lowestVideo.id, mo);
          if (box && MCKeys.hasVisual(clip)) box = boxOf(clip); // a moldura acompanha os keyframes
          if (t < clip.start || t >= clip.start + clip.length) box = null; // fora do clipe: não seleciona
        }
        if (box && MC.state.selection.size === 1 && MC.state.selection.has(clip.id)) {
          selBox = { ...box, clipId: clip.id };
          // editando um grupo: a moldura fica na camada escolhida
          const ge = MC.state.groupEdit;
          if (ge && ge.clipId === clip.id && ge.layerId) {
            const layer = (clip.layers || []).find((l) => l.id === ge.layerId);
            if (layer) selBox = { ...MC.layerBox(ctx, clip, layer, W, H), clipId: clip.id, layerId: layer.id };
          }
        }
      }
    }
    if (selBox && !MC.state.playing) {
      ctx.save();
      ctx.translate(selBox.cx, selBox.cy);
      ctx.rotate(selBox.rad || 0);
      ctx.strokeStyle = '#1f6fe0';
      ctx.lineWidth = Math.max(1.5, W / 700);
      ctx.strokeRect(-selBox.w / 2, -selBox.h / 2, selBox.w, selBox.h);
      const hs = Math.max(8, W / 110);
      ctx.fillStyle = '#fff';
      for (const [x, y] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) ctx.fillRect((x * selBox.w) / 2 - hs / 2, (y * selBox.h) / 2 - hs / 2, hs, hs);
      // texto: alças nas laterais, em cima e embaixo definem a largura e a altura da caixa
      if (boxHandlesFor(selBox)) {
        ctx.strokeStyle = '#1f6fe0';
        ctx.lineWidth = Math.max(1, W / 900);
        for (const [x, y] of SIDE_HANDLES) {
          const hw = x ? hs * 0.6 : hs * 1.6, hh = x ? hs * 1.6 : hs * 0.6;
          const px = (x * selBox.w) / 2 - hw / 2, py = (y * selBox.h) / 2 - hh / 2;
          ctx.fillRect(px, py, hw, hh);
          ctx.strokeRect(px, py, hw, hh);
        }
      }
      ctx.restore();
    }
    drawAreaOverlay();
    drawGuides();
    ctx.restore();
    document.getElementById('previewEmpty').style.display = p.clips.length ? 'none' : '';
    return true;
  }

  // ---------- reprodução ----------
  function tick() {
    if (MC.state.playing) {
      const now = performance.now();
      let t = playStartTime + (MC.state.rate || 1) * (now - playStartWall) / 1000;
      const end = MC.duration();
      if (t >= end) { t = end; MC.pause(); }
      if (t <= 0 && MC.state.rate < 0) { t = 0; MC.pause(); }
      MC.state.time = t;
      MC.emit('time');
      needsDraw = true;
    }
    syncMedia(MC.state.time);
    if (needsDraw || MC.state.playing) { if (draw() !== false) needsDraw = false; }
    requestAnimationFrame(tick);
  }

  MC.play = (rate) => {
    if (MC.state.playing) return;
    startAudioGraph();
    MC.state.rate = rate || 1;
    if (MC.state.rate > 0 && MC.state.time >= MC.duration() - 0.01) MC.state.time = 0;
    if (MC.state.rate < 0 && MC.state.time <= 0.01) { MC.state.rate = 1; return; }
    MC.state.playing = true;
    playStartWall = performance.now();
    playStartTime = MC.state.time;
    MC.emit('playstate');
  };
  MC.pause = () => {
    if (!MC.state.playing) return;
    MC.state.playing = false;
    // para no quadro que o vídeo realmente está mostrando, para não precisar buscar outro
    const t = MC.state.time;
    const top = MC.state.project.tracks.filter((tr) => tr.kind === 'video' && !tr.hidden);
    for (const track of top) {
      const clip = MC.clipsOn(track.id).find((c) => c.type === 'video' && t >= c.start && t < c.start + c.length);
      const el = clip && els.get(clip.id);
      const back = clip && MCTime.reversed(clip);
      const p = clip && el && preparedFor(clip, MC.mediaById(clip.mediaId));
      const copy = p && p.file === el.dataset.src ? p : null;
      if (back && !copy) break; // quadros aos saltos: o cursor já está no lugar certo
      if (el && el.readyState >= 2 && !el.seeking) {
        const from = copy ? copy.time(MCTime.at(clip, 0)) : clip.inPoint || 0;
        const real = clip.start + (el.currentTime - from) / (copy ? copy.rate : clip.speed || 1);
        if (Math.abs(real - t) < 0.5) { MC.state.time = MC.clamp(real, clip.start, clip.start + clip.length - 0.001); MC.emit('time'); }
        break;
      }
    }
    for (const el of els.values()) el.pause();
    for (const el of cleanEls.values()) el.pause();
    needsDraw = true;
    MC.emit('playstate');
  };
  MC.togglePlay = () => (MC.state.playing ? MC.pause() : MC.play());

  // ---------- J / L: velocidade da reprodução ----------
  // Cada toque sobe (L) ou desce (J) um degrau. Abaixo de 0,5x a reprodução passa a ser para trás.
  const RATES = [-3, -2, -1, -0.5, 0.5, 1, 2, 3];
  MC.RATES = RATES;
  MC.setRate = (r) => {
    if (MC.state.playing) { playStartTime = MC.state.time; playStartWall = performance.now(); }
    MC.state.rate = r;
    if (r < 0 && MC.state.time <= 0.01) { MC.pause(); return; }
    MC.emit('playstate');
  };
  MC.shuttle = (dir) => {
    if (!MC.state.playing) {
      if (dir < 0 && MC.state.time <= 0.01) return;
      MC.play(dir > 0 ? 1 : -1);
      return;
    }
    const cur = MC.state.rate || 1;
    let i = RATES.indexOf(cur);
    if (i < 0) i = RATES.findIndex((r) => r > cur) - (dir > 0 ? 1 : 0);
    MC.setRate(RATES[MC.clamp(i + dir, 0, RATES.length - 1)]);
  };
  MC.seek = (t) => {
    MC.state.time = MC.clamp(t, 0, Math.max(0, MC.duration()));
    if (MC.state.playing) { playStartWall = performance.now(); playStartTime = MC.state.time; }
    needsDraw = true;
    MC.emit('time');
  };
  MC.redraw = () => { needsDraw = true; };

  MC.on('change', () => { needsDraw = true; cleanup(); });
  MC.on('project', () => { layout(); cleanup(); });
  MC.on('proxy', () => { needsDraw = true; });

  // ---------- caixa do texto (largura e altura com quebra de linha) ----------
  const SIDE_HANDLES = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  /** O clipe da moldura é um texto solto (fora da edição de grupo)? */
  function boxHandlesFor(box) {
    if (!box || box.layerId) return null;
    const clip = MC.clipById(box.clipId);
    return clip && clip.type === 'text' && !clip.subtitle ? clip : null;
  }
  /** Alça lateral sob o ponto: [sx, sy] (sx = ±1 largura, sy = ±1 altura) ou null. */
  function sideHandleAt(pt, box) {
    if (!boxHandlesFor(box)) return null;
    const l = local(pt, box), hs = Math.max(12, W / 70);
    const ex = Math.abs(Math.abs(l.x) - box.w / 2), ey = Math.abs(Math.abs(l.y) - box.h / 2);
    const corner = Math.hypot(ex, ey); // distância até o canto mais perto (lá fica a escala)
    const cand = [];
    // a faixa da alça fica quase toda do lado de fora: clicar dentro de um texto baixinho ainda move
    if (ex < hs && Math.abs(l.x) > box.w / 2 - hs / 3 && Math.abs(l.y) <= box.h / 2 + hs) cand.push({ d: Math.hypot(ex, l.y), side: [Math.sign(l.x) || 1, 0] });
    if (ey < hs && Math.abs(l.y) > box.h / 2 - hs / 3 && Math.abs(l.x) <= box.w / 2 + hs) cand.push({ d: Math.hypot(l.x, ey), side: [0, Math.sign(l.y) || 1] });
    if (!cand.length) return null;
    cand.sort((p, q) => p.d - q.d);
    // caixa baixinha: vale a alça mais perto do ponto (canto ou meio da borda)
    if (corner < hs && corner <= cand[0].d) return null;
    return cand[0].side;
  }
  /**
   * Arrasta uma alça lateral do texto: muda text.boxW / text.boxH (pixels da referência de 1080,
   * antes da escala) e mantém parada a borda oposta.
   */
  function startBoxResize(e, pt, clip, side) {
    MC.pause();
    canvas.setPointerCapture(e.pointerId);
    const b0 = boxOf(clip);
    const sc = MC.propValue(clip, 'scale') || 1;
    const k = H / 1080 * sc; // pixels da tela por unidade da caixa
    const rad = b0.rad || 0, cs = Math.cos(rad), sn = Math.sin(rad);
    const [sx, sy] = side;
    // borda que fica parada (centro dela, na tela)
    const fixed = { x: b0.cx - (sx * cs - sy * sn) * (sx ? b0.w : b0.h) / 2, y: b0.cy - (sx * sn + sy * cs) * (sx ? b0.w : b0.h) / 2 };
    const minW = Math.max(20, clip.text.size * 0.8);
    const move = (ev) => {
      const q = toCanvas(ev), l = local(q, b0), l0 = local(pt, b0);
      MC.live(() => {
        if (sx) {
          const w = MC.clamp(b0.w + sx * (l.x - l0.x), minW * k, W * 4);
          clip.text.boxW = Math.ceil((w / k) * 10) / 10;
        } else {
          if (!(clip.text.boxW > 0)) clip.text.boxW = Math.ceil((b0.w / k) * 10) / 10; // altura só faz sentido com a largura presa
          const h = Math.max(1, b0.h + sy * (l.y - l0.y));
          clip.text.boxH = Math.round((h / k) * 10) / 10;
        }
        // reposiciona: a borda oposta continua no mesmo lugar
        const b = boxOf(clip);
        const half = (sx ? b.w : b.h) / 2;
        const cx = fixed.x + (sx * cs - sy * sn) * half, cy = fixed.y + (sx * sn + sy * cs) * half;
        MC.setProp(clip, 'x', MC.propValue(clip, 'x') + (cx - b.cx) / W);
        MC.setProp(clip, 'y', MC.propValue(clip, 'y') + (cy - b.cy) / H);
      });
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      needsDraw = true;
      MC.endEdit();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  }

  // ---------- mover e redimensionar na prévia ----------
  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }
  function local(pt, box) {
    const dx = pt.x - box.cx, dy = pt.y - box.cy, c = Math.cos(-box.rad || 0), s = Math.sin(-box.rad || 0);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }
  /** Caixa de um clipe na tela (sem animação, mas com os keyframes do instante). */
  function boxOf(clip) {
    clip = MCKeys.effective(clip, MC.state.time - clip.start);
    if (MC.isGraphic(clip.type)) return MC.graphicClipBox(ctx, clip, W, H);
    const media = MC.mediaById(clip.mediaId);
    if (!media) return null;
    const src = sourceOf(clip, media);
    return E.clipGeometry(clip, src ? { width: src.w, height: src.h } : media, W, H);
  }
  /** Clipes visíveis agora, de cima para baixo. */
  function visibleClips() {
    const p = MC.state.project, t = MC.state.time, out = [];
    for (const track of p.tracks.filter((tr) => tr.kind !== 'audio')) {
      if (track.hidden) continue;
      for (const clip of MC.clipsOn(track.id)) if (t >= clip.start && t < clip.start + clip.length) out.push(clip);
    }
    return out;
  }
  function hitClipAt(pt) {
    // de cima para baixo: o primeiro visível que contém o ponto
    for (const clip of visibleClips()) {
      const box = boxOf(clip);
      if (!box) continue;
      const l = local(pt, box);
      if (Math.abs(l.x) <= box.w / 2 && Math.abs(l.y) <= box.h / 2) return clip;
    }
    return null;
  }

  // ---------- ímã na tela: centro, bordas da tela e outros objetos ----------
  MC.state.snapCanvas = (() => { try { return localStorage.getItem('mc.snapCanvas') !== '0'; } catch (_) { return true; } })();
  const snapCanvasBtn = document.getElementById('snapCanvasToggle');
  snapCanvasBtn.classList.toggle('on', MC.state.snapCanvas);
  snapCanvasBtn.addEventListener('click', () => {
    MC.state.snapCanvas = !MC.state.snapCanvas;
    snapCanvasBtn.classList.toggle('on', MC.state.snapCanvas);
    try { localStorage.setItem('mc.snapCanvas', MC.state.snapCanvas ? '1' : '0'); } catch (_) {}
  });
  const extent = (b) => {
    const c = Math.abs(Math.cos(b.rad || 0)), s = Math.abs(Math.sin(b.rad || 0));
    return { hw: (b.w * c + b.h * s) / 2, hh: (b.w * s + b.h * c) / 2 };
  };
  /** Alvos de encaixe: linhas verticais (x) e horizontais (y) em pixels do canvas. */
  function snapTargets(exceptId) {
    const xs = [0, W / 2, W], ys = [0, H / 2, H];
    for (const c of visibleClips()) {
      if (c.id === exceptId) continue;
      const b = boxOf(c);
      if (!b) continue;
      const e = extent(b);
      xs.push(b.cx - e.hw, b.cx, b.cx + e.hw);
      ys.push(b.cy - e.hh, b.cy, b.cy + e.hh);
    }
    return { xs, ys };
  }
  /** Encaixa a caixa (centro cx, cy) nos alvos; devolve o deslocamento e as guias a desenhar. */
  function snapMove(cx, cy, ext, targets) {
    const thr = 7 * (W / Math.max(1, canvas.getBoundingClientRect().width));
    const best = (vals, edges) => {
      let r = null;
      for (const v of vals) for (const e of edges) {
        const d = v - e;
        if (Math.abs(d) < thr && (!r || Math.abs(d) < Math.abs(r.d))) r = { d, at: v };
      }
      return r;
    };
    const bx = best(targets.xs, [cx - ext.hw, cx, cx + ext.hw]);
    const by = best(targets.ys, [cy - ext.hh, cy, cy + ext.hh]);
    return { dx: bx ? bx.d : 0, dy: by ? by.d : 0, guides: { x: bx ? bx.at : null, y: by ? by.at : null } };
  }
  function drawGuides() {
    const gd = MC.state.guides;
    if (!gd) return;
    ctx.save();
    ctx.strokeStyle = '#ff3d9a';
    ctx.lineWidth = Math.max(1, W / 900);
    ctx.setLineDash([Math.max(4, W / 200), Math.max(3, W / 300)]);
    if (gd.x != null) { ctx.beginPath(); ctx.moveTo(gd.x, 0); ctx.lineTo(gd.x, H); ctx.stroke(); }
    if (gd.y != null) { ctx.beginPath(); ctx.moveTo(0, gd.y); ctx.lineTo(W, gd.y); ctx.stroke(); }
    ctx.restore();
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const pt = toCanvas(e);
    if (MC.state.picker) { pickColor(pt); return; }
    if (areaPointerDown(e, pt)) return;
    let mode = 'move';
    let clip = null;
    const side = selBox && !MC.state.groupEdit && sideHandleAt(pt, selBox);
    if (side) { startBoxResize(e, pt, boxHandlesFor(selBox), side); return; }
    if (selBox) {
      const l = local(pt, selBox);
      const hs = Math.max(12, W / 70);
      if (Math.abs(Math.abs(l.x) - selBox.w / 2) < hs && Math.abs(Math.abs(l.y) - selBox.h / 2) < hs) { mode = 'scale'; clip = MC.clipById(selBox.clipId); }
    }
    // editando um grupo: clicar escolhe e move as camadas dele
    const ge = MC.state.groupEdit;
    const gclip = ge && MC.clipById(ge.clipId);
    if (gclip && MC.state.time >= gclip.start && MC.state.time < gclip.start + gclip.length) {
      let layer = mode === 'scale' && selBox && selBox.layerId ? gclip.layers.find((l) => l.id === selBox.layerId) : null;
      if (!layer) {
        for (const l of gclip.layers.slice().reverse()) {
          const lt = MC.state.time - gclip.start - (l.start || 0);
          if (lt < 0 || lt >= l.length) continue;
          const b = MC.layerBox(ctx, gclip, l, W, H), q = local(pt, b);
          if (Math.abs(q.x) <= b.w / 2 && Math.abs(q.y) <= b.h / 2) { layer = l; mode = 'move'; break; }
        }
      }
      if (layer) {
        if (ge.layerId !== layer.id) { ge.layerId = layer.id; MC.emit('layersel'); }
        MC.pause();
        canvas.setPointerCapture(e.pointerId);
        const gm = MC.groupMatrix(gclip, W, H);
        const st0 = { x: layer.transform.x, y: layer.transform.y, scale: layer.transform.scale || 1 };
        const b0 = MC.layerBox(ctx, gclip, layer, W, H);
        const d0 = Math.max(1, Math.hypot(pt.x - b0.cx, pt.y - b0.cy));
        const mv = (ev) => {
          const q = toCanvas(ev);
          MC.live(() => {
            if (mode === 'move') {
              const dx = q.x - pt.x, dy = q.y - pt.y, c = Math.cos(-gm.rad), sn = Math.sin(-gm.rad);
              const F = MC.groupFrame(gclip, W, H);
              layer.transform.x = st0.x + (dx * c - dy * sn) / gm.s / F.w;
              layer.transform.y = st0.y + (dx * sn + dy * c) / gm.s / F.h;
            } else {
              layer.transform.scale = MC.clamp(st0.scale * (Math.hypot(q.x - b0.cx, q.y - b0.cy) / d0), 0.05, 10);
            }
          });
        };
        const upl = () => { canvas.removeEventListener('pointermove', mv); canvas.removeEventListener('pointerup', upl); MC.endEdit(); };
        canvas.addEventListener('pointermove', mv);
        canvas.addEventListener('pointerup', upl);
        return;
      }
    }
    if (!clip) clip = hitClipAt(pt);
    if (!clip) { MC.state.selection.clear(); MC.emit('selection'); needsDraw = true; return; }
    if (!MC.state.selection.has(clip.id) || MC.state.selection.size !== 1) { MC.state.selection = new Set([clip.id]); MC.emit('selection'); }
    MC.pause();
    canvas.setPointerCapture(e.pointerId);
    // com keyframes, parte do valor do instante e grava um keyframe nele
    const start = { pt, x: MC.propValue(clip, 'x'), y: MC.propValue(clip, 'y'), scale: MC.propValue(clip, 'scale') };
    const box0 = selBox || null;
    const dist0 = box0 ? Math.hypot(pt.x - box0.cx, pt.y - box0.cy) : 1;
    const mb = boxOf(clip);
    const targets = MC.state.snapCanvas && mode === 'move' && mb ? snapTargets(clip.id) : null;
    const ext = mb ? extent(mb) : null;
    const off = mb ? { x: mb.cx - start.x * W, y: mb.cy - start.y * H } : { x: 0, y: 0 };
    const move = (ev) => {
      const q = toCanvas(ev);
      MC.live(() => {
        if (mode === 'move') {
          let nx = start.x + (q.x - start.pt.x) / W, ny = start.y + (q.y - start.pt.y) / H;
          if (targets && !ev.altKey) {
            // ímã na tela (segure Alt para mover livre)
            const sn = snapMove(nx * W + off.x, ny * H + off.y, ext, targets);
            nx += sn.dx / W; ny += sn.dy / H;
            MC.state.guides = sn.guides;
          } else MC.state.guides = null;
          MC.setProp(clip, 'x', nx); MC.setProp(clip, 'y', ny);
        } else if (box0) {
          const d = Math.hypot(q.x - box0.cx, q.y - box0.cy);
          MC.setProp(clip, 'scale', MC.clamp(start.scale * (d / Math.max(1, dist0)), 0.05, 10));
        }
      });
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      MC.state.guides = null;
      needsDraw = true;
      MC.endEdit();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    if (MC.state.picker) { canvas.style.cursor = 'crosshair'; return; }
    const pt = toCanvas(e);
    let cursor = 'default';
    if (selBox) {
      const l = local(pt, selBox), hs = Math.max(12, W / 70);
      const side = !MC.state.groupEdit && sideHandleAt(pt, selBox);
      if (side) cursor = side[0] ? 'ew-resize' : 'ns-resize';
      else if (Math.abs(Math.abs(l.x) - selBox.w / 2) < hs && Math.abs(Math.abs(l.y) - selBox.h / 2) < hs) cursor = 'nwse-resize';
      else if (Math.abs(l.x) <= selBox.w / 2 && Math.abs(l.y) <= selBox.h / 2) cursor = 'move';
    }
    canvas.style.cursor = cursor;
  });

  layout();
  requestAnimationFrame(tick);
})();
