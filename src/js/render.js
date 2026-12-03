'use strict';
/* maincut — prévia em tempo real (canvas) e desenho de textos.
   As contas de posição e tamanho são as mesmas da exportação (MCEngine.clipGeometry). */
(function () {
  const E = window.MCEngine;
  const canvas = document.getElementById('preview');
  const ctx = canvas.getContext('2d');
  const wrap = document.getElementById('previewWrap');
  const els = new Map(); // clip.id -> HTMLMediaElement
  const images = new Map(); // media.id -> HTMLImageElement
  let W = 0, H = 0; // tamanho interno do canvas (pixels)
  let playStartWall = 0, playStartTime = 0;
  let needsDraw = true;

  // ---------- texto ----------
  function textFont(tx, s) {
    return `${tx.italic ? 'italic ' : ''}${tx.bold ? '700' : '400'} ${Math.max(1, tx.size * s)}px "${tx.font}", "Segoe UI", sans-serif`;
  }
  function measureText(c, clip, Wd, Hd) {
    const tx = clip.text, s = Hd / E.REF_H;
    c.font = textFont(tx, s);
    const lines = String(tx.content || '').split('\n');
    const lineH = tx.size * s * 1.2;
    const widths = lines.map((l) => c.measureText(l || ' ').width);
    const pad = tx.bg ? tx.size * s * 0.35 : 0;
    return { lines, lineH, widths, w: Math.max(...widths, 1) + pad * 2, h: lines.length * lineH + pad * 2, pad, s };
  }
  function roundRect(c, x, y, w, h, r) {
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }
  /** Desenha um clipe de texto num contexto de tamanho Wd x Hd (usado na prévia e na exportação). */
  MC.drawText = function (c, clip, Wd, Hd) {
    const tx = clip.text, tr = clip.transform;
    const m = measureText(c, clip, Wd, Hd);
    c.save();
    c.globalAlpha = clip.opacity == null ? 1 : clip.opacity;
    c.translate(tr.x * Wd, tr.y * Hd);
    c.rotate(((tr.rotation || 0) * Math.PI) / 180);
    c.scale(tr.scale || 1, tr.scale || 1);
    const left = -m.w / 2, top = -m.h / 2;
    if (tx.bg) {
      c.save();
      c.globalAlpha *= tx.bgOpacity == null ? 1 : tx.bgOpacity;
      c.fillStyle = tx.bgColor;
      roundRect(c, left, top, m.w, m.h, tx.size * m.s * 0.18);
      c.fill();
      c.restore();
    }
    c.font = textFont(tx, m.s);
    c.textBaseline = 'middle';
    c.textAlign = tx.align;
    c.lineJoin = 'round';
    const ax = tx.align === 'left' ? left + m.pad : tx.align === 'right' ? left + m.w - m.pad : 0;
    m.lines.forEach((line, i) => {
      const y = top + m.pad + m.lineH * (i + 0.5);
      if (tx.strokeWidth > 0) {
        c.save();
        c.strokeStyle = tx.stroke;
        c.lineWidth = tx.strokeWidth * m.s * 2;
        if (tx.shadow) { c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = tx.size * m.s * 0.12; c.shadowOffsetY = tx.size * m.s * 0.04; }
        c.strokeText(line, ax, y);
        c.restore();
      }
      c.save();
      if (tx.shadow && !(tx.strokeWidth > 0)) { c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = tx.size * m.s * 0.12; c.shadowOffsetY = tx.size * m.s * 0.04; }
      c.fillStyle = tx.color;
      c.fillText(line, ax, y);
      c.restore();
    });
    c.restore();
    return m;
  };

  /** PNG transparente do quadro inteiro com o texto, para a exportação. */
  MC.renderTextPNG = function (clip, Wd, Hd) {
    const off = document.createElement('canvas');
    off.width = Wd; off.height = Hd;
    MC.drawText(off.getContext('2d'), clip, Wd, Hd);
    return off.toDataURL('image/png');
  };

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

  // ---------- elementos de mídia ----------
  function elementFor(clip, media) {
    let el = els.get(clip.id);
    if (el && el.dataset.src !== media.path) { el.pause(); el.removeAttribute('src'); el.load(); els.delete(clip.id); el = null; }
    if (!el) {
      el = document.createElement(media.type === 'audio' ? 'audio' : 'video');
      el.preload = 'auto';
      el.playsInline = true;
      el.src = MC.fileUrl(media.path);
      el.dataset.src = media.path;
      el.addEventListener('seeked', () => { needsDraw = true; });
      el.addEventListener('loadeddata', () => { needsDraw = true; });
      els.set(clip.id, el);
    }
    return el;
  }
  function imageFor(media) {
    let img = images.get(media.id);
    if (!img) {
      img = new Image();
      img.onload = () => { needsDraw = true; };
      img.src = MC.fileUrl(media.path);
      images.set(media.id, img);
    }
    return img;
  }
  function cleanup() {
    const ids = new Set(MC.state.project.clips.map((c) => c.id));
    for (const map of [els, cleanEls]) {
      for (const [id, el] of map) if (!ids.has(id)) { el.pause(); el.removeAttribute('src'); el.load(); map.delete(id); }
    }
  }

  function fadeGain(clip, local) {
    const a = clip.audio || {};
    let g = a.volume == null ? 1 : a.volume;
    if (a.fadeIn > 0 && local < a.fadeIn) g *= local / a.fadeIn;
    if (a.fadeOut > 0 && local > clip.length - a.fadeOut) g *= Math.max(0, (clip.length - local) / a.fadeOut);
    return MC.clamp(g, 0, 1);
  }

  // ---------- áudio com redução de ruído na prévia ----------
  // O app gera (uma vez, em segundo plano) o áudio do arquivo já limpo, com os mesmos
  // filtros da exportação, e toca esse áudio no lugar do original.
  const clean = new Map(); // "caminho|nível" -> { state: 'loading'|'ready'|'error', file }
  const cleanEls = new Map(); // clip.id -> HTMLAudioElement do áudio limpo
  MC.cleanAudioState = (media, level) => {
    const e = clean.get(media.path + '|' + level);
    return e ? e.state : null;
  };
  function cleanFileFor(media, level) {
    const key = media.path + '|' + level;
    let e = clean.get(key);
    if (!e) {
      e = { state: 'loading', file: null };
      clean.set(key, e);
      MC.emit('cleanaudio');
      window.mc.denoisePreview(media.path, level)
        .then((file) => { e.state = 'ready'; e.file = file; })
        .catch(() => { e.state = 'error'; })
        .finally(() => { MC.emit('cleanaudio'); needsDraw = true; });
    }
    return e.state === 'ready' ? e.file : null;
  }
  function cleanElementFor(clip, file) {
    let el = cleanEls.get(clip.id);
    if (el && el.dataset.src !== file) { el.pause(); el.removeAttribute('src'); el.load(); cleanEls.delete(clip.id); el = null; }
    if (!el) {
      el = document.createElement('audio');
      el.preload = 'auto';
      el.src = MC.fileUrl(file);
      el.dataset.src = file;
      cleanEls.set(clip.id, el);
    }
    return el;
  }

  /** Leva um elemento de mídia ao ponto certo (tocando ou parado). */
  function drive(el, clip, active, src, playing) {
    if (!active) { // pré-carrega o próximo clipe parado no primeiro quadro
      if (!el.paused) el.pause();
      if (Math.abs(el.currentTime - (clip.inPoint || 0)) > 0.05 && el.readyState >= 1 && !el.seeking) el.currentTime = clip.inPoint || 0;
      return;
    }
    if (playing) {
      if (el.playbackRate !== (clip.speed || 1)) el.playbackRate = clip.speed || 1;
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
    const playing = MC.state.playing;
    for (const clip of p.clips) {
      if (clip.type !== 'video' && clip.type !== 'audio') continue;
      const media = MC.mediaById(clip.mediaId);
      if (!media || MC.state.missing.has(media.id)) continue;
      const track = MC.trackById(clip.trackId);
      const active = t >= clip.start && t < clip.start + clip.length;
      const near = t >= clip.start - 1.5 && t < clip.start + clip.length;
      if (!active && !near) {
        const el = els.get(clip.id); if (el && !el.paused) el.pause();
        const ce = cleanEls.get(clip.id); if (ce && !ce.paused) ce.pause();
        continue;
      }
      const local = Math.max(0, t - clip.start);
      const src = (clip.inPoint || 0) + local * (clip.speed || 1);
      const silent = !media.hasAudio || (clip.audio && clip.audio.muted) || (track && track.muted);
      const level = !silent && E.noiseLevel(clip.audio);
      const cleanFile = level ? cleanFileFor(media, level) : null;
      const gain = fadeGain(clip, local);

      // vídeo (ou o áudio original enquanto o limpo não fica pronto)
      if (clip.type === 'video' || !cleanFile) {
        const el = elementFor(clip, media);
        el.muted = !!silent || !!cleanFile || !active;
        el.volume = gain;
        drive(el, clip, active, src, playing);
      } else {
        const el = els.get(clip.id); if (el && !el.paused) el.pause();
      }
      const ce = cleanEls.get(clip.id);
      if (cleanFile) {
        const a = cleanElementFor(clip, cleanFile);
        a.muted = !active;
        a.volume = gain;
        drive(a, clip, active, src, playing);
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

  function drawVisual(clip, media, bgBlur) {
    const src = sourceOf(clip, media);
    if (!src) return;
    const crop = clip.crop || { l: 0, t: 0, r: 0, b: 0 };
    const sx = crop.l * src.w, sy = crop.t * src.h;
    const sw = Math.max(1, src.w * (1 - crop.l - crop.r)), sh = Math.max(1, src.h * (1 - crop.t - crop.b));
    const tr = clip.transform;
    if (bgBlur) {
      const s = Math.max(W / sw, H / sh);
      ctx.save();
      ctx.filter = `blur(${Math.round(H / 30)}px)`;
      ctx.drawImage(src.el, sx, sy, sw, sh, (W - sw * s) / 2, (H - sh * s) / 2, sw * s, sh * s);
      ctx.restore();
    }
    const g = E.clipGeometry(clip, { width: src.w, height: src.h }, W, H);
    ctx.save();
    ctx.globalAlpha = clip.opacity == null ? 1 : clip.opacity;
    ctx.filter = filterFor(clip);
    ctx.translate(g.cx, g.cy);
    ctx.rotate(g.rad);
    ctx.scale(tr.flipH ? -1 : 1, tr.flipV ? -1 : 1);
    ctx.drawImage(src.el, sx, sy, sw, sh, -g.w / 2, -g.h / 2, g.w, g.h);
    ctx.restore();
    return g;
  }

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
    selBox = null;
    for (const track of visualTracks) {
      if (track.hidden) continue;
      for (const clip of MC.clipsOn(track.id)) {
        if (t < clip.start || t >= clip.start + clip.length) continue;
        let box = null;
        if (clip.type === 'text') {
          const m = MC.drawText(ctx, clip, W, H);
          const s = clip.transform.scale || 1;
          box = { cx: clip.transform.x * W, cy: clip.transform.y * H, w: m.w * s, h: m.h * s, rad: ((clip.transform.rotation || 0) * Math.PI) / 180 };
        } else {
          const media = MC.mediaById(clip.mediaId);
          if (!media || MC.state.missing.has(media.id)) continue;
          box = drawVisual(clip, media, p.canvas.bgBlur && lowestVideo && track.id === lowestVideo.id);
        }
        if (box && MC.state.selection.size === 1 && MC.state.selection.has(clip.id)) selBox = { ...box, clipId: clip.id };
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
      ctx.restore();
    }
    ctx.restore();
    document.getElementById('previewEmpty').style.display = p.clips.length ? 'none' : '';
    return true;
  }

  // ---------- reprodução ----------
  function tick() {
    if (MC.state.playing) {
      const now = performance.now();
      let t = playStartTime + (now - playStartWall) / 1000;
      const end = MC.duration();
      if (t >= end) { t = end; MC.pause(); }
      MC.state.time = t;
      MC.emit('time');
      needsDraw = true;
    }
    syncMedia(MC.state.time);
    if (needsDraw || MC.state.playing) { if (draw() !== false) needsDraw = false; }
    requestAnimationFrame(tick);
  }

  MC.play = () => {
    if (MC.state.playing) return;
    if (MC.state.time >= MC.duration() - 0.01) MC.state.time = 0;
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
      if (el && el.readyState >= 2 && !el.seeking) {
        const real = clip.start + (el.currentTime - (clip.inPoint || 0)) / (clip.speed || 1);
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
  MC.seek = (t) => {
    MC.state.time = MC.clamp(t, 0, Math.max(0, MC.duration()));
    if (MC.state.playing) { playStartWall = performance.now(); playStartTime = MC.state.time; }
    needsDraw = true;
    MC.emit('time');
  };
  MC.redraw = () => { needsDraw = true; };

  MC.on('change', () => { needsDraw = true; cleanup(); });
  MC.on('project', () => { layout(); cleanup(); });

  // ---------- mover e redimensionar na prévia ----------
  function toCanvas(e) {
    const r = canvas.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  }
  function local(pt, box) {
    const dx = pt.x - box.cx, dy = pt.y - box.cy, c = Math.cos(-box.rad || 0), s = Math.sin(-box.rad || 0);
    return { x: dx * c - dy * s, y: dx * s + dy * c };
  }
  function hitClipAt(pt) {
    // de cima para baixo: o primeiro visível que contém o ponto
    const p = MC.state.project, t = MC.state.time;
    for (const track of p.tracks.filter((tr) => tr.kind !== 'audio')) {
      if (track.hidden) continue;
      for (const clip of MC.clipsOn(track.id)) {
        if (t < clip.start || t >= clip.start + clip.length) continue;
        let box;
        if (clip.type === 'text') {
          const m = measureText(ctx, clip, W, H), s = clip.transform.scale || 1;
          box = { cx: clip.transform.x * W, cy: clip.transform.y * H, w: m.w * s, h: m.h * s, rad: ((clip.transform.rotation || 0) * Math.PI) / 180 };
        } else {
          const media = MC.mediaById(clip.mediaId);
          if (!media) continue;
          const src = sourceOf(clip, media);
          box = E.clipGeometry(clip, src ? { width: src.w, height: src.h } : media, W, H);
        }
        const l = local(pt, box);
        if (Math.abs(l.x) <= box.w / 2 && Math.abs(l.y) <= box.h / 2) return clip;
      }
    }
    return null;
  }

  canvas.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const pt = toCanvas(e);
    let mode = 'move';
    let clip = null;
    if (selBox) {
      const l = local(pt, selBox);
      const hs = Math.max(12, W / 70);
      if (Math.abs(Math.abs(l.x) - selBox.w / 2) < hs && Math.abs(Math.abs(l.y) - selBox.h / 2) < hs) { mode = 'scale'; clip = MC.clipById(selBox.clipId); }
    }
    if (!clip) clip = hitClipAt(pt);
    if (!clip) { MC.state.selection.clear(); MC.emit('selection'); needsDraw = true; return; }
    if (!MC.state.selection.has(clip.id) || MC.state.selection.size !== 1) { MC.state.selection = new Set([clip.id]); MC.emit('selection'); }
    MC.pause();
    canvas.setPointerCapture(e.pointerId);
    const start = { pt, x: clip.transform.x, y: clip.transform.y, scale: clip.transform.scale || 1 };
    const box0 = selBox || null;
    const dist0 = box0 ? Math.hypot(pt.x - box0.cx, pt.y - box0.cy) : 1;
    const move = (ev) => {
      const q = toCanvas(ev);
      MC.live(() => {
        if (mode === 'move') {
          let nx = start.x + (q.x - start.pt.x) / W, ny = start.y + (q.y - start.pt.y) / H;
          // ímã no centro
          if (Math.abs(nx - 0.5) < 0.012) nx = 0.5;
          if (Math.abs(ny - 0.5) < 0.012) ny = 0.5;
          clip.transform.x = nx; clip.transform.y = ny;
        } else if (box0) {
          const d = Math.hypot(q.x - box0.cx, q.y - box0.cy);
          clip.transform.scale = MC.clamp(start.scale * (d / Math.max(1, dist0)), 0.05, 10);
        }
      });
    };
    const up = () => {
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      MC.endEdit();
    };
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.buttons) return;
    const pt = toCanvas(e);
    let cursor = 'default';
    if (selBox) {
      const l = local(pt, selBox), hs = Math.max(12, W / 70);
      if (Math.abs(Math.abs(l.x) - selBox.w / 2) < hs && Math.abs(Math.abs(l.y) - selBox.h / 2) < hs) cursor = 'nwse-resize';
      else if (Math.abs(l.x) <= selBox.w / 2 && Math.abs(l.y) <= selBox.h / 2) cursor = 'move';
    }
    canvas.style.cursor = cursor;
  });

  layout();
  requestAnimationFrame(tick);
})();
