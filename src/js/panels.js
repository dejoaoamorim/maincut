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
        const existing = S.project.media.find((m) => m.path === file);
        if (existing) { added.push(existing); continue; }
        const info = await window.mc.probe(file);
        const media = { id: MC.uid(), path: info.path, name: info.name, type: info.type, duration: info.duration, width: info.width, height: info.height, fps: info.fps, hasAudio: info.hasAudio };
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
    try {
      const v = await window.mc.visuals(media.path, media.type, media.duration);
      S.visuals[media.id] = v;
      MC.emit('visuals');
      if (current === 'media') renderPanel();
    } catch (_) { /* segue sem miniatura */ }
  }

  // ---------- painéis ----------
  function mediaPanel() {
    const items = S.project.media.map((m) => {
      const v = S.visuals[m.id] || {};
      let thumb;
      if (m.type === 'audio') thumb = `<div class="thumb audio" style="${v.wave ? `background-image:url('${MC.fileUrl(v.wave)}')` : ''}">${v.wave ? '' : MC_icon('music', 26)}</div>`;
      else if (v.strip) thumb = `<div class="thumb" style="background-image:url('${MC.fileUrl(v.strip)}');background-size:${m.type === 'video' ? '1000% 100%' : 'cover'};background-position:${m.type === 'video' ? '22% 0' : 'center'}"></div>`;
      else thumb = `<div class="thumb">${MC_icon(m.type === 'image' ? 'image' : 'video', 26)}</div>`;
      const dur = m.type === 'image' ? 'Imagem' : MC.fmtTime(m.duration, false);
      const missing = S.missing.has(m.id) ? `<div class="missing">Arquivo não encontrado<br>clique para localizar</div>` : '';
      return `<div class="media-card" draggable="true" data-id="${m.id}" title="${MC.escape(m.path)}">
        ${thumb}<span class="dur">${dur}</span>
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
      </div>`;
  }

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

  function renderPanel() {
    panel.innerHTML = current === 'media' ? mediaPanel() : current === 'text' ? textPanel() : canvasPanel();
  }

  // ---------- eventos ----------
  document.getElementById('sidebar').addEventListener('click', (e) => {
    const b = e.target.closest('.side-tab');
    if (!b) return;
    current = b.dataset.panel;
    document.querySelectorAll('.side-tab').forEach((x) => x.classList.toggle('active', x === b));
    renderPanel();
  });

  panel.addEventListener('click', async (e) => {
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
        const used = MC.allClips(S.project).filter((c) => c.mediaId === m.id).length;
        if (used) {
          const r = await window.mc.confirm({ message: `Remover "${m.name}" do projeto?`, detail: `${used} clipe(s) usam este arquivo e também serão removidos (em todas as timelines).`, buttons: ['Remover', 'Cancelar'] });
          if (r !== 0) return;
        }
        MC.edit((p) => { p.media = p.media.filter((x) => x.id !== m.id); MC.removeMediaEverywhere(p, m.id); });
        renderPanel();
      }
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
    const k = e.target.dataset.canvas;
    if (!k) return;
    if (k === 'bg') MC.live((p) => { p.canvas.bg = e.target.value; });
  });
  panel.addEventListener('change', (e) => {
    const k = e.target.dataset.canvas;
    if (!k) return;
    if (k === 'bgBlur') MC.edit((p) => { p.canvas.bgBlur = e.target.checked; });
    else MC.endEdit();
    renderPanel();
  });

  panel.addEventListener('dragstart', (e) => {
    const card = e.target.closest('.media-card');
    if (!card) return;
    e.dataTransfer.setData('mc/media', card.dataset.id);
    e.dataTransfer.effectAllowed = 'copy';
  });

  MC.on('project', renderPanel);
  MC.on('change', (d) => { if (current === 'canvas' && !(d && d.live)) renderPanel(); });
  renderPanel();
})();
