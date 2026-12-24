'use strict';
/* maincut — painel da esquerda: Mídia, Texto e Tela; importação de arquivos */
(function () {
  const S = MC.state;
  const panel = document.getElementById('leftPanel');
  let current = 'media';
  let importing = 0;

  // ---------- importação ----------
  MC.importFiles = async function (paths, addToTimeline) {
    if (!paths || !paths.length) return [];
    importing += paths.length;
    renderPanel();
    const added = [];
    const errors = [];
    for (const file of paths) {
      try {
        const existing = S.project.media.find((m) => m.path === file || m.origPath === file);
        if (existing) { added.push(existing); continue; }
        const info = await window.mc.probe(file);
        const media = { id: MC.uid(), path: info.path, name: info.name, type: info.type, duration: info.duration, width: info.width, height: info.height, fps: info.fps, hasAudio: info.hasAudio };
        if (info.alpha) { media.alpha = true; media.origPath = info.origPath; } // GIF animado convertido
        MC.edit((p) => {
          p.media.push(media);
          // primeiro vídeo define o formato da tela (se ainda estiver no automático)
          if (p.canvas.auto && media.type === 'video' && media.width && !p.clips.length && p.media.filter((m) => m.type === 'video').length === 1) {
            setCanvasFromMedia(p, media);
          }
        });
        added.push(media);
        loadVisuals(media);
      } catch (err) {
        errors.push(file.split(/[\\/]/).pop());
      } finally {
        importing--;
      }
    }
    importing = Math.max(0, importing);
    if (errors.length) MC.toast(`Não foi possível abrir: ${errors.join(', ')}`, 4000);
    if (addToTimeline) {
      let at = MC.duration();
      if (!S.project.clips.length) at = 0;
      for (const m of added) {
        const c = MC.addMediaToTimeline(m, at);
        if (c && m.type !== 'audio') at = c.start + c.length;
      }
    }
    renderPanel();
    MC.emit('project');
    return added;
  };

  function setCanvasFromMedia(p, media) {
    const r = media.width / media.height;
    let preset = null;
    for (const [k, v] of Object.entries(MC.PRESETS)) if (Math.abs(v.w / v.h - r) < 0.02) preset = k;
    if (preset) Object.assign(p.canvas, { preset, w: MC.PRESETS[preset].w, h: MC.PRESETS[preset].h });
    else {
      const s = 1080 / Math.min(media.width, media.height);
      Object.assign(p.canvas, { preset: 'original', w: Math.round(media.width * s), h: Math.round(media.height * s) });
    }
  }

  MC.loadVisuals = loadVisuals;
  async function loadVisuals(media) {
    if (MC.state.missing.has(media.id)) return;
    if (media.type === 'video') loadProxy(media);
    // miniaturas e onda vêm em paralelo, e cada parte aparece assim que fica pronta;
    // enquanto isso o cartão e o clipe mostram "Carregando…"
    const vis = (S.visuals[media.id] = Object.assign(S.visuals[media.id] || {}, { loading: true }));
    MC.emit('visuals');
    if (current === 'media') renderPanel();
    const parts = media.type === 'image' ? [undefined] : media.type === 'audio' ? ['audio'] : ['thumbs', 'audio'];
    let left = parts.length;
    await Promise.all(parts.map((part) => window.mc.visuals(media.path, media.type, media.duration, part)
      .then((v) => { if (S.visuals[media.id] === vis) Object.assign(vis, v); })
      .catch(() => { /* segue sem miniatura */ })
      .finally(() => {
        if (S.visuals[media.id] !== vis) return; // projeto trocado no meio
        if (--left === 0) delete vis.loading;
        MC.emit('visuals');
        if (current === 'media') renderPanel();
      })));
  }

  // ---------- proxies (cópia leve para a prévia; a exportação usa o original) ----------
  // caminho do arquivo -> { state: 'checking'|'loading'|'ready'|'skip'|'error', p, file }
  const proxies = (MC.proxies = {});
  let proxyRedraw = 0;
  window.mc.on('proxy:progress', ({ file, p }) => {
    const e = proxies[file];
    if (!e || e.state === 'ready') return;
    e.state = 'loading'; e.p = p;
    // o painel redesenha no máximo a cada meio segundo
    if (!proxyRedraw) proxyRedraw = setTimeout(() => { proxyRedraw = 0; if (current === 'media') renderPanel(); }, 500);
  });
  function loadProxy(media) {
    if (media.alpha) return; // GIF convertido já é leve
    const file = media.path;
    if (proxies[file]) return;
    const all = MC.state.proxyMode === 'all';
    const e = (proxies[file] = { state: 'checking', p: 0, file: null, all });
    window.mc.proxy(file, { all, project: S.path }).then((r) => {
      if (proxies[file] !== e) return;
      if (r && r.path) { e.state = 'ready'; e.file = r.path; e.p = 1; }
      else if (r && r.skip) e.state = 'skip';
      else if (r && r.cancelled) { delete proxies[file]; if (e.recheck) loadProxy(media); }
      else e.state = 'error';
      MC.emit('proxy');
      if (current === 'media') renderPanel();
    });
  }
  /** Arquivo que a prévia deve tocar para esta mídia: o proxy, se estiver pronto e ligado. */
  MC.previewPath = (media) => {
    if (!MC.state.useProxies) return media.path;
    const e = proxies[media.path];
    return e && e.state === 'ready' ? e.file : media.path;
  };
  /** Para todas as cópias em andamento (ex.: ao abrir outro projeto). */
  MC.resetProxies = () => {
    MC.resetReverse();
    window.mc.proxyCancel();
    for (const k of Object.keys(proxies)) if (proxies[k].state !== 'ready') delete proxies[k];
  };
  /**
   * Troca entre "só vídeos pesados" e "todos os vídeos". Em "todos", gera a cópia dos vídeos
   * que antes não precisavam; ao voltar para "automático", para as cópias que ainda não terminaram
   * (as prontas continuam valendo).
   */
  MC.setProxyMode = (mode) => {
    S.proxyMode = mode === 'all' ? 'all' : 'auto';
    try { localStorage.setItem('mc.proxyMode', S.proxyMode); } catch (_) {}
    for (const m of S.project.media) {
      if (m.type !== 'video' || m.alpha || S.missing.has(m.id)) continue;
      const e = proxies[m.path];
      if (S.proxyMode === 'all' && (!e || e.state === 'skip')) { delete proxies[m.path]; loadProxy(m); }
      else if (S.proxyMode === 'auto' && e && e.all && (e.state === 'loading' || e.state === 'checking')) {
        // depois de parar, confere de novo pelo critério automático (vídeo pesado continua com proxy)
        e.recheck = true;
        window.mc.proxyCancel(m.path);
      }
    }
    MC.emit('proxy');
    if (current === 'media') renderPanel();
  };
  /** Apaga as cópias guardadas. A prévia volta ao original antes, para nenhuma ficar em uso. */
  MC.clearProxies = async () => {
    const resume = MC.dropReverse(); // as cópias do reverso ficam na mesma pasta
    window.mc.proxyCancel();
    for (const k of Object.keys(proxies)) delete proxies[k];
    MC.emit('proxy');
    if (current === 'media') renderPanel();
    await new Promise((r) => setTimeout(r, 300)); // tempo de a prévia soltar os arquivos
    return window.mc.proxyClear(S.path).finally(resume);
  };
  function proxyBadge(m) {
    if (m.type !== 'video') return '';
    const e = proxies[m.path];
    if (!e) return '';
    if (e.state === 'checking') return '<span class="proxy-tag busy" title="Conferindo se este vídeo precisa de uma cópia leve para a prévia.">Proxy…</span>';
    if (e.state === 'skip') return '<span class="proxy-tag none" title="Este vídeo já é leve para a prévia (até Full HD, H.264), então a prévia usa o arquivo original. Para gerar proxy mesmo assim, escolha Todos ao lado de Proxy, embaixo da prévia.">Original</span>';
    if (e.state === 'loading') return `<span class="proxy-tag busy" title="Gerando uma cópia leve para a prévia ficar fluida. A exportação usa o arquivo original.">Proxy ${Math.round(e.p * 100)}%</span>`;
    if (e.state === 'ready') return `<span class="proxy-tag${MC.state.useProxies ? '' : ' off'}" title="${MC.state.useProxies ? 'A prévia usa uma cópia leve deste vídeo. A exportação usa o arquivo original.' : 'Proxy pronto, mas desligado na prévia.'}">Proxy</span>`;
    if (e.state === 'error') return '<span class="proxy-tag err" title="Não foi possível gerar a cópia leve. A prévia usa o arquivo original.">Sem proxy</span>';
    return '';
  }

  // ---------- painéis ----------
  function mediaPanel() {
    const used = MC.usedMediaIds(S.project);
    const items = S.project.media.map((m) => {
      const v = S.visuals[m.id] || {};
      let thumb;
      if (m.type === 'audio') thumb = `<div class="thumb audio" style="${v.wave ? `background-image:url('${MC.fileUrl(v.wave)}')` : ''}">${v.wave ? '' : MC_icon('music', 26)}</div>`;
      else if (v.strip && v.grid) {
        // um quadro do vídeo, no formato dele (sem esticar), centralizado no cartão
        const g = v.grid;
        const i = Math.min(g.count - 1, Math.round(g.count * 0.2));
        const col = i % g.cols, row = Math.floor(i / g.cols);
        const pos = (n, total) => (total > 1 ? (n / (total - 1)) * 100 : 0).toFixed(3) + '%';
        const wide = g.fw / g.fh >= 16 / 9;
        thumb = `<div class="thumb"><div class="frame" style="${wide ? 'width:100%' : 'height:100%'};aspect-ratio:${g.fw.toFixed(2)}/${g.fh.toFixed(2)};background-image:url('${MC.fileUrl(v.strip)}');background-size:${g.cols * 100}% ${g.rows * 100}%;background-position:${pos(col, g.cols)} ${pos(row, g.rows)}"></div></div>`;
      } else if (v.strip) thumb = `<div class="thumb" style="background-image:url('${MC.fileUrl(v.strip)}');background-size:${m.type === 'video' ? '1000% 100%' : 'cover'};background-position:${m.type === 'video' ? '22% 0' : 'center'}"></div>`;
      else if (v.loading) thumb = `<div class="thumb loading-vis" title="Gerando as miniaturas. O vídeo já pode ser usado na timeline e na prévia.">${MC_icon(m.type === 'image' ? 'image' : 'video', 22)}<span>Carregando…</span></div>`;
      else thumb = `<div class="thumb">${MC_icon(m.type === 'image' ? 'image' : 'video', 26)}</div>`;
      const dur = m.type === 'image' ? 'Imagem' : MC.fmtTime(m.duration, false);
      const missing = S.missing.has(m.id) ? `<div class="missing">Arquivo não encontrado<br>clique para localizar</div>` : '';
      return `<div class="media-card${used.has(m.id) ? ' in-use' : ''}" draggable="true" data-id="${m.id}" title="${MC.escape(m.path)}">
        ${thumb}<span class="dur">${dur}</span>${proxyBadge(m)}
        <span class="used-tag" title="Este arquivo está em uso na timeline.">Usando</span>
        <button class="add" data-mact="add" title="Adicionar à timeline">${MC_icon('plus', 14)}</button>
        <button class="rm" data-mact="remove" title="Remover do projeto">${MC_icon('x', 12)}</button>
        <div class="meta">${MC.escape(m.name)}</div>${missing}</div>`;
    }).join('');
    return `<div class="panel-head">Mídia</div>
      <div class="panel-body">
        <button class="import-btn" data-pact="import">${MC_icon('upload', 18)} Importar arquivos</button>
        ${importing ? `<div class="loading">Lendo ${importing} arquivo(s)…</div>` : ''}
        <div class="media-grid">${items}</div>
        ${S.project.media.length ? '<p class="hint" style="margin-top:12px">Arraste para a timeline ou clique no + para adicionar no cursor.</p>' : '<p class="hint" style="margin-top:12px">Vídeos, áudios e imagens. Você também pode arrastar arquivos do Explorer para qualquer lugar da janela.</p>'}
      </div>`;
  }

  const TEXT_PRESETS = [
    { name: 'Título', sample: 'Título', text: { size: 110, bold: true }, y: 0.5 },
    { name: 'Subtítulo', sample: 'Subtítulo', text: { size: 64, bold: false }, y: 0.62 },
    { name: 'Legenda', sample: 'Legenda com contorno', text: { size: 54, bold: true, strokeWidth: 4, shadow: false }, y: 0.86 },
    { name: 'Tarja azul', sample: 'Nome e cargo', text: { size: 52, bold: true, bg: true, bgColor: '#004aad', shadow: false, align: 'left' }, y: 0.82, x: 0.3 },
    { name: 'Chamada amarela', sample: 'URGENTE', text: { size: 60, bold: true, bg: true, bgColor: '#ffd400', color: '#111111', shadow: false, font: 'Arial Black' }, y: 0.18 },
    { name: 'Tarja escura', sample: 'Manhuaçu · MG', text: { size: 44, bold: false, bg: true, bgColor: '#000000', bgOpacity: 0.65, shadow: false }, y: 0.9 },
  ];

  function textPanel() {
    return `<div class="panel-head">Texto</div>
      <div class="panel-body">
        <div class="text-presets">
          ${TEXT_PRESETS.map((p, i) => {
            const t = Object.assign(MC.defaultText(), p.text);
            const st = `font-family:'${t.font}';font-weight:${t.bold ? 700 : 400};font-size:${Math.min(22, t.size / 3.2)}px;color:${t.color};${t.bg ? `background:${t.bgColor};` : ''}${t.strokeWidth ? `-webkit-text-stroke:1px ${t.stroke};` : ''}`;
            return `<button class="text-preset" data-preset="${i}"><span class="sample" style="${st}">${MC.escape(p.sample)}</span><div class="hint" style="margin-top:4px">${p.name}</div></button>`;
          }).join('')}
        </div>
        <p class="hint" style="margin-top:12px">O texto entra na posição do cursor. Edite o conteúdo e o estilo no painel da direita, e arraste na prévia para posicionar.</p>
        <div class="panel-sub">Formas</div>
        <div class="shape-grid">${Object.entries(MC.SHAPES).map(([k, sh]) => `<button data-shape-add="${k}" title="${sh.name}"><span class="shape-sample" style="${shapeSampleCss(sh)}"></span><small>${sh.name}</small></button>`).join('')}</div>
        <div class="panel-sub">Adesivos</div>
        <div class="sticker-grid">${STICKERS.map((s) => `<button data-sticker="${s}">${s}</button>`).join('')}</div>
        <p class="hint">Para juntar texto, formas e imagens num GC, selecione os itens e aperte <kbd>Ctrl+G</kbd>.</p>
      </div>`;
  }

  const STICKERS = ['📍', '🔴', '⭐', '🔥', '👉', '👇', '✅', '❌', '⚠️', '📢', '🎉', '❤️', '👍', '🙏', '😂', '😮', '💡', '📅', '⏰', '📞', '📷', '🎵', '🏆', '⚽'];
  function shapeSampleCss(sh) {
    const s = sh.shape;
    const w = Math.min(54, Math.max(8, s.w / 20)), h = Math.min(30, Math.max(3, s.h / (s.kind === 'line' ? 1.5 : 8)));
    return `width:${s.kind === 'circle' ? 26 : w}px;height:${s.kind === 'circle' ? 26 : s.kind === 'line' ? 3 : h}px;background:${s.color === '#ffffff' ? '#e8ebf0' : s.color};border-radius:${s.kind === 'circle' ? '50%' : Math.min(14, (s.radius || 0) / 3) + 'px'};opacity:${sh.opacity || 1}`;
  }

  // ---------- modelos de GC ----------
  let tplCat = '';
  function templatesPanel() {
    const all = MC.allTemplates();
    const cats = MC.GC_CATEGORIES.filter((c) => all.some((t) => t.category === c));
    const list = tplCat ? all.filter((t) => t.category === tplCat) : all;
    return `<div class="panel-head">Modelos de GC</div>
      <div class="panel-body">
        <div class="chips"><button data-tcat="" class="${!tplCat ? 'active' : ''}">Todos</button>${cats.map((c) => `<button data-tcat="${MC.escape(c)}" class="${tplCat === c ? 'active' : ''}">${MC.escape(c)}</button>`).join('')}</div>
        <div class="tpl-grid">${list.map((t) => `<div class="tpl-card" data-tpl="${t.id}" title="Clique para inserir no cursor">
            <img src="${MC.templateThumb(t)}" alt="">
            <div class="meta"><b>${MC.escape(t.name)}</b><span>${t.builtin ? 'maincut' : MC.escape(t.category || '')}${t.shared ? ' · <em class="tpl-team">equipe</em>' : ''}</span></div>
            ${t.builtin ? '' : `${t.readOnly ? '' : `<button class="rm" data-tdel="${t.id}" title="${t.shared ? 'Apagar da pasta da equipe' : 'Apagar modelo'}">${MC_icon('x', 12)}</button>`}<button class="ex" data-texp="${t.id}" title="Exportar este modelo (.gcpack)">${MC_icon('download', 12)}</button>`}
          </div>`).join('')}</div>
        <div class="row" style="margin-top:12px"><div class="btn-group">
          <button data-tact="import">${MC_icon('upload', 14)} Importar .gcpack</button>
          <button data-tact="exportAll" ${all.some((t) => !t.builtin && !t.shared) ? '' : 'disabled'}>${MC_icon('download', 14)} Exportar meus modelos</button>
        </div></div>
        <div class="panel-sub" style="margin-top:14px">Pasta da equipe</div>
        ${sharedInfo && sharedInfo.dir ? `<p class="hint tpl-folder" title="${MC.escape(sharedInfo.dir)}">${sharedInfo.available ? MC_icon('folder', 13) : '⚠'} ${MC.escape(sharedInfo.dir)}</p>
          ${sharedInfo.available ? '' : '<p class="hint warn">A pasta não está acessível agora (rede ou Google Drive desconectado). Os modelos dela voltam quando ela estiver disponível.</p>'}
          <div class="row"><div class="btn-group"><button data-tact="sharedRefresh">${MC_icon('refresh', 13)} Atualizar</button><button data-tact="sharedChoose">Trocar pasta</button><button data-tact="sharedClear">Desligar</button></div></div>`
          : `<p class="hint" style="margin-top:0">Escolha uma pasta na rede ou do Google Drive (sincronizada no computador) que todos os colegas usam. Os modelos salvos "para a equipe" aparecem no maincut de todo mundo.</p>
          <button class="action-btn" data-tact="sharedChoose">${MC_icon('folder', 14)} Escolher a pasta da equipe</button>`}
        <p class="hint">Para criar um modelo: selecione textos, formas e imagens na timeline, agrupe com <kbd>Ctrl+G</kbd> e use "Salvar como modelo de GC" no painel da direita.</p>
      </div>`;
  }
  let sharedInfo = null;
  async function refreshShared() {
    sharedInfo = await window.mc.templatesSharedGet().catch(() => null);
    if (MC.loadTemplates) await MC.loadTemplates(); // na abertura, templates.js ainda vai carregar a lista
    if (current === 'templates') renderPanel();
  }
  MC.sharedTemplatesInfo = () => sharedInfo;
  refreshShared();

  function canvasPanel() {
    const cv = S.project.canvas;
    const ratios = Object.entries(MC.PRESETS).map(([k, v]) => {
      const r = v.w / v.h;
      const w = r >= 1 ? 30 : 30 * r, h = r >= 1 ? 30 / r : 30;
      return `<button class="ratio-btn${cv.preset === k ? ' active' : ''}" data-ratio="${k}"><span class="shape" style="width:${w}px;height:${h}px"></span><b>${k}</b>${v.label}</button>`;
    }).join('');
    const firstVideo = S.project.media.find((m) => m.type === 'video' || m.type === 'image');
    return `<div class="panel-head">Tela</div>
      <div class="panel-body">
        <div class="section" style="padding:0 0 14px;border:0"><h4>Formato</h4>
          <div class="preset-grid">${ratios}
            <button class="ratio-btn${cv.preset === 'original' ? ' active' : ''}" data-ratio="original" ${firstVideo ? '' : 'disabled'}><span class="shape" style="width:26px;height:18px;border-style:dashed"></span><b>Original</b>do 1º vídeo</button>
          </div>
          <p class="hint">Tamanho de trabalho: ${cv.w} × ${cv.h}</p>
        </div>
        <div class="section" style="padding:12px 0;border-top:1px solid var(--line);border-bottom:0"><h4>Fundo</h4>
          <div class="row"><label>Cor de fundo</label><input type="color" data-canvas="bg" value="${cv.bg}"><span class="hint">${cv.bg.toUpperCase()}</span></div>
          <div class="row"><label>Desfoque de fundo</label><label class="switch"><input type="checkbox" data-canvas="bgBlur" ${cv.bgBlur ? 'checked' : ''}><span></span></label></div>
          <p class="hint">O desfoque preenche as bordas com o próprio vídeo desfocado, ótimo para colocar vídeo horizontal em formato vertical (vale para a trilha de vídeo mais baixa).</p>
        </div>
      </div>`;
  }

  // ---------- transições ----------
  let trDur = (() => { try { return Number(localStorage.getItem('mc.trDur')) || 0.8; } catch (_) { return 0.8; } })();
  const trTargets = () => MC.selectedClips().filter((c) => c.type === 'video' || c.type === 'image');
  const prevOf = (c) => S.project.clips.find((o) => o.id !== c.id && o.trackId === c.trackId && (o.type === 'video' || o.type === 'image') && Math.abs(o.start + o.length - c.start) < 0.05);
  function transitionsPanel() {
    const sel = trTargets();
    const cur = sel.length === 1 && sel[0].transition ? sel[0].transition.type : null;
    const any = sel.some((c) => c.transition);
    return `<div class="panel-head">Transições</div>
      <div class="panel-body">
        <p class="hint" style="margin-top:0">${sel.length ? `Clique numa transição para aplicar na entrada ${sel.length === 1 ? 'do clipe selecionado' : `dos ${sel.length} clipes selecionados`}.` : 'Selecione na timeline o clipe que <b>entra</b> (o segundo do corte) e clique numa transição.'}</p>
        <div class="trans-grid">${Object.entries(MCTrans.TRANSITIONS).map(([k, t]) => `<button class="trans-card${cur === k ? ' active' : ''}" data-tr="${k}"><div class="demo"><i></i></div>${t.name}</button>`).join('')}</div>
        <div class="row" style="margin-top:14px"><label>Duração</label>
          <input type="range" data-trdur min="0.2" max="2" step="0.1" value="${trDur}"><span class="hint" style="width:36px;text-align:right" id="trDurVal">${trDur.toFixed(1)}s</span></div>
        <button class="action-btn" data-tract="all" ${sel.length === 1 && cur ? '' : 'disabled'} title="Usa a transição do clipe selecionado em todos os cortes da mesma trilha">Aplicar em todos os cortes da trilha</button>
        <button class="action-btn" data-tract="remove" ${any ? '' : 'disabled'}>${MC_icon('x', 14)} Remover transição</button>
        <p class="hint" style="margin-top:12px">A transição acontece no corte entre o clipe anterior e o selecionado, na mesma trilha. Dissolver, deslizar, empurrar, cortina e zoom seguram por um instante o último quadro do clipe que sai e o primeiro do que entra.</p>
      </div>`;
  }
  function applyTransition(type) {
    const sel = trTargets();
    if (!sel.length) { MC.toast('Selecione na timeline o clipe que entra (o segundo do corte).', 3500); return; }
    MC.edit(() => sel.forEach((c) => { c.transition = { type, dur: trDur }; }));
    const alone = sel.filter((c) => !prevOf(c)).length;
    if (alone) MC.toast(alone === sel.length ? 'Não há clipe colado antes na mesma trilha: a transição vale como entrada sobre o fundo.' : 'Alguns clipes não têm vizinho colado antes: neles a transição vale como entrada.', 4500);
    else MC.toast(`Transição "${MCTrans.TRANSITIONS[type].name}" aplicada.`);
    renderPanel();
  }

  function renderPanel() {
    // painéis que moram em outros arquivos (legendas) se registram em MC.extraPanels
    const extra = MC.extraPanels && MC.extraPanels[current];
    if (extra) { const keep = panel.querySelector('.panel-body'); const top = keep ? keep.scrollTop : 0; panel.innerHTML = extra(); const nb = panel.querySelector('.panel-body'); if (nb) nb.scrollTop = top; return; }
    panel.innerHTML = current === 'media' ? mediaPanel() : current === 'text' ? textPanel() : current === 'templates' ? templatesPanel() : current === 'transitions' ? transitionsPanel() : canvasPanel();
  }
  MC.renderLeftPanel = renderPanel;
  MC.leftPanelCurrent = () => current;
  MC.showLeftPanel = (name) => {
    current = name;
    document.querySelectorAll('.side-tab').forEach((x) => x.classList.toggle('active', x.dataset.panel === name));
    renderPanel();
  };

  // ---------- eventos ----------
  document.getElementById('sidebar').addEventListener('click', (e) => {
    const b = e.target.closest('.side-tab');
    if (!b) return;
    current = b.dataset.panel;
    document.querySelectorAll('.side-tab').forEach((x) => x.classList.toggle('active', x === b));
    renderPanel();
  });

  panel.addEventListener('click', async (e) => {
    const trb = e.target.closest('[data-tr]');
    if (trb) { applyTransition(trb.dataset.tr); return; }
    const tra = e.target.closest('[data-tract]');
    if (tra) {
      const sel = trTargets();
      if (tra.dataset.tract === 'remove') MC.edit(() => sel.forEach((c) => { delete c.transition; }));
      if (tra.dataset.tract === 'all' && sel[0] && sel[0].transition) {
        const t = MC.clone(sel[0].transition);
        let n = 0;
        MC.edit(() => S.project.clips.forEach((c) => { if (c.trackId === sel[0].trackId && (c.type === 'video' || c.type === 'image') && prevOf(c)) { c.transition = MC.clone(t); n++; } }));
        MC.toast(`Transição aplicada em ${n} corte(s).`);
      }
      renderPanel();
      return;
    }
    if (e.target.closest('[data-pact="import"]')) {
      const files = await window.mc.openMediaDialog();
      MC.importFiles(files, false);
      return;
    }
    const card = e.target.closest('.media-card');
    if (card) {
      const m = MC.mediaById(card.dataset.id);
      if (S.missing.has(m.id)) { MC.relinkMedia(m); return; }
      const act = e.target.closest('[data-mact]');
      if (act && act.dataset.mact === 'add') MC.addMediaToTimeline(m);
      if (act && act.dataset.mact === 'remove') {
        await removeMedia(m);
      }
      return;
    }
    const shp = e.target.closest('[data-shape-add]');
    if (shp) {
      const def = MC.SHAPES[shp.dataset.shapeAdd];
      MC.edit((p) => {
        const track = MC.trackWithRoom(p, 'text', S.time, 4);
        const clip = MC.makeClip('shape', null, track.id, S.time);
        clip.shape = Object.assign(MC.defaultShape(), MC.clone(def.shape));
        if (def.opacity) clip.opacity = def.opacity;
        clip.transform.y = def.shape.w >= 1900 ? 0.9 : 0.5;
        if (MC.overlaps(track.id, clip.start, clip.start + clip.length)) clip.start = MC.freeSpot(track.id, clip.start, clip.length);
        p.clips.push(clip);
        S.selection = new Set([clip.id]);
      });
      MC.emit('selection');
      return;
    }
    const stk = e.target.closest('[data-sticker]');
    if (stk) {
      MC.edit((p) => {
        const track = MC.trackWithRoom(p, 'text', S.time, 4);
        const clip = MC.makeClip('text', null, track.id, S.time);
        Object.assign(clip.text, { content: stk.dataset.sticker, font: 'Segoe UI Emoji', size: 180, bold: false, shadow: false });
        clip.transform.y = 0.5;
        clip.anim.in = { type: 'pop', dur: 0.4 };
        if (MC.overlaps(track.id, clip.start, clip.start + clip.length)) clip.start = MC.freeSpot(track.id, clip.start, clip.length);
        p.clips.push(clip);
        S.selection = new Set([clip.id]);
      });
      MC.emit('selection');
      return;
    }
    const tc = e.target.closest('[data-tcat]');
    if (tc) { tplCat = tc.dataset.tcat; renderPanel(); return; }
    const tdel = e.target.closest('[data-tdel]');
    if (tdel) {
      const t = MC.allTemplates().find((x) => x.id === tdel.dataset.tdel);
      if (t && t.shared) {
        const r2 = await window.mc.confirm({ message: `Apagar "${t.name}" da pasta da equipe?`, detail: 'O modelo some do maincut de todos os colegas. Os GCs já usados nos projetos não mudam.', buttons: ['Apagar para todos', 'Cancelar'] });
        if (r2 === 0) { await window.mc.templatesDelete(t.id, true); await MC.loadTemplates(); }
        return;
      }
      const r = await window.mc.confirm({ message: `Apagar o modelo "${t ? t.name : ''}"?`, detail: 'Os GCs já usados nos projetos não mudam.', buttons: ['Apagar', 'Cancelar'] });
      if (r === 0) { await window.mc.templatesDelete(tdel.dataset.tdel); await MC.loadTemplates(); }
      return;
    }
    const texp = e.target.closest('[data-texp]');
    if (texp) {
      const t = MC.allTemplates().find((x) => x.id === texp.dataset.texp);
      const out = await window.mc.templatesExport([t], t.name);
      if (out) MC.toast('Modelo exportado: ' + out.split(/[\\/]/).pop());
      return;
    }
    const tact = e.target.closest('[data-tact]');
    if (tact && tact.dataset.tact === 'import') {
      const n = await window.mc.templatesImport();
      if (n) { await MC.loadTemplates(); MC.toast(`${n} modelo(s) importado(s).`); }
      return;
    }
    if (tact && tact.dataset.tact === 'sharedChoose') {
      const r = await window.mc.templatesSharedChoose();
      if (r && r.readOnlyFolder) MC.toast('O maincut não tem permissão para gravar nessa pasta. Escolha outra.', 4500);
      else if (r) { await refreshShared(); MC.toast('Pasta da equipe ligada. Os modelos dela aparecem aqui.'); }
      return;
    }
    if (tact && tact.dataset.tact === 'sharedClear') { await window.mc.templatesSharedClear(); await refreshShared(); return; }
    if (tact && tact.dataset.tact === 'sharedRefresh') { await refreshShared(); MC.toast('Lista de modelos atualizada.'); return; }
    if (tact && tact.dataset.tact === 'exportAll') {
      const mine = MC.allTemplates().filter((t) => !t.builtin && !t.shared);
      const out = await window.mc.templatesExport(mine, 'Meus modelos maincut');
      if (out) MC.toast(`${mine.length} modelo(s) exportado(s).`);
      return;
    }
    const tcard = e.target.closest('[data-tpl]');
    if (tcard) {
      const t = MC.allTemplates().find((x) => x.id === tcard.dataset.tpl);
      if (t) MC.insertTemplate(t);
      return;
    }
    const tp = e.target.closest('[data-preset]');
    if (tp) {
      const pr = TEXT_PRESETS[Number(tp.dataset.preset)];
      MC.edit((p) => {
        const track = MC.trackWithRoom(p, 'text', S.time, 4);
        const clip = MC.makeClip('text', null, track.id, S.time);
        Object.assign(clip.text, pr.text, { content: pr.sample });
        clip.transform.y = pr.y;
        if (pr.x) clip.transform.x = pr.x;
        if (MC.overlaps(track.id, clip.start, clip.start + clip.length)) clip.start = MC.freeSpot(track.id, clip.start, clip.length);
        p.clips.push(clip);
        S.selection = new Set([clip.id]);
      });
      MC.emit('selection');
      MC.emit('focusText');
      return;
    }
    const rb = e.target.closest('[data-ratio]');
    if (rb) {
      const k = rb.dataset.ratio;
      MC.edit((p) => {
        p.canvas.auto = false;
        if (k === 'original') {
          const m = p.media.find((x) => x.type === 'video' || x.type === 'image');
          if (m) setCanvasFromMedia(p, m);
        } else Object.assign(p.canvas, { preset: k, w: MC.PRESETS[k].w, h: MC.PRESETS[k].h });
      });
      MC.emit('project');
      renderPanel();
    }
  });

  panel.addEventListener('input', (e) => {
    if (e.target.dataset.trdur !== undefined) {
      trDur = Number(e.target.value);
      try { localStorage.setItem('mc.trDur', String(trDur)); } catch (_) {}
      document.getElementById('trDurVal').textContent = trDur.toFixed(1) + 's';
      // muda também a duração das transições dos clipes selecionados
      const sel = trTargets().filter((c) => c.transition);
      if (sel.length) MC.live(() => sel.forEach((c) => { c.transition.dur = trDur; }));
      return;
    }
    const k = e.target.dataset.canvas;
    if (!k) return;
    if (k === 'bg') MC.live((p) => { p.canvas.bg = e.target.value; });
  });
  panel.addEventListener('change', (e) => {
    if (e.target.dataset.trdur !== undefined) { MC.endEdit(); return; }
    const k = e.target.dataset.canvas;
    if (!k) return;
    if (k === 'bgBlur') MC.edit((p) => { p.canvas.bgBlur = e.target.checked; });
    else MC.endEdit();
    renderPanel();
  });

  async function removeMedia(m) {
    const used = MC.allClips(S.project).filter((c) => c.mediaId === m.id || (c.layers || []).some((l) => l.mediaId === m.id)).length;
    if (used) {
      const r = await window.mc.confirm({ message: `Apagar "${m.name}" do projeto?`, detail: `${used} clipe(s) usam este arquivo e também serão removidos (em todas as timelines). O arquivo no computador não é apagado.`, buttons: ['Apagar', 'Cancelar'] });
      if (r !== 0) return;
    }
    MC.edit((p) => { p.media = p.media.filter((x) => x.id !== m.id); MC.removeMediaEverywhere(p, m.id); });
    for (const id of [...S.selection]) if (!MC.clipById(id)) S.selection.delete(id);
    MC.emit('selection');
    renderPanel();
  }

  // ---------- botão direito na mídia ----------
  panel.addEventListener('contextmenu', async (e) => {
    const card = e.target.closest('.media-card');
    if (!card) return;
    e.preventDefault();
    const m = MC.mediaById(card.dataset.id);
    // confere na hora: o arquivo pode ter sido movido (ou devolvido) com o projeto aberto
    const [exists] = await window.mc.mediaExists([m.path]);
    if (exists === S.missing.has(m.id)) {
      if (exists) { S.missing.delete(m.id); if (!S.visuals[m.id]) loadVisuals(m); } else S.missing.add(m.id);
      MC.emit('project');
      MC.emit('change');
    }
    MC.menu(e.clientX, e.clientY, [
      { label: 'Localizar arquivo…', disabled: exists, action: () => MC.relinkMedia(m) },
      '-',
      { label: 'Apagar do projeto', danger: true, action: () => removeMedia(m) },
    ]);
  });

  panel.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.media-card');
    if (!card) return;
    e.dataTransfer.setData('mc/media', card.dataset.id);
    e.dataTransfer.effectAllowed = 'copy';
  });

  MC.on('project', renderPanel);
  MC.on('selection', () => { if (current === 'transitions') renderPanel(); });
  document.addEventListener('click', (e) => { const t = e.target.closest('.side-tab'); if (t && t.dataset.panel === 'templates') refreshShared(); });
  MC.on('templates', () => { if (current === 'templates') renderPanel(); });
  // liga/desliga o selo "Usando" sem redesenhar o painel
  MC.on('change', (d) => {
    if (current !== 'media' || (d && d.live)) return;
    const used = MC.usedMediaIds(S.project);
    panel.querySelectorAll('.media-card').forEach((el) => el.classList.toggle('in-use', used.has(el.dataset.id)));
  });
  MC.on('change', (d) => { if (current === 'canvas' && !(d && d.live)) renderPanel(); });
  renderPanel();
})();
