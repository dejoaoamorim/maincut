'use strict';
/* maincut — timeline com várias trilhas: arrastar, aparar, dividir, ímã, zoom */
(function () {
  const TRACK_H = { video: 80, audio: 52, text: 40 };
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
  function renderRuler(width) {
    const z = S.zoom;
    const steps = [0.1, 0.25, 0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300, 600];
    const major = steps.find((s) => s * z >= 90) || 600;
    const minor = major / (major >= 1 && major % 5 === 0 ? 5 : 4);
    const total = tx(width);
    let html = '';
    for (let t = 0; t <= total; t += minor) {
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      html += `<div class="tick" style="left:${px(t)}px;height:${isMajor ? 10 : 5}px"></div>`;
      if (isMajor) html += `<div class="label" style="left:${px(t)}px">${MC.fmtTime(t, major < 1)}</div>`;
    }
    ruler.innerHTML = html;
  }

  function clipHTML(clip) {
    const media = clip.mediaId ? MC.mediaById(clip.mediaId) : null;
    const vis = media ? S.visuals[media.id] || {} : {};
    const sel = S.selection.has(clip.id) ? ' selected' : '';
    const muted = clip.audio && clip.audio.muted ? ' muted-audio' : '';
    let style = `left:${px(clip.start)}px;width:${Math.max(4, px(clip.length))}px;`;
    let inner = '';
    let label = '';
    const fullW = media && media.duration ? px(media.duration / (clip.speed || 1)) : 0;
    const offX = media ? -px((clip.inPoint || 0) / (clip.speed || 1)) : 0;
    const waveBelow = clip.type === 'video' && media && media.hasAudio;
    // a onda cresce ou encolhe com o volume (a imagem usa escala de raiz quadrada) e some nos fades
    const au = clip.audio || {};
    const gain = Math.sqrt(MC.clamp(au.volume == null ? 1 : au.volume, 0, 2));
    const cw = Math.max(4, px(clip.length));
    const fi = Math.min(cw, px(au.fadeIn || 0)), fo = Math.min(cw, px(au.fadeOut || 0));
    const fadeMask = fi > 0.5 || fo > 0.5 ? `-webkit-mask-image:linear-gradient(90deg,transparent 0,#000 ${fi.toFixed(1)}px,#000 ${(cw - fo).toFixed(1)}px,transparent ${cw}px);` : '';
    const waveBg = (url) => `background-image:url('${url}');background-size:${fullW}px ${(gain * 100).toFixed(1)}%;background-position:${offX}px center;${fadeMask}`;
    if (clip.type === 'video' && vis.strip) {
      style += `background-image:url('${MC.fileUrl(vis.strip)}');background-size:${fullW}px ${waveBelow ? `calc(100% - ${WAVE_H}px)` : '100%'};background-position:${offX}px 0;`;
    } else if (clip.type === 'image' && vis.strip) {
      style += `background-image:url('${MC.fileUrl(vis.strip)}');background-size:auto 100%;`;
    }
    if (waveBelow) {
      // vídeo com som: a onda fica numa faixa própria, embaixo das miniaturas
      inner += `<div class="wave below" style="height:${WAVE_H}px">${vis.wave ? `<div class="wave-img" style="${waveBg(MC.fileUrl(vis.wave))}"></div>` : ''}</div>`;
    } else if (clip.type === 'audio' && vis.wave && media.hasAudio) {
      inner += `<div class="wave"><div class="wave-img" style="${waveBg(MC.fileUrl(vis.wave))}"></div></div>`;
    }
    if (clip.type === 'text') label = MC.escape((clip.text.content || '').split('\n')[0] || 'Texto');
    else if (clip.type === 'shape') label = 'Forma';
    else if (clip.type === 'group') label = `${MC_icon('layers', 12)} ${MC.escape(clip.name || 'Grupo')} <span class="badge">${(clip.layers || []).length} camadas</span>`;
    else label = MC.escape(media ? media.name : '?');
    const badges = [];
    if ((clip.speed || 1) !== 1) badges.push(`${clip.speed}x`);
    const nl = clip.audio && MCEngine.noiseLevel(clip.audio);
    if (nl && media && media.hasAudio && !clip.audio.muted) badges.push('ruído ' + nl);
    if (clip.audio && clip.audio.voice && media && media.hasAudio && !clip.audio.muted) badges.push(clip.audio.voice === 'remove' ? 'sem voz' : 'só voz');
    if (clip.audio && (clip.audio.pitch || clip.audio.reverse || (clip.audio.eq && (clip.audio.eq.bass || clip.audio.eq.mid || clip.audio.eq.treble))) && media && media.hasAudio && !clip.audio.muted) badges.push('som');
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
    return `<div class="clip ${clip.type}${sel}${muted}${waveBelow ? ' has-wave' : ''}" data-id="${clip.id}" style="${style}">${inner}
      <div class="label">${label}${badges.map((b) => `<span class="badge">${b}</span>`).join('')}</div>
      <div class="handle l" data-edge="l"></div><div class="handle r" data-edge="r"></div></div>`;
  }

  function render() {
    const p = S.project;
    const end = MC.duration();
    const width = Math.max(scroll.clientWidth, px(end + 30));
    content.style.width = width + 'px';
    renderRuler(width);
    let hh = '', lh = '';
    for (const t of p.tracks) {
      const h = TRACK_H[t.kind];
      const color = t.kind === 'video' ? 'var(--clip-video)' : t.kind === 'audio' ? 'var(--clip-audio)' : 'var(--clip-text)';
      const showHide = t.kind !== 'audio';
      const showMute = t.kind !== 'text';
      hh += `<div class="track-header" data-track="${t.id}" style="height:${h}px">
        <span class="kind" style="background:${color}"></span>
        <span class="name" title="${MC.escape(t.name)}">${MC.escape(t.name)}</span>
        ${showHide ? `<button data-tact="hide" class="${t.hidden ? 'off' : ''}" title="${t.hidden ? 'Mostrar trilha' : 'Ocultar trilha'}">${MC_icon(t.hidden ? 'eyeOff' : 'eye', 15)}</button>` : ''}
        ${showMute ? `<button data-tact="mute" class="${t.muted ? 'off' : ''}" title="${t.muted ? 'Ativar som' : 'Silenciar trilha'}">${MC_icon(t.muted ? 'volumeOff' : 'volume', 15)}</button>` : ''}
        <button data-tact="remove" title="Remover trilha">${MC_icon('x', 14)}</button>
      </div>`;
      const clips = p.clips.filter((c) => c.trackId === t.id).map(clipHTML).join('');
      lh += `<div class="lane ${t.kind}-lane${t.hidden ? ' hidden-track' : ''}${t.muted ? ' muted-track' : ''}" data-track="${t.id}" data-kind="${t.kind}" style="height:${h}px">${clips}</div>`;
    }
    headers.innerHTML = hh;
    lanes.innerHTML = lh;
    centerTracks();
    updatePlayhead();
  }

  /** Trilhas no meio da altura da timeline (quando sobra espaço). */
  function centerTracks() {
    const total = S.project.tracks.reduce((h, t) => h + TRACK_H[t.kind], 0);
    const free = scroll.clientHeight - ruler.offsetHeight - total;
    const pad = Math.max(0, Math.floor(free / 2)) + 'px';
    if (lanes.style.paddingTop !== pad) { lanes.style.paddingTop = pad; headers.style.paddingTop = pad; }
  }

  function updatePlayhead() {
    playhead.style.left = px(S.time) + 'px';
    if (S.playing) {
      const x = px(S.time);
      if (x > scroll.scrollLeft + scroll.clientWidth - 60) scroll.scrollLeft = x - 60;
    }
  }

  // ---------- zoom ----------
  function setZoom(z, anchorTime) {
    const anchor = anchorTime == null ? S.time : anchorTime;
    const anchorX = px(anchor) - scroll.scrollLeft;
    S.zoom = MC.clamp(z, 10, 400);
    zoomInput.value = S.zoom;
    render();
    scroll.scrollLeft = px(anchor) - anchorX;
  }
  MC.zoomIn = () => setZoom(S.zoom * 1.25);
  MC.zoomOut = () => setZoom(S.zoom / 1.25);
  MC.zoomFit = () => {
    const d = MC.duration();
    if (d <= 0) return;
    setZoom((scroll.clientWidth - 40) / d, 0);
    scroll.scrollLeft = 0;
  };
  zoomInput.addEventListener('input', () => setZoom(Number(zoomInput.value)));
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
  scroll.addEventListener('scroll', () => { headers.style.transform = `translateY(${-scroll.scrollTop}px)`; });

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

  lanes.addEventListener('pointerdown', (e) => {
    if (e.button !== 0) return;
    const clipEl = e.target.closest('.clip');
    if (!clipEl) {
      // clique vazio: move o cursor e limpa a seleção (ou seleção por retângulo)
      startMarquee(e);
      return;
    }
    const id = clipEl.dataset.id;
    const clip = MC.clipById(id);
    if (!clip) return;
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
    if (!clipEl) return;
    const clip = MC.clipById(clipEl.dataset.id);
    if (clip && clip.type === 'text') MC.emit('focusText');
    if (clip && clip.type === 'group') MC.emit('editGroup', clip.id);
  });

  function startMove(e, clip) {
    const startX = e.clientX;
    const moving = MC.selectedClips();
    const ignore = new Set(moving.map((c) => c.id));
    const orig = moving.map((c) => ({ c, start: c.start, trackId: c.trackId }));
    const single = moving.length === 1;
    const kind = MC.trackKindFor(clip.type);
    let started = false;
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
        if (lane && lane.dataset.kind === kind) clip.trackId = lane.dataset.track;
      }
      MC.emit('change', { live: true });
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      showSnap(null);
      if (!started) return;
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
        MC.toast('Não há espaço livre ali na trilha.');
      }
      MC.endEdit();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  function startTrim(e, clip, edge) {
    const startX = e.clientX;
    const o = { start: clip.start, length: clip.length, inPoint: clip.inPoint || 0 };
    const media = clip.mediaId ? MC.mediaById(clip.mediaId) : null;
    const hasLimit = media && media.type !== 'image' && media.duration;
    const ignore = new Set([clip.id]);
    // limites dos vizinhos na mesma trilha
    const others = MC.clipsOn(clip.trackId).filter((c) => c.id !== clip.id);
    const prevEnd = Math.max(0, ...others.filter((c) => c.start + c.length <= o.start + 1e-4).map((c) => c.start + c.length));
    const nextStart = Math.min(Infinity, ...others.filter((c) => c.start >= o.start + o.length - 1e-4).map((c) => c.start));
    MC.beginEdit();
    const move = (ev) => {
      const dt = tx(ev.clientX - startX);
      const sp = clip.speed || 1;
      if (edge === 'l') {
        let ns = snapTime(o.start + dt, ignore);
        ns = Math.max(ns, prevEnd);
        if (hasLimit) ns = Math.max(ns, o.start - o.inPoint / sp);
        ns = Math.min(ns, o.start + o.length - 0.1);
        const d = ns - o.start;
        clip.start = ns;
        clip.length = o.length - d;
        if (media && media.type !== 'image') clip.inPoint = Math.max(0, o.inPoint + d * sp);
        showSnap(ns);
      } else {
        let ne = snapTime(o.start + o.length + dt, ignore);
        ne = Math.min(ne, nextStart);
        if (hasLimit) ne = Math.min(ne, o.start + (media.duration - o.inPoint) / sp);
        ne = Math.max(ne, o.start + 0.1);
        clip.length = ne - o.start;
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
      for (const el of lanes.querySelectorAll('.clip')) {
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
    });
  });

  // ---------- soltar mídia na timeline ----------
  lanes.addEventListener('dragover', (e) => {
    if (!e.dataTransfer.types.includes('mc/media')) return;
    e.preventDefault();
    const lane = e.target.closest('.lane');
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
    if (!targets.length) targets = S.project.clips.filter((c) => t > c.start + 0.02 && t < c.start + c.length - 0.02 && !MC.trackById(c.trackId).hidden);
    if (!targets.length) { MC.toast('Posicione o cursor sobre um clipe para dividir.'); return; }
    MC.edit((p) => {
      const newSel = new Set();
      for (const c of targets) {
        const d = t - c.start;
        const right = MC.clone(c);
        right.id = MC.uid();
        right.start = t;
        right.length = c.length - d;
        if (c.type === 'video' || c.type === 'audio') right.inPoint = (c.inPoint || 0) + d * (c.speed || 1);
        c.length = d;
        delete right.transition; // a transição fica só no começo do clipe original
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
      const topText = p.tracks.find((t) => t.kind === 'text' && ok.some((c) => c.trackId === t.id));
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

  zoomInput.value = S.zoom;
  MC.on('change', render);
  MC.on('selection', render);
  MC.on('project', render);
  MC.on('visuals', render);
  MC.on('time', updatePlayhead);
  new ResizeObserver(render).observe(scroll);
  render();
})();
