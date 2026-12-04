'use strict';
/* maincut — painel "Gravar": tela, câmera e microfone, separados ou juntos.
   Tela e câmera viram arquivos separados, gravados ao mesmo tempo; na timeline a câmera fica
   numa trilha de cima, pequena no canto, e dá para mover ou tirar depois. */
(function () {
  const S = MC.state;
  const panel = document.getElementById('leftPanel');
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('mc.rec') || '{}'); } catch (_) { return {}; } })();
  const save = () => { try { localStorage.setItem('mc.rec', JSON.stringify(prefs)); } catch (_) {} };
  const o = () => Object.assign({ screen: true, camera: false, mic: true, systemAudio: false, source: null, cameraId: '', micId: '' }, prefs);
  const isWin = navigator.userAgent.includes('Windows');

  let sources = null; // telas e janelas
  let devices = { cams: [], mics: [] };
  let camPreview = null; // stream da câmera para a prévia
  let micMeter = null; // { stream, ctx, an, raf }
  let rec = null; // gravação em andamento
  let countdown = 0;

  const isOpen = () => MC.leftPanelCurrent && MC.leftPanelCurrent() === 'record';
  const render = () => { if (isOpen()) MC.renderLeftPanel(); afterRender(); };

  async function loadDevices() {
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      devices = {
        cams: list.filter((d) => d.kind === 'videoinput').map((d, i) => ({ id: d.deviceId, name: d.label || `Câmera ${i + 1}` })),
        mics: list.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'communications').map((d, i) => ({ id: d.deviceId, name: d.label || `Microfone ${i + 1}` })),
      };
    } catch (_) { devices = { cams: [], mics: [] }; }
  }
  async function loadSources() {
    sources = await window.mc.recSources().catch(() => []);
    if (!sources.find((s) => s.id === prefs.source)) { prefs.source = (sources.find((s) => s.screen) || sources[0] || {}).id || null; save(); }
    render();
  }

  // ---------- prévia da câmera e nível do microfone ----------
  async function startPreviews() {
    const op = o();
    if (op.camera && !camPreview) {
      try { camPreview = await navigator.mediaDevices.getUserMedia({ video: camConstraints(op) }); } catch (_) { camPreview = null; }
    }
    if (!op.camera && camPreview) { camPreview.getTracks().forEach((t) => t.stop()); camPreview = null; }
    if (op.mic && !micMeter) {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(op) });
        const ctx = new AudioContext();
        const an = ctx.createAnalyser();
        an.fftSize = 1024;
        ctx.createMediaStreamSource(stream).connect(an);
        micMeter = { stream, ctx, an, raf: 0 };
        const data = new Float32Array(an.fftSize);
        const tick = () => {
          an.getFloatTimeDomainData(data);
          let peak = 0;
          for (const v of data) peak = Math.max(peak, Math.abs(v));
          const el = document.getElementById('recMicLevel');
          if (el) el.style.width = Math.min(100, Math.max(0, (20 * Math.log10(peak || 1e-6) + 60) / 60 * 100)).toFixed(0) + '%';
          micMeter.raf = requestAnimationFrame(tick);
        };
        tick();
      } catch (_) { micMeter = null; }
    }
    if (!op.mic && micMeter) stopMeter();
    afterRender();
  }
  function stopMeter() { if (!micMeter) return; cancelAnimationFrame(micMeter.raf); micMeter.stream.getTracks().forEach((t) => t.stop()); micMeter.ctx.close(); micMeter = null; }
  function stopPreviews() { if (camPreview) { camPreview.getTracks().forEach((t) => t.stop()); camPreview = null; } stopMeter(); }
  const camConstraints = (op) => ({ width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, ...(op.cameraId ? { deviceId: { exact: op.cameraId } } : {}) });
  const micConstraints = (op) => ({ echoCancellation: true, noiseSuppression: true, autoGainControl: true, ...(op.micId ? { deviceId: { exact: op.micId } } : {}) });
  function afterRender() {
    const v = document.getElementById('recCamVideo');
    if (v && camPreview && v.srcObject !== camPreview) { v.srcObject = camPreview; v.play().catch(() => {}); }
  }

  // ---------- gravação ----------
  const mime = (video) => {
    const list = video ? ['video/webm;codecs=vp8,opus', 'video/webm;codecs=vp9,opus', 'video/webm'] : ['audio/webm;codecs=opus', 'audio/webm'];
    return list.find((m) => MediaRecorder.isTypeSupported(m)) || '';
  };
  /** Grava um stream num arquivo, mandando pedaços de 1 s para o disco. */
  async function recorder(stream, label, bitrate) {
    const id = await window.mc.recBegin(label);
    const mr = new MediaRecorder(stream, { mimeType: mime(stream.getVideoTracks().length > 0), ...(bitrate ? { videoBitsPerSecond: bitrate, audioBitsPerSecond: 160000 } : { audioBitsPerSecond: 160000 }) });
    let chain = Promise.resolve();
    mr.ondataavailable = (e) => { if (e.data && e.data.size) { const blob = e.data; chain = chain.then(async () => window.mc.recChunk(id, await blob.arrayBuffer())); } };
    const stopped = new Promise((r) => { mr.onstop = r; });
    return { id, label, mr, finish: async (keep) => { if (mr.state !== 'inactive') mr.stop(); await stopped; await chain; return window.mc.recFinish(id, keep); } };
  }

  async function start() {
    const op = o();
    if (!op.screen && !op.camera && !op.mic) { MC.toast('Escolha o que gravar: tela, câmera ou microfone.'); return; }
    MC.pause();
    stopPreviews();
    const got = [];
    try {
      let screen = null, cam = null, mic = null, system = null;
      if (op.screen) {
        await window.mc.recChoose(op.source, op.systemAudio && isWin);
        screen = await navigator.mediaDevices.getDisplayMedia({ video: { frameRate: { ideal: 30 } }, audio: !!(op.systemAudio && isWin) });
        got.push(screen);
        if (screen.getAudioTracks().length) system = new MediaStream(screen.getAudioTracks());
      }
      if (op.camera) { cam = await navigator.mediaDevices.getUserMedia({ video: camConstraints(op) }); got.push(cam); }
      if (op.mic) { mic = await navigator.mediaDevices.getUserMedia({ audio: micConstraints(op) }); got.push(mic); }
      // o som (microfone + som do computador) vai junto com a tela; sem tela, com a câmera
      let audioTrack = null, mixCtx = null;
      if (mic && system) {
        mixCtx = new AudioContext();
        const dest = mixCtx.createMediaStreamDestination();
        mixCtx.createMediaStreamSource(mic).connect(dest);
        mixCtx.createMediaStreamSource(system).connect(dest);
        audioTrack = dest.stream.getAudioTracks()[0];
      } else audioTrack = (mic || system) ? (mic || system).getAudioTracks()[0] : null;
      const parts = [];
      // contagem regressiva
      for (countdown = 3; countdown > 0; countdown--) { render(); await new Promise((r) => setTimeout(r, 1000)); }
      countdown = 0;
      if (screen) parts.push(await recorder(new MediaStream([...screen.getVideoTracks(), ...(audioTrack ? [audioTrack] : [])]), 'tela', 8e6));
      if (cam) parts.push(await recorder(new MediaStream([...cam.getVideoTracks(), ...(!screen && audioTrack ? [audioTrack] : [])]), 'camera', 4e6));
      if (!screen && !cam && audioTrack) parts.push(await recorder(new MediaStream([audioTrack]), 'audio', 0));
      parts.forEach((p) => p.mr.start(1000));
      rec = { parts, streams: got, mixCtx, t0: performance.now(), at: Math.max(S.time, 0), timer: setInterval(tick, 250) };
      // se a pessoa encerrar o compartilhamento pela barra do Windows, a gravação para
      if (screen) screen.getVideoTracks()[0].addEventListener('ended', () => { if (rec) stop(true); });
      render();
    } catch (err) {
      got.forEach((s) => s.getTracks().forEach((t) => t.stop()));
      countdown = 0;
      MC.toast('Não foi possível começar a gravar: ' + (err.name === 'NotAllowedError' ? 'o Windows não deu permissão para a câmera ou o microfone (Configurações > Privacidade).' : err.message), 6000);
      render();
      startPreviews();
    }
  }
  function tick() {
    const el = document.getElementById('recTime');
    if (el && rec) el.textContent = MC.fmtTime((performance.now() - rec.t0) / 1000);
  }
  async function stop(keep) {
    if (!rec) return;
    const r = rec;
    rec = null;
    clearInterval(r.timer);
    const dur = (performance.now() - r.t0) / 1000;
    r.finishing = true;
    MC.toast('Salvando a gravação…');
    const files = await Promise.all(r.parts.map((p) => p.finish(keep && dur > 0.5).then((f) => ({ label: p.label, file: f }))));
    r.streams.forEach((s) => s.getTracks().forEach((t) => t.stop()));
    if (r.mixCtx) r.mixCtx.close();
    render();
    startPreviews();
    if (!keep) return;
    await place(files.filter((f) => f.file));
  }

  /** Coloca a gravação na timeline: tela embaixo, câmera pequena no canto numa trilha acima. */
  async function place(files) {
    if (!files.length) return;
    const media = await MC.importFiles(files.map((f) => f.file), false);
    const byLabel = {};
    files.forEach((f, i) => { byLabel[f.label] = media[i]; });
    const at = MC.duration() > 0 ? MC.duration() : 0;
    const main = byLabel.tela || byLabel.camera || byLabel.audio;
    const mainClip = MC.addMediaToTimeline(main, at);
    if (byLabel.tela && byLabel.camera) {
      MC.edit((p) => {
        const track = MC.addTrack(p, 'video'); // trilha nova fica por cima
        const cam = MC.makeClip('video', byLabel.camera, track.id, mainClip.start);
        cam.length = Math.min(cam.length, mainClip.length + 0.5);
        const ar = p.canvas.w / p.canvas.h;
        cam.transform = Object.assign(cam.transform || {}, { scale: ar >= 1 ? 0.3 : 0.42, x: 0.82, y: ar >= 1 ? 0.78 : 0.84 });
        p.clips.push(cam);
      });
    }
    MC.toast(`Gravação colocada na timeline. Os arquivos ficam em Vídeos\\maincut\\Gravações.`, 5000);
  }

  // ---------- painel ----------
  function html() {
    const op = o();
    if (rec || countdown) {
      return `<div class="panel-head">Gravar</div><div class="panel-body">
        <div class="rec-live">${countdown ? `<div class="rec-count">${countdown}</div><p class="hint">A gravação começa em ${countdown}…</p>`
          : `<div class="rec-dot"></div><div class="rec-time" id="recTime">${MC.fmtTime((performance.now() - rec.t0) / 1000)}</div>
          <p class="hint">Gravando ${[op.screen && 'a tela', op.camera && 'a câmera', op.mic && 'o microfone'].filter(Boolean).join(', ')}.</p>
          <button class="action-btn rec-stop" data-rec="stop">${MC_icon('pause', 14)} Parar e colocar na timeline</button>
          <button class="action-btn" data-rec="discard">Descartar</button>`}</div></div>`;
    }
    if (sources == null && op.screen) loadSources();
    const src = (sources || []);
    return `<div class="panel-head">Gravar</div><div class="panel-body">
      <div class="row"><div class="btn-group rec-what">
        <button data-recopt="screen" class="${op.screen ? 'active' : ''}">${MC_icon('fit', 14)} Tela</button>
        <button data-recopt="camera" class="${op.camera ? 'active' : ''}">${MC_icon('video', 14)} Câmera</button>
        <button data-recopt="mic" class="${op.mic ? 'active' : ''}">${MC_icon('mic', 14)} Microfone</button></div></div>
      ${op.screen ? `<div class="panel-sub" style="display:flex;align-items:center">O que gravar da tela<button class="icon" style="margin-left:auto" data-rec="refresh" title="Atualizar lista">${MC_icon('refresh', 13)}</button></div>
        <div class="rec-sources">${sources == null ? '<p class="hint">Procurando telas e janelas…</p>' : src.map((s) => `<button class="rec-src${s.id === op.source ? ' active' : ''}" data-recsrc="${MC.escape(s.id)}" title="${MC.escape(s.name)}">
          ${s.thumb ? `<img src="${s.thumb}">` : '<div class="rec-nothumb"></div>'}<span>${s.screen ? 'Tela inteira' : MC.escape(s.name)}</span></button>`).join('')}</div>
        ${isWin ? `<div class="row"><label>Som do computador</label><label class="switch"><input type="checkbox" data-recflag="systemAudio" ${op.systemAudio ? 'checked' : ''}><span></span></label></div>` : ''}` : ''}
      ${op.camera ? `<div class="panel-sub">Câmera</div>
        <div class="row"><select data-recdev="cameraId">${devices.cams.length ? devices.cams.map((d) => `<option value="${MC.escape(d.id)}" ${d.id === op.cameraId ? 'selected' : ''}>${MC.escape(d.name)}</option>`).join('') : '<option value="">Nenhuma câmera encontrada</option>'}</select></div>
        <video id="recCamVideo" class="rec-cam" muted playsinline></video>` : ''}
      ${op.mic ? `<div class="panel-sub">Microfone</div>
        <div class="row"><select data-recdev="micId">${devices.mics.length ? devices.mics.map((d) => `<option value="${MC.escape(d.id)}" ${d.id === op.micId ? 'selected' : ''}>${MC.escape(d.name)}</option>`).join('') : '<option value="">Microfone padrão</option>'}</select></div>
        <div class="rec-level"><div id="recMicLevel"></div></div>` : ''}
      <button class="action-btn rec-go" data-rec="start">${MC_icon('play', 14)} Gravar</button>
      <p class="hint">${op.screen && op.camera ? 'A câmera entra pequena no canto, numa trilha própria: dá para mover, mudar o tamanho ou tirar depois. ' : ''}A gravação começa depois de 3 segundos e vai para o fim da timeline. Os arquivos ficam em Vídeos\\maincut\\Gravações.</p>
    </div>`;
  }
  MC.extraPanels = MC.extraPanels || {};
  MC.extraPanels.record = html;

  panel.addEventListener('click', async (e) => {
    if (!isOpen()) return;
    const opt = e.target.closest('[data-recopt]');
    if (opt) { const k = opt.dataset.recopt; prefs[k] = !o()[k]; save(); if (k === 'camera' || k === 'mic') await loadDevices(); render(); startPreviews(); return; }
    const s = e.target.closest('[data-recsrc]');
    if (s) { prefs.source = s.dataset.recsrc; save(); render(); return; }
    const b = e.target.closest('[data-rec]');
    if (!b) return;
    if (b.dataset.rec === 'refresh') { sources = null; loadSources(); }
    if (b.dataset.rec === 'start') start();
    if (b.dataset.rec === 'stop') stop(true);
    if (b.dataset.rec === 'discard') { const r = await window.mc.confirm({ message: 'Descartar esta gravação?', buttons: ['Descartar', 'Continuar gravando'] }); if (r === 0) stop(false); }
  });
  panel.addEventListener('change', (e) => {
    if (!isOpen()) return;
    const t = e.target;
    if (t.dataset.recflag) { prefs[t.dataset.recflag] = t.checked; save(); }
    if (t.dataset.recdev) { prefs[t.dataset.recdev] = t.value; save(); stopPreviews(); startPreviews(); }
  });
  // abrir e sair do painel liga e desliga a câmera e o medidor
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.side-tab')) return;
    setTimeout(async () => {
      if (isOpen()) { await loadDevices(); render(); startPreviews(); } else if (!rec) stopPreviews();
    }, 0);
  });
  MC.recorder = { start, stop, isRecording: () => !!rec };
})();
