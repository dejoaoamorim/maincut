'use strict';
/* maincut — painel da direita: propriedades do clipe selecionado */
(function () {
  const S = MC.state;
  const box = document.getElementById('inspector');
  let tab = null;

  const pct = (v) => Math.round(v) + '%';
  const sign = (v) => (v > 0 ? '+' : '') + Math.round(v);

  /** Controles numéricos: get/set em unidades da interface. */
  const CTL = {
    x: { get: (c) => c.transform.x * 100, set: (c, v) => (c.transform.x = v / 100), fmt: pct, min: -50, max: 150, step: 0.5 },
    y: { get: (c) => c.transform.y * 100, set: (c, v) => (c.transform.y = v / 100), fmt: pct, min: -50, max: 150, step: 0.5 },
    scale: { get: (c) => (c.transform.scale || 1) * 100, set: (c, v) => (c.transform.scale = Math.max(0.01, v / 100)), fmt: pct, min: 5, max: 400, step: 1 },
    rotation: { get: (c) => c.transform.rotation || 0, set: (c, v) => (c.transform.rotation = v), fmt: (v) => Math.round(v) + '°', min: -180, max: 180, step: 1 },
    opacity: { get: (c) => (c.opacity == null ? 1 : c.opacity) * 100, set: (c, v) => (c.opacity = v / 100), fmt: pct, min: 0, max: 100, step: 1 },
    cropL: { get: (c) => c.crop.l * 100, set: (c, v) => (c.crop.l = Math.min(v / 100, 0.95 - c.crop.r)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropR: { get: (c) => c.crop.r * 100, set: (c, v) => (c.crop.r = Math.min(v / 100, 0.95 - c.crop.l)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropT: { get: (c) => c.crop.t * 100, set: (c, v) => (c.crop.t = Math.min(v / 100, 0.95 - c.crop.b)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropB: { get: (c) => c.crop.b * 100, set: (c, v) => (c.crop.b = Math.min(v / 100, 0.95 - c.crop.t)), fmt: pct, min: 0, max: 45, step: 0.5 },
    brightness: { get: (c) => c.adjust.brightness, set: (c, v) => (c.adjust.brightness = v), fmt: sign, min: -100, max: 100, step: 1 },
    contrast: { get: (c) => c.adjust.contrast, set: (c, v) => (c.adjust.contrast = v), fmt: sign, min: -100, max: 100, step: 1 },
    saturation: { get: (c) => c.adjust.saturation, set: (c, v) => (c.adjust.saturation = v), fmt: sign, min: -100, max: 100, step: 1 },
    blur: { get: (c) => c.adjust.blur, set: (c, v) => (c.adjust.blur = v), fmt: (v) => Math.round(v), min: 0, max: 40, step: 1 },
    volume: { get: (c) => c.audio.volume * 100, set: (c, v) => (c.audio.volume = v / 100), fmt: pct, min: 0, max: 200, step: 1 },
    fadeIn: { get: (c) => c.audio.fadeIn, set: (c, v) => (c.audio.fadeIn = Math.min(v, c.length)), fmt: (v) => v.toFixed(1) + 's', min: 0, max: 5, step: 0.1 },
    fadeOut: { get: (c) => c.audio.fadeOut, set: (c, v) => (c.audio.fadeOut = Math.min(v, c.length)), fmt: (v) => v.toFixed(1) + 's', min: 0, max: 5, step: 0.1 },
    exposure: { get: (c) => c.adjust.exposure || 0, set: (c, v) => (c.adjust.exposure = v), fmt: sign, min: -100, max: 100, step: 1 },
    blacks: { get: (c) => c.adjust.blacks || 0, set: (c, v) => (c.adjust.blacks = v), fmt: (v) => Math.round(v), min: 0, max: 50, step: 1 },
    whites: { get: (c) => c.adjust.whites || 0, set: (c, v) => (c.adjust.whites = v), fmt: (v) => Math.round(v), min: 0, max: 50, step: 1 },
    temperature: { get: (c) => c.adjust.temperature || 0, set: (c, v) => (c.adjust.temperature = v), fmt: sign, min: -100, max: 100, step: 1 },
    tint: { get: (c) => c.adjust.tint || 0, set: (c, v) => (c.adjust.tint = v), fmt: sign, min: -100, max: 100, step: 1 },
    filterAmount: { get: (c) => (c.adjust.filterAmount == null ? 100 : c.adjust.filterAmount), set: (c, v) => (c.adjust.filterAmount = v), fmt: pct, min: 0, max: 100, step: 1 },
    sharpen: { get: (c) => c.adjust.sharpen || 0, set: (c, v) => (c.adjust.sharpen = v), fmt: (v) => Math.round(v), min: 0, max: 100, step: 1 },
    vignette: { get: (c) => c.adjust.vignette || 0, set: (c, v) => (c.adjust.vignette = v), fmt: (v) => Math.round(v), min: 0, max: 100, step: 1 },
    chromaSim: { get: (c) => (c.adjust.chroma ? c.adjust.chroma.similarity : 30), set: (c, v) => c.adjust.chroma && (c.adjust.chroma.similarity = v), fmt: (v) => Math.round(v), min: 1, max: 100, step: 1 },
    chromaBlend: { get: (c) => (c.adjust.chroma ? c.adjust.chroma.blend : 25), set: (c, v) => c.adjust.chroma && (c.adjust.chroma.blend = v), fmt: (v) => Math.round(v), min: 0, max: 100, step: 1 },
    pitch: { get: (c) => c.audio.pitch || 0, set: (c, v) => (c.audio.pitch = v), fmt: (v) => (v > 0 ? '+' : '') + Math.round(v) + ' st', min: -12, max: 12, step: 1 },
    eqBass: { get: (c) => (c.audio.eq || {}).bass || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).bass = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    eqMid: { get: (c) => (c.audio.eq || {}).mid || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).mid = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    eqTreble: { get: (c) => (c.audio.eq || {}).treble || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).treble = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    areaStrength: { get: () => 0, set: () => {}, fmt: (v) => Math.round(v), min: 5, max: 100, step: 1 },
    textSize: { get: (c) => c.text.size, set: (c, v) => (c.text.size = Math.max(6, v)), fmt: (v) => Math.round(v), min: 12, max: 300, step: 1 },
    strokeWidth: { get: (c) => c.text.strokeWidth, set: (c, v) => (c.text.strokeWidth = v), fmt: (v) => Math.round(v), min: 0, max: 20, step: 1 },
    bgOpacity: { get: (c) => (c.text.bgOpacity == null ? 1 : c.text.bgOpacity) * 100, set: (c, v) => (c.text.bgOpacity = v / 100), fmt: pct, min: 0, max: 100, step: 1 },
  };

  function slider(id, label, clip) {
    const d = CTL[id], v = d.get(clip);
    return `<div class="row"><label>${label}</label>
      <input type="range" data-ctl="${id}" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}">
      <input class="val" data-val="${id}" value="${d.fmt(v)}"></div>`;
  }
  function sw(id, label, checked) {
    return `<div class="row"><label>${label}</label><label class="switch"><input type="checkbox" data-sw="${id}" ${checked ? 'checked' : ''}><span></span></label></div>`;
  }

  // ---------- seções ----------
  function frameSection(c) {
    const isText = c.type === 'text';
    let h = '';
    if (!isText) {
      h += `<div class="section"><h4>Encaixe</h4><div class="row"><div class="btn-group">
        <button data-act="fit:fit" class="${c.transform.fit !== 'fill' ? 'active' : ''}">Ajustar</button>
        <button data-act="fit:fill" class="${c.transform.fit === 'fill' ? 'active' : ''}">Preencher</button>
        <button data-act="center">Centralizar</button></div></div></div>`;
    }
    h += `<div class="section"><h4>Posição e tamanho</h4>${slider('x', 'Horizontal', c)}${slider('y', 'Vertical', c)}${slider('scale', 'Escala', c)}</div>`;
    h += `<div class="section"><h4>Girar${isText ? '' : ' e espelhar'}</h4>${slider('rotation', 'Rotação', c)}
      <div class="row"><div class="btn-group">
        <button data-act="rot:-90" title="Girar 90° à esquerda">${MC_icon('rotateL', 15)} 90°</button>
        <button data-act="rot:90" title="Girar 90° à direita">${MC_icon('rotateR', 15)} 90°</button>
        ${isText ? '' : `<button data-act="flipH" class="${c.transform.flipH ? 'active' : ''}" title="Espelhar na horizontal">${MC_icon('flipH', 15)}</button>
        <button data-act="flipV" class="${c.transform.flipV ? 'active' : ''}" title="Espelhar na vertical">${MC_icon('flipV', 15)}</button>`}
      </div></div></div>`;
    h += `<div class="section"><h4>Opacidade</h4>${slider('opacity', 'Opacidade', c)}</div>`;
    if (!isText) {
      h += `<div class="section"><h4>Recortar (crop)</h4>${slider('cropL', 'Esquerda', c)}${slider('cropR', 'Direita', c)}${slider('cropT', 'Topo', c)}${slider('cropB', 'Base', c)}
        <button class="action-btn" data-act="resetCrop">${MC_icon('reset', 14)} Remover recorte</button></div>`;
    }
    h += `<div class="section"><button class="action-btn" data-act="resetFrame">${MC_icon('reset', 14)} Restaurar posição, tamanho e giro</button></div>`;
    return h;
  }

  // looks (predefinições de efeitos) ficam guardados neste computador
  const LOOK_KEYS = ['brightness', 'contrast', 'saturation', 'exposure', 'blacks', 'whites', 'temperature', 'tint', 'filter', 'filterAmount', 'sharpen', 'vignette', 'blur'];
  const loadLooks = () => { try { return JSON.parse(localStorage.getItem('mc.looks') || '[]'); } catch (_) { return []; } };
  const saveLooks = (l) => { try { localStorage.setItem('mc.looks', JSON.stringify(l)); } catch (_) {} };
  const pickLook = (a) => Object.fromEntries(LOOK_KEYS.map((k) => [k, a[k] == null ? MCEffects.ADJUST_DEFAULTS[k] : a[k]]));
  let clipboardFx = null;

  function adjustSection(c) {
    const a = c.adjust;
    const F = MCEffects.FILTERS;
    const looks = loadLooks();
    const ck = a.chroma;
    return `<div class="section"><h4>Filtros prontos</h4>
        <div class="filter-grid">
          <button data-act="filter:" class="${!a.filter ? 'active' : ''}">Nenhum</button>
          ${Object.entries(F).map(([k, f]) => `<button data-act="filter:${k}" class="${a.filter === k ? 'active' : ''}">${f.name}</button>`).join('')}
        </div>
        ${a.filter ? slider('filterAmount', 'Intensidade', c) : ''}</div>
      <div class="section"><h4>Luz</h4>${slider('exposure', 'Exposição', c)}${slider('brightness', 'Brilho', c)}${slider('contrast', 'Contraste', c)}
        ${slider('blacks', 'Pretos', c)}${slider('whites', 'Brancos', c)}
        <p class="hint">Pretos e Brancos acertam os pontos de preto e de branco: tiram o aspecto "lavado" da imagem.</p></div>
      <div class="section"><h4>Cor</h4>${slider('saturation', 'Saturação', c)}${slider('temperature', 'Temperatura', c)}${slider('tint', 'Matiz', c)}
        <div class="row"><div class="btn-group">
          <button data-act="wbPick" class="${MC.state.picker ? 'active' : ''}" title="Clique depois em algo que deveria ser branco ou cinza">${MC_icon('pipette', 15)} Equilíbrio de branco</button>
          <button data-act="autoFix" title="Ajusta pretos, brancos e cor automaticamente">${MC_icon('wand', 15)} Automático</button>
        </div></div></div>
      <div class="section"><h4>Detalhe</h4>${slider('sharpen', 'Nitidez', c)}${slider('blur', 'Desfocar', c)}${slider('vignette', 'Vinheta', c)}</div>
      <div class="section"><h4>Fundo verde (chroma key)</h4>
        ${sw('chroma', 'Remover cor', !!ck)}
        ${ck ? `<div class="row"><label>Cor removida</label><input type="color" data-chroma="color" value="${ck.color}">
          <div class="btn-group" style="flex:0 0 auto"><button data-act="chromaPick" title="Pegar a cor do fundo na prévia">${MC_icon('pipette', 15)}</button></div></div>
          ${slider('chromaSim', 'Alcance', c)}${slider('chromaBlend', 'Suavidade', c)}
          <p class="hint">O que estiver na trilha de baixo aparece no lugar da cor removida.</p>` : ''}</div>
      <div class="section"><h4>Predefinições</h4>
        ${looks.length ? `<div class="look-list">${looks.map((l, i) => `<div class="look"><button data-act="lookApply:${i}" title="Aplicar ao clipe">${MC.escape(l.name)}</button><button class="x" data-act="lookDel:${i}" title="Apagar">${MC_icon('x', 12)}</button></div>`).join('')}</div>` : '<p class="hint">Salve uma combinação de efeitos para usar em outros vídeos com um clique.</p>'}
        <div class="row" style="margin-top:8px"><input class="look-name" placeholder="Nome (ex.: Look Tribuna)" maxlength="40"><button class="small-btn" data-act="lookSave">Salvar</button></div>
        <div class="row"><div class="btn-group">
          <button data-act="fxCopy">${MC_icon('copy', 14)} Copiar efeitos</button>
          <button data-act="fxPaste" ${clipboardFx ? '' : 'disabled'}>Colar${MC.state.selection.size > 1 ? ' em todos' : ''}</button>
        </div></div>
        <button class="action-btn" data-act="resetAdjust">${MC_icon('reset', 14)} Zerar efeitos</button></div>`;
  }

  function areasSection(c) {
    const areas = c.areas || [];
    return `<div class="section"><h4>Áreas</h4>
        <div class="row"><div class="btn-group">
          <button data-act="areaAdd:blur">${MC_icon('plus', 14)} Desfocar área</button>
          <button data-act="areaAdd:logo">${MC_icon('plus', 14)} Remover logotipo</button>
        </div></div>
        <p class="hint">Arraste o retângulo na prévia para posicionar; o canto inferior direito muda o tamanho. Bom para esconder rostos, placas e marcas d'água.</p></div>
      ${areas.map((ar, i) => `<div class="section area-item${MC.state.areaSel === ar.id ? ' sel' : ''}" data-area="${ar.id}">
        <div class="row"><label style="width:auto;flex:1;color:var(--text)">${ar.type === 'logo' ? 'Remover logotipo' : 'Desfocar'} ${i + 1}</label>
          <button class="icon" data-act="areaDel:${ar.id}" title="Remover área">${MC_icon('trash', 15)}</button></div>
        ${ar.type === 'blur' ? `<div class="row"><label>Intensidade</label><input type="range" data-area-strength="${ar.id}" min="5" max="100" step="1" value="${ar.strength == null ? 50 : ar.strength}"><span class="val" style="border:0">${ar.strength == null ? 50 : ar.strength}</span></div>` : '<p class="hint">Preenche a área com as cores ao redor, apagando o logotipo.</p>'}
      </div>`).join('')}`;
  }

  function speedSection(c) {
    const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
    return `<div class="section"><h4>Velocidade</h4><div class="row"><div class="btn-group">
      ${speeds.map((s) => `<button data-act="speed:${s}" class="${Math.abs((c.speed || 1) - s) < 1e-6 ? 'active' : ''}">${String(s).replace('.', ',')}x</button>`).join('')}
      </div></div>
      <p class="hint">Duração na timeline: <b>${MC.fmtTime(c.length)}</b>. A velocidade muda a duração do clipe; o som acompanha sem ficar fino ou grosso.</p></div>`;
  }

  const NOISE = [['', 'Desligado'], ['leve', 'Leve'], ['moderado', 'Moderado'], ['intenso', 'Intenso']];
  function noiseButtons(c) {
    const level = MCEngine.noiseLevel(c.audio) || '';
    return `<div class="row"><div class="btn-group">${NOISE.map(([k, l]) => `<button data-act="noise:${k}" class="${level === k ? 'active' : ''}">${l}</button>`).join('')}</div></div>
      <p class="hint">Remove chiado, zumbido, vento e barulho de fundo. Leve preserva mais o ambiente; Intenso limpa mais, bom para voz.</p>`;
  }
  function soundStatus(c) {
    if (c.audio.muted || !MC.soundFx(c)) return '';
    const st = MC.audioFxState(c);
    const msg = st === 'ready' ? '<span style="color:var(--ok)">●</span> A prévia já toca com os efeitos de som.'
      : st === 'error' ? 'Não foi possível preparar a prévia dos efeitos de som. A exportação aplica normalmente.'
      : '<span style="color:#ffd33d">●</span> Preparando o som com efeitos para a prévia… Enquanto isso, você ouve o original.';
    return `<div class="section sound-status"><p class="hint" style="margin:0">${msg}</p></div>`;
  }
  function eqSection(c) {
    const eq = c.audio.eq || {};
    const cur = Object.entries(MCEffects.EQ_PRESETS).find(([, p]) => p.bass === (eq.bass || 0) && p.mid === (eq.mid || 0) && p.treble === (eq.treble || 0));
    return `<div class="section"><h4>Equalizador</h4>
      <div class="filter-grid">
        <button data-act="eqPreset:" class="${!(eq.bass || eq.mid || eq.treble) ? 'active' : ''}">Original</button>
        ${Object.entries(MCEffects.EQ_PRESETS).map(([k, p]) => `<button data-act="eqPreset:${k}" class="${cur && cur[0] === k ? 'active' : ''}">${p.name}</button>`).join('')}
      </div>
      ${slider('eqBass', 'Graves', c)}${slider('eqMid', 'Médios', c)}${slider('eqTreble', 'Agudos', c)}</div>
      <div class="section"><h4>Tom e efeitos</h4>${slider('pitch', 'Tom', c)}
        ${sw('reverse', 'Inverter áudio', !!c.audio.reverse)}
        <p class="hint">Tom muda a voz para mais grave ou mais aguda sem mudar a velocidade. Inverter toca o som de trás para frente.</p></div>`;
  }

  function audioSection(c, media) {
    if (!media || !media.hasAudio) return `<div class="section"><p class="hint">Este clipe não tem som.</p></div>`;
    const isVideo = c.type === 'video';
    return `${soundStatus(c)}<div class="section"><h4>Volume</h4>${sw('muted', 'Silenciar', c.audio.muted)}${slider('volume', 'Volume', c)}</div>
      <div class="section"><h4>Fades</h4>${slider('fadeIn', 'Entrada', c)}${slider('fadeOut', 'Saída', c)}</div>
      <div class="section"><h4>Redução de ruído</h4>${noiseButtons(c)}</div>
      ${eqSection(c)}
      <div class="section"><h4>Separar áudio</h4>
        ${isVideo ? `<button class="action-btn" data-act="detach">${MC_icon('audioSplit', 15)} Separar áudio na timeline</button>` : ''}
        <button class="action-btn" data-act="saveAudio">${MC_icon('download', 15)} Salvar áudio como MP3 ou WAV</button></div>`;
  }

  function textSection(c) {
    const t = c.text;
    return `<div class="section"><h4>Texto</h4><textarea class="text-input" data-text="content" spellcheck="true">${MC.escape(t.content)}</textarea></div>
      <div class="section"><h4>Fonte</h4>
        <div class="row"><select data-text="font">${MC.FONTS.map((f) => `<option ${f === t.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
        ${slider('textSize', 'Tamanho', c)}
        <div class="row"><label>Cor</label><input type="color" data-text="color" value="${t.color}">
          <div class="btn-group" style="flex:0 0 auto">
            <button data-act="bold" class="${t.bold ? 'active' : ''}" style="font-weight:700;width:32px">B</button>
            <button data-act="italic" class="${t.italic ? 'active' : ''}" style="font-style:italic;width:32px">I</button>
          </div></div>
        <div class="row"><label>Alinhamento</label><div class="btn-group">
          ${['left', 'center', 'right'].map((a) => `<button data-act="align:${a}" class="${t.align === a ? 'active' : ''}">${MC_icon('align' + a[0].toUpperCase() + a.slice(1), 15)}</button>`).join('')}
        </div></div></div>
      <div class="section"><h4>Contorno e sombra</h4>
        <div class="row"><label>Cor do contorno</label><input type="color" data-text="stroke" value="${t.stroke}"></div>
        ${slider('strokeWidth', 'Espessura', c)}
        ${sw('shadow', 'Sombra', t.shadow)}</div>
      <div class="section"><h4>Fundo (tarja)</h4>
        ${sw('bg', 'Mostrar fundo', t.bg)}
        <div class="row"><label>Cor do fundo</label><input type="color" data-text="bgColor" value="${t.bgColor}"></div>
        ${slider('bgOpacity', 'Opacidade', c)}</div>`;
  }

  function multiSection(sel) {
    const visual = sel.filter((c) => c.type === 'video' || c.type === 'image').length;
    return `<div class="panel-head">${sel.length} clipes selecionados</div>
      <div class="section">${visual && clipboardFx ? `<button class="action-btn" data-act="fxPaste">Colar efeitos em ${visual} clipe(s)</button>` : ''}
      <button class="action-btn" data-act="tl:duplicate">${MC_icon('copy', 15)} Duplicar</button>
      <button class="action-btn" data-act="tl:delete">${MC_icon('trash', 15)} Excluir</button></div>`;
  }

  function emptySection() {
    return `<div class="empty-inspector"><h3>Nenhum clipe selecionado</h3>
      <p class="hint">Clique em um clipe na timeline ou na prévia para ver as opções dele.</p>
      <div class="kbd-list">
        <kbd>Espaço</kbd><span>Reproduzir / pausar</span>
        <kbd>S</kbd><span>Dividir no cursor</span>
        <kbd>Delete</kbd><span>Excluir clipe</span>
        <kbd>Ctrl+D</kbd><span>Duplicar</span>
        <kbd>Ctrl+Z / Ctrl+Y</kbd><span>Desfazer / refazer</span>
        <kbd>← →</kbd><span>Quadro a quadro</span>
        <kbd>Shift+← →</kbd><span>Pular 1 segundo</span>
        <kbd>Ctrl+roda</kbd><span>Zoom da timeline</span>
        <kbd>Ctrl+E</kbd><span>Exportar</span>
      </div></div>`;
  }

  function tabsFor(c, media) {
    if (c.type === 'text') return [['texto', 'Texto'], ['quadro', 'Posição']];
    if (c.type === 'audio') return [['audio', 'Áudio'], ['velocidade', 'Velocidade']];
    const t = [['quadro', 'Quadro'], ['ajustes', 'Efeitos'], ['areas', 'Áreas']];
    if (c.type === 'video') t.push(['velocidade', 'Velocidade']);
    if (c.type === 'video' && media && media.hasAudio) t.push(['audio', 'Áudio']);
    return t;
  }

  function render() {
    const sel = MC.selectedClips();
    const setAreaEdit = (id) => { if (MC.state.areaEdit !== id) { MC.state.areaEdit = id; MC.redraw(); } };
    if (!sel.length) { setAreaEdit(null); box.innerHTML = emptySection(); return; }
    if (sel.length > 1) { setAreaEdit(null); box.innerHTML = multiSection(sel); return; }
    const c = sel[0];
    // clipes de versões antigas ganham os campos novos (valores neutros)
    c.adjust = MCEffects.normAdjust(c.adjust);
    c.audio = Object.assign({ volume: 1, fadeIn: 0, fadeOut: 0, noise: '', muted: false, pitch: 0, eq: { bass: 0, mid: 0, treble: 0 }, reverse: false }, c.audio || {});
    const media = c.mediaId ? MC.mediaById(c.mediaId) : null;
    const tabs = tabsFor(c, media);
    if (!tabs.some(([k]) => k === tab)) tab = tabs[0][0];
    setAreaEdit(tab === 'areas' ? c.id : null);
    const title = c.type === 'text' ? 'Texto' : media ? media.name : 'Clipe';
    let body = '';
    if (tab === 'quadro') body = frameSection(c);
    else if (tab === 'ajustes') body = adjustSection(c);
    else if (tab === 'areas') body = areasSection(c);
    else if (tab === 'velocidade') body = speedSection(c);
    else if (tab === 'audio') body = audioSection(c, media);
    else if (tab === 'texto') body = textSection(c);
    box.innerHTML = `<div class="panel-head" title="${MC.escape(title)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${MC.escape(title)}</span></div>
      <div class="hint" style="padding:0 14px 10px">Início ${MC.fmtTime(c.start)} · Duração ${MC.fmtTime(c.length)}</div>
      <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>${body}`;
  }

  const current = () => MC.selectedClips()[0];

  // ---------- eventos ----------
  box.addEventListener('input', (e) => {
    const c = current();
    if (!c) return;
    const id = e.target.dataset.ctl;
    if (id) {
      const v = Number(e.target.value);
      MC.live(() => CTL[id].set(c, v));
      const val = box.querySelector(`[data-val="${id}"]`);
      if (val) val.value = CTL[id].fmt(CTL[id].get(c));
      return;
    }
    const tk = e.target.dataset.text;
    if (tk && (tk === 'content' || e.target.type === 'color')) MC.live(() => { c.text[tk] = e.target.value; });
    const aid = e.target.dataset.areaStrength;
    if (aid) {
      const ar = (c.areas || []).find((x) => x.id === aid);
      if (ar) MC.live(() => { ar.strength = Number(e.target.value); });
      const v = e.target.nextElementSibling; if (v) v.textContent = e.target.value;
    }
    if (e.target.dataset.chroma === 'color') MC.live(() => { c.adjust.chroma.color = e.target.value; });
  });

  box.addEventListener('change', (e) => {
    const c = current();
    if (!c) return;
    if (e.target.dataset.ctl || e.target.dataset.areaStrength || e.target.dataset.chroma) { MC.endEdit(); return; }
    const vid = e.target.dataset.val;
    if (vid) {
      const n = parseFloat(String(e.target.value).replace(',', '.').replace(/[^0-9.+-]/g, ''));
      if (!isNaN(n)) MC.edit(() => CTL[vid].set(c, MC.clamp(n, CTL[vid].min * (vid === 'scale' ? 0 : 1), CTL[vid].max * (vid === 'scale' ? 5 : 1))));
      else render();
      return;
    }
    const tk = e.target.dataset.text;
    if (tk) {
      if (tk === 'font') MC.edit(() => { c.text.font = e.target.value; });
      else MC.endEdit();
      return;
    }
    const s = e.target.dataset.sw;
    if (s) {
      MC.edit(() => {
        if (s === 'muted') c.audio.muted = e.target.checked;
        else if (s === 'reverse') c.audio.reverse = e.target.checked;
        else if (s === 'chroma') c.adjust.chroma = e.target.checked ? { color: '#00ff00', similarity: 30, blend: 25 } : null;
        else c.text[s] = e.target.checked;
      });
    }
  });

  box.addEventListener('keydown', (e) => {
    if ((e.target.classList.contains('val') || e.target.classList.contains('look-name')) && e.key === 'Enter') {
      if (e.target.classList.contains('look-name')) box.querySelector('[data-act="lookSave"]').click();
      else e.target.blur();
    }
    e.stopPropagation(); // atalhos da timeline não disparam enquanto digita
  });

  box.addEventListener('click', async (e) => {
    const tb = e.target.closest('[data-tab]');
    if (tb) { tab = tb.dataset.tab; render(); return; }
    const b = e.target.closest('[data-act]');
    if (!b) return;
    const act = b.dataset.act;
    if (act === 'tl:duplicate') return MC.duplicateSelected();
    if (act === 'tl:delete') return MC.deleteSelected();
    if (act === 'fxPaste') {
      if (!clipboardFx) return;
      MC.edit(() => { for (const x of MC.selectedClips()) if (x.type === 'video' || x.type === 'image') x.adjust = Object.assign(MCEffects.normAdjust(x.adjust), MC.clone(clipboardFx)); });
      MC.toast('Efeitos colados.');
      return;
    }
    const c = current();
    if (!c) return;
    const [name, arg] = act.split(':');
    switch (name) {
      case 'fit': MC.edit(() => { c.transform.fit = arg; c.transform.scale = 1; c.transform.x = 0.5; c.transform.y = 0.5; }); break;
      case 'center': MC.edit(() => { c.transform.x = 0.5; c.transform.y = 0.5; }); break;
      case 'rot': MC.edit(() => { let r = (c.transform.rotation || 0) + Number(arg); if (r > 180) r -= 360; if (r < -180) r += 360; c.transform.rotation = r; }); break;
      case 'flipH': MC.edit(() => { c.transform.flipH = !c.transform.flipH; }); break;
      case 'flipV': MC.edit(() => { c.transform.flipV = !c.transform.flipV; }); break;
      case 'resetCrop': MC.edit(() => { c.crop = { l: 0, t: 0, r: 0, b: 0 }; }); break;
      case 'resetFrame': MC.edit(() => { Object.assign(c.transform, { x: 0.5, y: c.type === 'text' ? c.transform.y : 0.5, scale: 1, rotation: 0, flipH: false, flipV: false }); }); break;
      case 'resetAdjust': MC.edit(() => { c.adjust = MCEffects.normAdjust({}); }); break;
      case 'filter': MC.edit(() => { c.adjust.filter = arg || ''; if (arg && c.adjust.filterAmount == null) c.adjust.filterAmount = 100; }); break;
      case 'wbPick':
        MC.startPicker(c.id, ([r, g, b]) => {
          const n = MCEffects.neutralize(r, g, b);
          MC.edit(() => { c.adjust.temperature = n.temperature; c.adjust.tint = n.tint; });
          MC.toast('Equilíbrio de branco ajustado.');
        });
        break;
      case 'chromaPick':
        MC.startPicker(c.id, ([r, g, b]) => {
          const hex = '#' + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
          MC.edit(() => { c.adjust.chroma.color = hex; });
        });
        break;
      case 'autoFix': {
        const st = MC.analyzeFrame(c.id);
        if (!st) { MC.toast('Posicione o cursor sobre o clipe para analisar a imagem.'); break; }
        const n = MCEffects.neutralize(st.r, st.g, st.b);
        MC.edit(() => {
          c.adjust.blacks = Math.round(MC.clamp(st.lo * 200 * 0.9, 0, 50));
          c.adjust.whites = Math.round(MC.clamp((1 - st.hi) * 200 * 0.9, 0, 50));
          c.adjust.temperature = Math.round(n.temperature * 0.6);
          c.adjust.tint = Math.round(n.tint * 0.6);
        });
        MC.toast('Correção automática aplicada. Ajuste à vontade.');
        break;
      }
      case 'lookSave': {
        const input = box.querySelector('.look-name');
        const name = (input && input.value.trim()) || 'Meu look';
        const looks = loadLooks().filter((l) => l.name !== name);
        looks.push({ name, adjust: pickLook(c.adjust) });
        saveLooks(looks);
        MC.toast(`Predefinição "${name}" salva.`);
        render();
        break;
      }
      case 'lookApply': {
        const l = loadLooks()[Number(arg)];
        if (l) MC.edit(() => { c.adjust = Object.assign(MCEffects.normAdjust(c.adjust), l.adjust); });
        break;
      }
      case 'lookDel': { const looks = loadLooks(); looks.splice(Number(arg), 1); saveLooks(looks); render(); break; }
      case 'fxCopy': clipboardFx = MC.clone(pickLook(c.adjust)); MC.toast('Efeitos copiados. Selecione outro(s) clipe(s) e use Colar.'); render(); break;
      case 'areaAdd':
        MC.edit(() => {
          c.areas = c.areas || [];
          const ar = { id: MC.uid(), type: arg, x: 0.35, y: 0.35, w: 0.3, h: 0.3, strength: 50 };
          if (arg === 'logo') Object.assign(ar, { x: 0.75, y: 0.05, w: 0.2, h: 0.12 });
          c.areas.push(ar);
          MC.state.areaSel = ar.id;
        });
        break;
      case 'areaDel': MC.edit(() => { c.areas = (c.areas || []).filter((x) => x.id !== arg); }); break;
      case 'eqPreset': {
        const pr = MCEffects.EQ_PRESETS[arg];
        MC.edit(() => { c.audio.eq = pr ? { bass: pr.bass, mid: pr.mid, treble: pr.treble } : { bass: 0, mid: 0, treble: 0 }; });
        break;
      }
      case 'speed': setSpeed(c, Number(arg)); break;
      case 'noise': MC.edit(() => { c.audio.noise = arg || ''; delete c.audio.denoise; }); break;
      case 'bold': MC.edit(() => { c.text.bold = !c.text.bold; }); break;
      case 'italic': MC.edit(() => { c.text.italic = !c.text.italic; }); break;
      case 'align': MC.edit(() => { c.text.align = arg; }); break;
      case 'detach': MC.detachAudio(); break;
      case 'saveAudio': {
        const m = MC.mediaById(c.mediaId);
        try {
          MC.toast('Salvando áudio…');
          const out = await window.mc.extractAudio({ file: m.path, inPoint: c.inPoint || 0, length: c.length * (c.speed || 1), baseName: m.name.replace(/\.[^.]+$/, '') });
          if (out) MC.toast('Áudio salvo: ' + out.split(/[\\/]/).pop(), 3500);
        } catch (err) { MC.toast('Não foi possível salvar o áudio.'); }
        break;
      }
    }
  });

  function setSpeed(c, speed) {
    const old = c.speed || 1;
    const span = c.length * old; // trecho do arquivo usado
    let len = span / speed;
    const next = MC.clipsOn(c.trackId).find((o) => o.id !== c.id && o.start >= c.start + c.length - 1e-4);
    if (next && c.start + len > next.start) {
      len = next.start - c.start;
      MC.toast('O clipe foi encurtado para não passar por cima do próximo.');
    }
    const m = MC.mediaById(c.mediaId);
    if (m && m.duration) len = Math.min(len, (m.duration - (c.inPoint || 0)) / speed);
    MC.edit(() => {
      c.speed = speed;
      c.length = Math.max(0.1, len);
      c.audio.fadeIn = Math.min(c.audio.fadeIn, c.length);
      c.audio.fadeOut = Math.min(c.audio.fadeOut, c.length);
    });
  }

  MC.on('selection', render);
  MC.on('project', render);
  MC.on('cleanaudio', () => { if (tab === 'audio') render(); });
  MC.on('picker', () => { if (tab === 'ajustes') render(); });
  MC.on('areasel', () => { if (tab === 'areas') render(); });
  box.addEventListener('pointerdown', (e) => {
    const item = e.target.closest('[data-area]');
    if (item && MC.state.areaSel !== item.dataset.area) { MC.state.areaSel = item.dataset.area; MC.redraw(); box.querySelectorAll('.area-item').forEach((x) => x.classList.toggle('sel', x === item)); }
  });
  MC.on('change', (d) => { if (!(d && d.live)) render(); });
  MC.on('focusText', () => {
    const c = current();
    if (!c || c.type !== 'text') return;
    tab = 'texto';
    render();
    const ta = box.querySelector('textarea');
    if (ta) { ta.focus(); ta.select(); }
  });
  render();
})();
