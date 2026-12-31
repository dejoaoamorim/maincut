'use strict';
/* maincut — janela de exportação */
(function () {
  const S = MC.state;
  const root = document.getElementById('modalRoot');
  const ENC_LABEL = {
    h264_nvenc: 'Placa de vídeo NVIDIA',
    h264_nvenc_old: 'Placa de vídeo NVIDIA (modelo antigo)',
    h264_qsv: 'Placa de vídeo Intel',
    h264_amf: 'Placa de vídeo AMD',
    libx264: 'Processador (compatível com tudo)',
  };
  let encoders = null;
  const prefs = (() => {
    try { return JSON.parse(localStorage.getItem('mc.export') || '{}'); } catch (_) { return {}; }
  })();
  const opt = Object.assign({ format: 'mp4', res: 1080, quality: 'alta', fps: 30, encoder: 'auto' }, prefs);

  // com um trecho marcado (I / O), exporta só ele, a não ser que a pessoa escolha a timeline inteira
  let whole = false;
  const range = () => (whole ? null : MC.exportRange());
  const exportDuration = () => { const r = range(); return r ? r.end - r.start : MC.duration(); };

  function close() { root.innerHTML = ''; }

  // predefinições de um clique
  const PRESETS = [
    { name: 'Reels / TikTok', desc: '9:16 · 1080p', ratio: '9:16', set: { format: 'mp4', res: 1080, quality: 'alta', fps: 30 } },
    { name: 'YouTube', desc: '16:9 · 1080p', ratio: '16:9', set: { format: 'mp4', res: 1080, quality: 'alta', fps: 30 } },
    { name: 'Instagram feed', desc: '4:5 ou 1:1', ratio: ['4:5', '1:1'], set: { format: 'mp4', res: 1080, quality: 'alta', fps: 30 } },
    { name: 'WhatsApp', desc: '720p leve', set: { format: 'mp4', res: 720, quality: 'leve', fps: 30 } },
  ];
  let chosenPreset = null;
  const presetActive = (p) => chosenPreset === p && Object.entries(p.set).every(([k, v]) => opt[k] === v);
  function presetHint() {
    const p = chosenPreset;
    if (!p || !p.ratio || !presetActive(p)) return '';
    const ratios = [].concat(p.ratio);
    if (ratios.includes(S.project.canvas.preset)) return '';
    return `<p class="hint warn">A tela desta timeline está em ${MC.escape(S.project.canvas.preset)}. Para ${p.name}, mude o formato para ${ratios.join(' ou ')} no painel <b>Tela</b> (ou crie uma versão em outra timeline).</p>`;
  }

  function sizeLabel() {
    const { W, H } = MCEngine.outputSize(S.project.canvas, opt.res);
    return `${W} × ${H}`;
  }

  // correção aprendida: tamanho real / estimado das últimas exportações, por formato e placa
  const FACTOR_KEY = 'mc.exportSizeFactor';
  const factors = (() => {
    try { return JSON.parse(localStorage.getItem(FACTOR_KEY) || '{}'); } catch (_) { return {}; }
  })();
  // placas que travaram numa exportação neste computador: o Automático não usa mais (dá para escolher à mão)
  // (chave nova: até a 0.8.4 timelines grandes não chegavam a começar, e a culpa caía na placa)
  const STALLED_KEY = 'mc.stalledEncoders2';
  let stalled = (() => {
    try { return [].concat(JSON.parse(localStorage.getItem(STALLED_KEY) || '[]')); } catch (_) { return []; }
  })();
  function markStalled(encoder, bad) {
    stalled = stalled.filter((e) => e !== encoder).concat(bad ? encoder : []);
    try { localStorage.setItem(STALLED_KEY, JSON.stringify(stalled)); } catch (_) {}
  }
  // com a aceleração desligada em Configurações, tudo sai pelo processador, sem perder a escolha guardada
  const resolvedEncoder = () => (!S.gpuExport ? 'libx264' : opt.encoder === 'auto' ? (encoders || []).find((e) => !stalled.includes(e)) || 'libx264' : opt.encoder);
  const factorKey = (format, encoder) => format + '|' + (format === 'mp4' || format === 'mov' ? encoder : '');
  function rawEstimate(o = {}) {
    const { W, H } = MCEngine.outputSize(S.project.canvas, opt.res);
    return MCEngine.estimateSize({ W, H, fps: opt.fps, format: opt.format, quality: opt.quality, encoder: resolvedEncoder(), duration: exportDuration(), ...o });
  }
  function estimateLabel() {
    const f = factors[factorKey(opt.format, resolvedEncoder())] || 1;
    return MCEngine.formatSize(rawEstimate({ factor: f }));
  }
  function learnFactor(key, raw, bytes) {
    if (!(raw > 0) || !(bytes > 0) || exportDuration() < 10) return; // vídeos curtos demais distorcem a conta
    const r = Math.min(3, Math.max(0.2, bytes / raw));
    factors[key] = factors[key] ? factors[key] * 0.6 + r * 0.4 : r;
    try { localStorage.setItem(FACTOR_KEY, JSON.stringify(factors)); } catch (_) {}
  }

  /** Procura as placas de vídeo que funcionam (só quando a aceleração está ligada). */
  async function detect() {
    if (S.gpuExport && !encoders) encoders = await window.mc.encoders().catch(() => ['libx264']);
  }
  /** Aceleração pela placa de vídeo, para a janela de Configurações. */
  const failed = new Set(); // deram erro nesta sessão e saíram da lista
  MC.gpu = {
    set(on) {
      S.gpuExport = !!on;
      try { localStorage.setItem('mc.gpuExport', on ? '1' : '0'); } catch (_) {}
    },
    async status() {
      await detect();
      const name = (e) => ENC_LABEL[e].replace('Placa de vídeo ', '');
      const found = (encoders || []).filter((e) => e !== 'libx264');
      return { ok: found.filter((e) => !stalled.includes(e)).map(name), bad: [...found.filter((e) => stalled.includes(e)), ...failed].map(name) };
    },
    /** Dá outra chance às placas que travaram ou falharam. */
    retry() {
      [...stalled].forEach((e) => markStalled(e, false));
      if (failed.size) { encoders = [...failed, ...(encoders || ['libx264'])]; failed.clear(); }
    },
  };

  function rangeRow() {
    const r = MC.exportRange();
    if (!r) return S.project.range ? '<p class="hint warn">O trecho marcado está depois do fim da timeline, então a timeline inteira será exportada.</p>' : '';
    return `<div class="row"><label>Exportar</label><select data-part>
      <option value="range">Trecho marcado (${MC.fmtTime(r.start)} a ${MC.fmtTime(r.end)})</option>
      <option value="whole" ${whole ? 'selected' : ''}>Timeline inteira</option></select></div>`;
  }

  function form() {
    const isAudio = opt.format === 'mp3' || opt.format === 'wav';
    const encOpts = (encoders || ['libx264']).map((e) => `<option value="${e}" ${opt.encoder === e ? 'selected' : ''}>${ENC_LABEL[e] || e}</option>`).join('');
    root.innerHTML = `<div class="modal">
      <header>Exportar<button class="icon" data-x="close">${MC_icon('x', 16)}</button></header>
      <div class="body">
        <div class="export-presets">${PRESETS.map((p, i) => `<button data-preset="${i}" class="${presetActive(p) ? 'active' : ''}"><b>${p.name}</b><span>${p.desc}</span></button>`).join('')}</div>
        ${presetHint()}
        ${rangeRow()}
        <div class="row"><label>Formato</label><select data-o="format">
          <option value="mp4">Vídeo MP4 (recomendado)</option>
          <option value="mov">Vídeo MOV</option>
          <option value="webm">Vídeo WebM</option>
          <option value="mp3">Só o áudio, MP3</option>
          <option value="wav">Só o áudio, WAV</option></select></div>
        ${isAudio ? '' : `
        <div class="row"><label>Resolução</label><select data-o="res">
          ${[[480, '480p'], [720, '720p HD'], [1080, '1080p Full HD'], [1440, '1440p 2K'], [2160, '2160p 4K']].map(([v, l]) => `<option value="${v}" ${opt.res === v ? 'selected' : ''}>${l}</option>`).join('')}
        </select><span class="hint" id="sizeLbl" style="width:90px;text-align:right">${sizeLabel()}</span></div>
        <div class="row"><label>Qualidade</label><select data-o="quality">
          <option value="alta" ${opt.quality === 'alta' ? 'selected' : ''}>Alta</option>
          <option value="media" ${opt.quality === 'media' ? 'selected' : ''}>Média (arquivo menor)</option>
          <option value="leve" ${opt.quality === 'leve' ? 'selected' : ''}>Leve (WhatsApp)</option></select></div>
        <div class="row"><label>Quadros/s</label><select data-o="fps">
          ${[24, 25, 30, 60].map((v) => `<option value="${v}" ${opt.fps === v ? 'selected' : ''}>${v} fps</option>`).join('')}</select></div>
        ${opt.format === 'webm' ? '' : !S.gpuExport ? `<div class="row"><label>Processar com</label><select disabled id="encOff"><option>Processador</option></select></div>
        <p class="hint">A placa de vídeo está desligada em Configurações.</p>` : `<div class="row"><label>Processar com</label><select data-o="encoder">
          <option value="auto" ${opt.encoder === 'auto' ? 'selected' : ''}>Automático (mais rápido disponível)</option>${encOpts}</select></div>`}`}
        <p class="hint">${S.project.timelines && S.project.timelines.length > 1 ? `Exporta a timeline <b>${MC.escape(MC.activeTimelineName())}</b>. ` : ''}Duração: ${MC.fmtTime(exportDuration())}. <span title="Estimativa: o tamanho real depende do conteúdo do vídeo e fica mais preciso a cada exportação.">Tamanho estimado: <b id="estLbl">${estimateLabel()}</b>.</span> Sem marca d'água.</p>
      </div>
      <footer><button class="secondary" data-x="close">Cancelar</button><button class="primary" data-x="go">${MC_icon('download', 16)} Exportar</button></footer>
    </div>`;
    root.querySelector('[data-o="format"]').value = opt.format;
  }

  root.addEventListener('change', (e) => {
    if (e.target.matches('[data-part]')) { whole = e.target.value === 'whole'; form(); return; }
    const k = e.target.dataset.o;
    if (!k) return;
    opt[k] = ['res', 'fps'].includes(k) ? Number(e.target.value) : e.target.value;
    try { localStorage.setItem('mc.export', JSON.stringify(opt)); } catch (_) {}
    if (k === 'format') form();
    const sl = document.getElementById('sizeLbl');
    if (sl) sl.textContent = sizeLabel();
    const el = document.getElementById('estLbl');
    if (el) el.textContent = estimateLabel();
  });

  root.addEventListener('click', (e) => {
    const pb = e.target.closest('[data-preset]');
    if (pb) {
      chosenPreset = PRESETS[Number(pb.dataset.preset)];
      Object.assign(opt, chosenPreset.set);
      try { localStorage.setItem('mc.export', JSON.stringify(opt)); } catch (_) {}
      form();
      return;
    }
    const x = e.target.closest('[data-x]');
    if (!x) return;
    if (x.dataset.x === 'close' || x.dataset.x === 'done') close();
    if (x.dataset.x === 'go') run();
    if (x.dataset.x === 'cancel') window.mc.cancelExport();
    if (x.dataset.x === 'open') { window.mc.openFile(x.dataset.file); close(); }
    if (x.dataset.x === 'folder') { window.mc.showInFolder(x.dataset.file); close(); }
  });

  async function run(givenOutput) {
    const p = S.project;
    const part = range();
    const cut = part ? MCRange.cutProject(p, part, opt.fps) : { project: p };
    const missing = cut.project.clips.some((c) => c.mediaId && S.missing.has(c.mediaId));
    if (missing) { MC.toast('Há arquivos não encontrados no projeto. Localize-os no painel Mídia antes de exportar.', 4500); return { error: 'Há arquivos não encontrados no projeto.' }; }
    const baseName = (p.name || 'video') + (p.timelines && p.timelines.length > 1 ? ' - ' + MC.activeTimelineName() : '')
      + (part ? ' - trecho ' + MC.fmtTime(part.start, false).replace(/:/g, '-') : ''); // vários trechos não se sobrescrevem
    const output = givenOutput || await window.mc.chooseExport(baseName.replace(/[\\/:*?"<>|]/g, '-'), opt.format);
    if (!output) return { cancelled: true };
    MC.pause();
    const { W, H } = MCEngine.outputSize(p.canvas, opt.res);
    root.innerHTML = `<div class="modal"><header>Preparando…</header><div class="body"><p class="hint" id="prepMsg">Desenhando textos e GCs…</p><div class="progress"><div id="prepBar"></div></div></div></div>`;
    const textImages = await MC.prepareGraphics(cut.project, W, H, opt.fps, (pr) => { const b = document.getElementById('prepBar'); if (b) b.style.width = (pr * 100).toFixed(0) + '%'; });
    const encoder = resolvedEncoder();

    root.innerHTML = `<div class="modal"><header>Exportando…</header><div class="body">
      <div class="hint">${MC.escape(output.split(/[\\/]/).pop())}</div>
      <div class="progress"><div id="expBar"></div></div>
      <div class="export-info"><span id="expPct">0%</span><span id="expEta">calculando…</span></div></div>
      <footer><button class="secondary" data-x="cancel">Cancelar</button></footer></div>`;
    const offStage = window.mc.on('export:stage', ({ label, p }) => {
      const h = root.querySelector('.modal header');
      if (h) h.textContent = p >= 1 ? 'Exportando…' : label;
      const bar = document.getElementById('expBar');
      // terminada a etapa, a barra volta a zero: daqui em diante ela é da exportação
      const q = p < 1 ? p : 0;
      if (bar) { bar.style.width = (q * 100).toFixed(1) + '%'; document.getElementById('expPct').textContent = Math.floor(q * 100) + '%'; }
    });
    const off = watchProgress();
    const job = {
      project: MC.clone(cut.project),
      opts: { W, H, fps: opt.fps, format: opt.format, quality: opt.quality, encoder, output, lead: cut.lead, duration: cut.duration },
      textImages,
    };
    const res = await window.mc.runExport(job);
    off();
    offStage();
    if (res.error && !res.cancelled && encoder !== 'libx264' && opt.format !== 'webm') {
      // placa de vídeo falhou ou travou: tenta de novo pelo processador
      MC.toast(res.stalled ? 'A placa de vídeo parou de responder; exportando de novo pelo processador…' : 'A placa de vídeo falhou; exportando pelo processador…', 6000);
      opt.encoder = 'auto';
      if (res.stalled) {
        markStalled(encoder, true);
        try { localStorage.setItem('mc.export', JSON.stringify(opt)); } catch (_) {}
      } else { encoders = (encoders || []).filter((e) => e !== encoder); failed.add(encoder); }
      return runRetry(job);
    }
    if (!res.error && stalled.includes(encoder)) markStalled(encoder, false); // voltou a funcionar (driver novo)
    learnFactor(factorKey(opt.format, encoder), rawEstimate({ encoder }), res.bytes);
    showResult(res, output);
    return res;
  }

  /** Mostra o andamento na janela; devolve a função que para de acompanhar. */
  function watchProgress() {
    const t0 = performance.now();
    const show = (pr, eta) => {
      const hh = root.querySelector('.modal header');
      const bar = document.getElementById('expBar');
      if (!bar) return;
      if (hh && hh.textContent !== 'Exportando…') hh.textContent = 'Exportando…';
      bar.style.width = (pr * 100).toFixed(1) + '%';
      document.getElementById('expPct').textContent = Math.floor(pr * 100) + '%';
      document.getElementById('expEta').textContent = eta;
    };
    show(0, 'calculando…'); // numa segunda tentativa, apaga o andamento da primeira
    let finalizing = false;
    const offs = [
      window.mc.on('export:progress', (pr) => {
        if (finalizing) return;
        const el = (performance.now() - t0) / 1000;
        show(pr, pr >= 0.99 ? 'finalizando o arquivo…' : pr > 0.02 ? 'faltam ~' + MC.fmtTime((el / pr) * (1 - pr), false) : 'calculando…');
      }),
      window.mc.on('export:finalizing', () => { finalizing = true; show(1, 'finalizando o arquivo…'); }),
    ];
    return () => offs.forEach((f) => f());
  }

  async function runRetry(job) {
    const off = watchProgress();
    const res = await window.mc.runExport({ ...job, opts: { ...job.opts, encoder: 'libx264' } });
    off();
    learnFactor(factorKey(opt.format, 'libx264'), rawEstimate({ encoder: 'libx264' }), res.bytes);
    showResult(res, job.opts.output);
    return res;
  }

  function showResult(res, output) {
    if (res.cancelled) { close(); MC.toast('Exportação cancelada.'); return; }
    if (res.error) {
      root.innerHTML = `<div class="modal"><header>Não foi possível exportar</header><div class="body">
        <p>${MC.escape(res.error)}</p><div class="err-details">${MC.escape(res.details || '')}</div></div>
        <footer><button class="primary" data-x="close">Fechar</button></footer></div>`;
      return;
    }
    root.innerHTML = `<div class="modal"><header>Pronto!</header><div class="body">
      <p>O arquivo foi exportado em ${Math.max(1, Math.round(res.seconds))} s${res.bytes ? ` e ficou com <b>${MCEngine.formatSize(res.bytes, false)}</b>` : ''}.</p>
      <p class="hint">${MC.escape(output)}</p></div>
      <footer><button class="secondary" data-x="done">Fechar</button>
      <button class="secondary" data-x="folder" data-file="${MC.escape(output)}">Mostrar na pasta</button>
      <button class="primary" data-x="open" data-file="${MC.escape(output)}">Abrir</button></footer></div>`;
  }

  /** Desenha todos os gráficos (textos, formas, GCs) para a exportação. */
  MC.prepareGraphics = async (p, W, H, fps, onProgress) => {
    const list = p.clips.filter((c) => MC.isGraphic(c.type) && !(MC.trackById(c.trackId) || {}).hidden);
    await MC.preloadGraphicImages(list);
    const out = {};
    for (let i = 0; i < list.length; i++) {
      out[list[i].id] = await MC.renderGraphicFrames(list[i], W, H, fps, (f) => onProgress && onProgress((i + f) / list.length));
      if (i % 20 === 19) await new Promise((r) => setTimeout(r, 0));
    }
    // legendas: um quadro transparente preenche os intervalos entre elas
    if (p.tracks.some((t) => t.subtitles && !t.hidden)) {
      const blank = document.createElement('canvas');
      blank.width = W; blank.height = H;
      out.__blank = blank.toDataURL('image/png');
    }
    return out;
  };

  /** Exporta direto para um arquivo, com as opções dadas (usado pela Automação). Respeita o trecho marcado. */
  MC.exportTo = async (output, o, wholeTimeline = false) => {
    if (!S.project.clips.length) return { error: 'A timeline está vazia.' };
    await detect();
    const keep = { ...opt };
    whole = wholeTimeline;
    Object.assign(opt, o || {});
    try { return await run(output); } finally { Object.assign(opt, keep); if (stalled.includes(opt.encoder)) opt.encoder = 'auto'; }
  };

  MC.openExport = async () => {
    whole = false;
    if (!S.project.clips.length) { MC.toast('Adicione algo à timeline antes de exportar.'); return; }
    if (S.gpuExport && !encoders) {
      form();
      await detect();
      if (!root.innerHTML) return; // a janela foi fechada enquanto testava as placas
    }
    form();
  };
})();
