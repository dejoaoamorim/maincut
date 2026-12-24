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
    // posição, escala, opacidade e volume: com keyframes, mostram/gravam o valor no cursor
    x: { get: (c) => MC.propValue(c, 'x') * 100, set: (c, v) => MC.setProp(c, 'x', v / 100), fmt: pct, min: -50, max: 150, step: 0.5 },
    y: { get: (c) => MC.propValue(c, 'y') * 100, set: (c, v) => MC.setProp(c, 'y', v / 100), fmt: pct, min: -50, max: 150, step: 0.5 },
    scale: { get: (c) => MC.propValue(c, 'scale') * 100, set: (c, v) => MC.setProp(c, 'scale', Math.max(0.01, v / 100)), fmt: pct, min: 5, max: 400, step: 1 },
    rotation: { get: (c) => c.transform.rotation || 0, set: (c, v) => (c.transform.rotation = v), fmt: (v) => Math.round(v) + '°', min: -180, max: 180, step: 1 },
    opacity: { get: (c) => MC.propValue(c, 'opacity') * 100, set: (c, v) => MC.setProp(c, 'opacity', v / 100), fmt: pct, min: 0, max: 100, step: 1 },
    cropL: { get: (c) => c.crop.l * 100, set: (c, v) => (c.crop.l = Math.min(v / 100, 0.95 - c.crop.r)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropR: { get: (c) => c.crop.r * 100, set: (c, v) => (c.crop.r = Math.min(v / 100, 0.95 - c.crop.l)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropT: { get: (c) => c.crop.t * 100, set: (c, v) => (c.crop.t = Math.min(v / 100, 0.95 - c.crop.b)), fmt: pct, min: 0, max: 45, step: 0.5 },
    cropB: { get: (c) => c.crop.b * 100, set: (c, v) => (c.crop.b = Math.min(v / 100, 0.95 - c.crop.t)), fmt: pct, min: 0, max: 45, step: 0.5 },
    brightness: { get: (c) => c.adjust.brightness, set: (c, v) => (c.adjust.brightness = v), fmt: sign, min: -100, max: 100, step: 1 },
    contrast: { get: (c) => c.adjust.contrast, set: (c, v) => (c.adjust.contrast = v), fmt: sign, min: -100, max: 100, step: 1 },
    saturation: { get: (c) => c.adjust.saturation, set: (c, v) => (c.adjust.saturation = v), fmt: sign, min: -100, max: 100, step: 1 },
    blur: { get: (c) => c.adjust.blur, set: (c, v) => (c.adjust.blur = v), fmt: (v) => Math.round(v), min: 0, max: 40, step: 1 },
    volume: { get: (c) => MC.propValue(c, 'volume') * 100, set: (c, v) => MC.setProp(c, 'volume', v / 100), fmt: pct, min: 0, max: 400, step: 1 },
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
    grain: { get: (c) => c.adjust.grain || 0, set: (c, v) => (c.adjust.grain = v), fmt: (v) => Math.round(v), min: 0, max: 100, step: 1 },
    lutAmount: { get: (c) => (c.adjust.lut ? (c.adjust.lut.amount == null ? 100 : c.adjust.lut.amount) : 100), set: (c, v) => c.adjust.lut && (c.adjust.lut.amount = v), fmt: pct, min: 0, max: 100, step: 1 },
    chromaSim: { get: (c) => (c.adjust.chroma ? c.adjust.chroma.similarity : 30), set: (c, v) => c.adjust.chroma && (c.adjust.chroma.similarity = v), fmt: (v) => Math.round(v), min: 1, max: 100, step: 1 },
    chromaBlend: { get: (c) => (c.adjust.chroma ? c.adjust.chroma.blend : 25), set: (c, v) => c.adjust.chroma && (c.adjust.chroma.blend = v), fmt: (v) => Math.round(v), min: 0, max: 100, step: 1 },
    pitch: { get: (c) => c.audio.pitch || 0, set: (c, v) => (c.audio.pitch = v), fmt: (v) => (v > 0 ? '+' : '') + Math.round(v) + ' st', min: -12, max: 12, step: 1 },
    eqBass: { get: (c) => (c.audio.eq || {}).bass || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).bass = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    eqMid: { get: (c) => (c.audio.eq || {}).mid || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).mid = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    eqTreble: { get: (c) => (c.audio.eq || {}).treble || 0, set: (c, v) => ((c.audio.eq = c.audio.eq || {}).treble = v), fmt: (v) => sign(v) + ' dB', min: -12, max: 12, step: 1 },
    areaStrength: { get: () => 0, set: () => {}, fmt: (v) => Math.round(v), min: 5, max: 100, step: 1 },
    animInDur: { get: (c) => (c.anim && c.anim.in ? c.anim.in.dur : 0.5), set: (c, v) => (c.anim.in.dur = v), fmt: (v) => Number(v).toFixed(1) + 's', min: 0.1, max: 3, step: 0.1 },
    animOutDur: { get: (c) => (c.anim && c.anim.out ? c.anim.out.dur : 0.5), set: (c, v) => (c.anim.out.dur = v), fmt: (v) => Number(v).toFixed(1) + 's', min: 0.1, max: 3, step: 0.1 },
    shapeW: { get: (c) => c.shape.w, set: (c, v) => (c.shape.w = Math.max(2, v)), fmt: (v) => Math.round(v), min: 4, max: 1920, step: 1 },
    shapeH: { get: (c) => c.shape.h, set: (c, v) => (c.shape.h = Math.max(1, v)), fmt: (v) => Math.round(v), min: 1, max: 1080, step: 1 },
    shapeRadius: { get: (c) => c.shape.radius || 0, set: (c, v) => (c.shape.radius = v), fmt: (v) => Math.round(v), min: 0, max: 300, step: 1 },
    shapeBorder: { get: (c) => c.shape.borderWidth || 0, set: (c, v) => (c.shape.borderWidth = v), fmt: (v) => Math.round(v), min: 0, max: 30, step: 1 },
    textSize: { get: (c) => c.text.size, set: (c, v) => (c.text.size = Math.max(6, v)), fmt: (v) => Math.round(v), min: 12, max: 300, step: 1 },
    strokeWidth: { get: (c) => c.text.strokeWidth, set: (c, v) => (c.text.strokeWidth = v), fmt: (v) => Math.round(v), min: 0, max: 20, step: 1 },
    bgOpacity: { get: (c) => (c.text.bgOpacity == null ? 1 : c.text.bgOpacity) * 100, set: (c, v) => (c.text.bgOpacity = v / 100), fmt: pct, min: 0, max: 100, step: 1 },
    bgRadius: { get: (c) => MC.textBgBox(c.text).radius, set: (c, v) => (c.text.bgRadius = Math.max(0, v)), fmt: (v) => Math.round(v), min: 0, max: 120, step: 1 },
    bgPadX: { get: (c) => MC.textBgBox(c.text).padX, set: (c, v) => (c.text.bgPadX = Math.max(0, v)), fmt: (v) => Math.round(v), min: 0, max: 300, step: 1 },
    boxW: { get: (c) => c.text.boxW || 0, set: (c, v) => (c.text.boxW = Math.max(20, v)), fmt: (v) => Math.round(v), min: 20, max: 3000, step: 1 },
    boxH: { get: (c) => c.text.boxH || 0, set: (c, v) => (c.text.boxH = Math.max(0, v)), fmt: (v) => (v > 0 ? Math.round(v) : 'auto'), min: 0, max: 2000, step: 1 },
    bgPadY: { get: (c) => MC.textBgBox(c.text).padY, set: (c, v) => (c.text.bgPadY = Math.max(0, v)), fmt: (v) => Math.round(v), min: 0, max: 200, step: 1 },
  };

  // ---------- keyframes ----------
  const KF_GROUPS = { pos: ['x', 'y'], scale: ['scale'], opacity: ['opacity'], volume: ['volume'] };
  const KF_OF = { x: 'pos', y: 'pos', scale: 'scale', opacity: 'opacity', volume: 'volume' };
  const KF_NAMES = { pos: 'posição', scale: 'escala', opacity: 'opacidade', volume: 'volume' };
  /** Botão de losango ao lado do controle: cria/apaga o keyframe no cursor. */
  function kfButton(c, grp) {
    if (inLayerMode()) return ''; // camadas de um grupo não têm keyframes (o grupo inteiro tem)
    const props = KF_GROUPS[grp];
    const anim = props.some((p) => MCKeys.has(c, p));
    const local = MC.state.time - c.start;
    const on = anim && props.every((p) => MCKeys.indexAt(c, p, local) >= 0);
    const title = on ? `Apagar o keyframe de ${KF_NAMES[grp]} neste ponto` : `Criar keyframe de ${KF_NAMES[grp]} no cursor`;
    return `<button class="kf-btn${anim ? ' anim' : ''}${on ? ' on' : ''}" data-act="kf:${grp}" title="${title}"><span class="dia"></span></button>`;
  }
  /** Barra com navegação entre keyframes, curva e remoção (aparece quando o clipe tem keyframes). */
  function kfBar(c, groups) {
    if (inLayerMode()) return '';
    const props = groups.flatMap((g) => KF_GROUPS[g]);
    if (!props.some((p) => MCKeys.has(c, p))) {
      return `<p class="hint">Clique no losango ao lado de ${groups.map((g) => KF_NAMES[g]).join(', ').replace(/, ([^,]*)$/, ' ou $1')} para criar um keyframe no ponto do cursor. Depois mova o cursor e mude o valor: outro keyframe é criado e o valor muda aos poucos entre eles.</p>`;
    }
    const local = MC.state.time - c.start;
    const here = props.map((p) => MCKeys.list(c, p) && MCKeys.list(c, p)[MCKeys.indexAt(c, p, local)]).filter(Boolean);
    const ease = here.length ? (here.every((f) => f.e === 'smooth') ? 'smooth' : here.every((f) => f.e !== 'smooth') ? 'linear' : '') : null;
    const dis = here.length ? '' : ' disabled title="Leve o cursor até um keyframe para escolher a curva"';
    return `<div class="section"><h4>Keyframes</h4>
      <div class="row kf-bar"><div class="btn-group">
        <button data-act="kfNav:-1" title="Keyframe anterior">‹ Anterior</button>
        <button data-act="kfNav:1" title="Próximo keyframe">Próximo ›</button></div>
        <button class="action-btn" data-act="kfClear:${groups.join(',')}" title="Apaga todos os keyframes e fixa o valor do cursor">${MC_icon('reset', 14)} Remover todos</button></div>
      <div class="row"><label>Até o próximo</label><div class="btn-group">
        <button data-act="kfEase:linear:${groups.join(',')}" class="${ease === 'linear' ? 'active' : ''}"${dis}>Linear</button>
        <button data-act="kfEase:smooth:${groups.join(',')}" class="${ease === 'smooth' ? 'active' : ''}"${dis}>Suave</button></div></div></div>`;
  }

  function slider(id, label, clip) {
    const d = CTL[id], v = d.get(clip);
    const kb = KF_OF[id] ? kfButton(clip, KF_OF[id]) : '';
    return `<div class="row">${kb}<label>${label}</label>
      <input type="range" data-ctl="${id}" min="${d.min}" max="${d.max}" step="${d.step}" value="${v}">
      <input class="val" data-val="${id}" value="${d.fmt(v)}"></div>`;
  }
  function sw(id, label, checked) {
    return `<div class="row"><label>${label}</label><label class="switch"><input type="checkbox" data-sw="${id}" ${checked ? 'checked' : ''}><span></span></label></div>`;
  }

  // ---------- seções ----------
  function frameSection(c) {
    const isText = MC.isGraphic(c.type) || inLayerMode(); // textos, formas, grupos e camadas: sem encaixe/recorte
    let h = '';
    if (!isText) {
      h += `<div class="section"><h4>Encaixe</h4><div class="row"><div class="btn-group">
        <button data-act="fit:fit" class="${c.transform.fit !== 'fill' ? 'active' : ''}">Ajustar</button>
        <button data-act="fit:fill" class="${c.transform.fit === 'fill' ? 'active' : ''}">Preencher</button>
        <button data-act="center">Centralizar</button></div></div></div>`;
    }
    h += kfBar(c, ['pos', 'scale', 'opacity']);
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
  const LOOK_KEYS = ['brightness', 'contrast', 'saturation', 'exposure', 'blacks', 'whites', 'temperature', 'tint', 'filter', 'filterAmount', 'sharpen', 'vignette', 'blur', 'grain', 'lut'];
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
      <div class="section"><h4>Detalhe</h4>${slider('sharpen', 'Nitidez', c)}${slider('blur', 'Desfocar', c)}${slider('vignette', 'Vinheta', c)}${slider('grain', 'Granulação', c)}</div>
      <div class="section"><h4>LUT de cor</h4>
        ${a.lut ? `<div class="row"><label>Arquivo</label><span class="lut-name" title="${MC.escape(a.lut.name || '')}">${MC.escape(a.lut.name || 'LUT')}</span>
          <div class="btn-group" style="flex:0 0 auto"><button data-act="lutRemove" title="Tirar a LUT">${MC_icon('x', 13)}</button></div></div>
          ${slider('lutAmount', 'Intensidade', c)}` : '<p class="hint" style="margin-top:0">Use looks de cor (.cube) baixados ou feitos no Premiere e no DaVinci.</p>'}
        <button class="action-btn" data-act="lutImport">${MC_icon('upload', 14)} ${a.lut ? 'Trocar LUT' : 'Importar LUT (.cube)'}</button></div>
      ${c.type === 'video' ? stabSection(c) : ''}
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

  // ---------- estabilizar ----------
  let stab = null; // { clipId, p }
  const stabLevel = () => { try { return localStorage.getItem('mc.stabLevel') || 'media'; } catch (_) { return 'media'; } };
  function stabSection(c) {
    if (stab && stab.clipId === c.id) {
      return `<div class="section"><h4>Estabilizar</h4><p class="hint" style="margin-top:0" id="stabTxt">Estabilizando… ${Math.floor(stab.p * 100)}%</p>
        <div class="progress"><div id="stabBar" style="width:${(stab.p * 100).toFixed(1)}%"></div></div>
        <button class="action-btn" data-act="stabCancel">Cancelar</button></div>`;
    }
    const lv = stabLevel();
    return `<div class="section"><h4>Estabilizar</h4>
      ${c.stabilized ? `<p class="hint" style="margin-top:0">Este clipe já usa a versão estabilizada (${MC.escape(c.stabilized.level === 'leve' ? 'leve' : c.stabilized.level === 'forte' ? 'forte' : 'média')}).</p>
        <button class="action-btn" data-act="stabUndo">${MC_icon('reset', 14)} Voltar ao vídeo original</button>` : `
      <div class="row"><label>Correção</label><div class="btn-group">
        <button data-act="stabLevel:leve" class="${lv === 'leve' ? 'active' : ''}">Leve</button>
        <button data-act="stabLevel:media" class="${lv === 'media' ? 'active' : ''}">Média</button>
        <button data-act="stabLevel:forte" class="${lv === 'forte' ? 'active' : ''}">Forte</button></div></div>
      <button class="action-btn" data-act="stabRun" ${stab ? 'disabled' : ''}>${MC_icon('wand', 14)} Estabilizar este clipe</button>
      <p class="hint">Tira o tremido de vídeos feitos na mão. Cria uma cópia do trecho usado em Vídeos\\maincut e troca o clipe por ela (desfaz com Ctrl+Z). Um zoom pequeno esconde as bordas.</p>`}</div>`;
  }
  async function runStabilize(c) {
    const m = MC.mediaById(c.mediaId);
    if (!m) return;
    const level = stabLevel();
    const from = c.inPoint || 0, dur = c.length * (c.speed || 1);
    stab = { clipId: c.id, p: 0 };
    MC.emit('selection');
    const r = await window.mc.stabilize({ file: m.path, from, dur, level });
    stab = null;
    if (r.cancelled) { MC.emit('selection'); MC.toast('Estabilização cancelada.'); return; }
    if (r.error) { MC.emit('selection'); MC.toast('Não foi possível estabilizar: ' + r.error, 5000); console.warn(r.details); return; }
    const added = await MC.importFiles([r.output], false);
    const nm = added[0];
    const cur = MC.clipById(c.id);
    if (!nm || !cur) return;
    MC.edit(() => {
      cur.stabilized = { mediaId: cur.mediaId, inPoint: cur.inPoint || 0, level };
      cur.mediaId = nm.id;
      cur.inPoint = 0;
      cur.length = Math.min(cur.length, (nm.duration || cur.length) / (cur.speed || 1));
    });
    MC.emit('selection');
    MC.toast('Clipe estabilizado. O arquivo novo está em Vídeos\\maincut.', 4500);
  }
  window.mc.on('stab:progress', (p) => {
    if (!stab) return;
    stab.p = p;
    const b = document.getElementById('stabBar');
    if (b) { b.style.width = (p * 100).toFixed(1) + '%'; document.getElementById('stabTxt').textContent = `Estabilizando… ${Math.floor(p * 100)}%`; }
  });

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
        ${ar.type === 'blur' ? `<div class="row"><label>Intensidade</label><input type="range" data-area-strength="${ar.id}" min="5" max="100" step="1" value="${ar.strength == null ? 50 : ar.strength}"><span class="val" style="border:0">${ar.strength == null ? 50 : ar.strength}</span></div>${c.type === 'video' ? trackBlock(c, ar) : ''}` : '<p class="hint">Preenche a área com as cores ao redor, apagando o logotipo.</p>'}
      </div>`).join('')}`;
  }

  // ---------- área que segue o objeto ----------
  let tracking = null; // { areaId, p }
  function trackBlock(c, ar) {
    if (tracking && tracking.areaId === ar.id) {
      return `<p class="hint" id="trackTxt" style="margin:4px 0">Seguindo o objeto… ${Math.floor(tracking.p * 100)}%</p>
        <div class="progress"><div id="trackBar" style="width:${(tracking.p * 100).toFixed(1)}%"></div></div>
        <button class="action-btn" data-act="trackCancel">Cancelar</button>`;
    }
    if (ar.track) {
      return `<p class="hint" style="margin:4px 0">Esta área segue o objeto. Arrastar na prévia desloca o caminho inteiro.</p>
        <div class="row"><div class="btn-group">
          <button data-act="trackRun:${ar.id}" title="Posicione a área sobre o objeto neste quadro e clique">${MC_icon('refresh', 13)} Refazer daqui</button>
          <button data-act="trackOff:${ar.id}">Parar de seguir</button></div></div>`;
    }
    return `<button class="action-btn" data-act="trackRun:${ar.id}" ${tracking ? 'disabled' : ''}>${MC_icon('wand', 14)} Seguir o objeto</button>
      <p class="hint">Coloque a área sobre o rosto ou a placa no quadro atual e clique: ela acompanha o movimento do começo ao fim do clipe.</p>`;
  }
  async function runTrack(c, areaId) {
    const ar = (c.areas || []).find((x) => x.id === areaId);
    const m = MC.mediaById(c.mediaId);
    if (!ar || !m) return;
    if (S.time < c.start || S.time > c.start + c.length) { MC.toast('Coloque o cursor da timeline sobre este clipe, no quadro onde o objeto aparece.'); return; }
    MC.pause();
    const sp = c.speed || 1;
    const from = c.inPoint || 0, to = from + c.length * sp;
    const at = MC.clamp(MCTime.at(c, S.time - c.start), from, to - 0.05);
    const now = MC.areaNow(c, ar);
    tracking = { areaId, p: 0 };
    render();
    const r = await window.mc.areaTrack({
      file: m.path, from, to, at, width: m.width, height: m.height,
      rect: { x: now.x, y: now.y, w: ar.w, h: ar.h }, crop: c.crop || null, flipH: !!(c.transform && c.transform.flipH), flipV: !!(c.transform && c.transform.flipV),
    });
    tracking = null;
    if (r.cancelled) { render(); return r; }
    if (r.error) { render(); MC.toast('Não foi possível seguir o objeto: ' + r.error, 5000); return r; }
    MC.edit(() => { const a = (MC.clipById(c.id).areas || []).find((x) => x.id === areaId); if (a) a.track = { kf: r.kf }; });
    MC.toast('Pronto: a área segue o objeto. Dê o play para conferir.', 3500);
    return { points: r.kf.length };
  }
  MC.trackArea = (clipId, areaId) => runTrack(MC.clipById(clipId), areaId);
  window.mc.on('area:progress', (p) => {
    if (!tracking) return;
    tracking.p = p;
    const b = document.getElementById('trackBar');
    if (b) { b.style.width = (p * 100).toFixed(1) + '%'; document.getElementById('trackTxt').textContent = `Seguindo o objeto… ${Math.floor(p * 100)}%`; }
  });

  function speedSection(c) {
    const speeds = [0.25, 0.5, 0.75, 1, 1.25, 1.5, 2, 3, 4];
    return `<div class="section"><h4>Velocidade</h4><div class="row"><div class="btn-group">
      ${speeds.map((s) => `<button data-act="speed:${s}" class="${Math.abs((c.speed || 1) - s) < 1e-6 ? 'active' : ''}">${String(s).replace('.', ',')}x</button>`).join('')}
      </div></div>
      <p class="hint">Duração na timeline: <b>${MC.fmtTime(c.length)}</b>. A velocidade muda a duração do clipe; o som acompanha sem ficar fino ou grosso.</p></div>${smoothSection(c)}${reverseSection(c)}`;
  }

  /** Movimento suave com a velocidade mudada: '' (desligado), 'blend' ou 'flow'. */
  MC.setSmooth = (c, mode) => {
    if (mode) c.smooth = mode; else delete c.smooth;
    MC.retrySmooth();
  };
  const SMOOTH = [['', 'Desligado'], ['blend', 'Mesclagem de quadros'], ['flow', 'Fluxo óptico']];
  function smoothSection(c) {
    if (c.type !== 'video') return '';
    const mode = c.smooth || '';
    const slow = (c.speed || 1) < 1;
    const hint = mode === 'blend' ? 'Mistura os quadros vizinhos. É rápida e nunca deforma a imagem, mas deixa um leve rastro no que se mexe.'
      : mode === 'flow' ? `Calcula para onde cada parte da imagem anda e ${slow ? 'desenha os quadros que faltam' : 'dá ao movimento o rastro de uma câmera'}. É o mais suave e o mais demorado; movimento muito rápido pode deformar um pouco.`
        : 'Deixa a câmera lenta e a aceleração mais fluidas, sem o movimento aos trancos.';
    return `<div class="section"><h4>Suavizar movimento</h4><div class="row"><div class="btn-group">
      ${SMOOTH.map(([k, l]) => `<button data-act="smooth:${k}" class="${mode === k ? 'active' : ''}">${l}</button>`).join('')}</div></div>
      <div id="smoothStatus">${smoothStatus(c)}</div>
      <p class="hint">${hint}</p></div>`;
  }
  function smoothStatus(c) {
    if (c.type !== 'video' || !c.smooth) return '';
    if (!MCTime.smoothing(c)) return '<p class="hint" style="margin:0 0 6px">Só faz efeito com a velocidade diferente de 1x.</p>';
    const e = MC.smoothState(c);
    if (e.state === 'ready') return '<p class="hint" style="margin:0 0 6px"><span style="color:var(--ok)">●</span> Prévia suave pronta.</p>';
    if (e.state === 'error') return '<p class="hint" style="margin:0 0 6px">Não foi possível preparar a prévia suave: ela mostra o clipe sem suavizar.</p>';
    return `<p class="hint" style="margin:0 0 6px"><span style="color:#ffd33d">●</span> Preparando a prévia… ${Math.floor(e.p * 100)}%. Enquanto isso, ela mostra o clipe sem suavizar.</p>`;
  }
  function showSmoothStatus() {
    const el = document.getElementById('smoothStatus'), c = MC.selectedClips()[0];
    if (el && c) el.innerHTML = smoothStatus(c);
  }
  MC.on('smooth', showSmoothStatus);
  MC.on('reverse', showSmoothStatus); // no reverso, a cópia suave é feita depois da invertida

  /** Reverso do vídeo e do som do clipe (o som pode ser mudado depois, na aba Áudio). */
  MC.setReverse = (c, on) => {
    if (c.type === 'video') { if (on) c.reverse = true; else delete c.reverse; }
    if (c.audio) c.audio.reverse = on;
    MC.retryReverse();
  };
  function reverseSection(c) {
    const on = MCTime.reversed(c);
    const media = MC.mediaById(c.mediaId);
    const sound = c.type === 'video' && media && media.hasAudio;
    return `<div class="section"><h4>Reverso</h4>${sw('clipReverse', 'Tocar de trás para frente', on)}
      <div id="revStatus">${reverseStatus(c)}</div>
      <p class="hint">${c.type === 'audio' ? 'O som do trecho toca do fim para o começo.' : `O trecho do clipe toca do fim para o começo, na prévia e na exportação.${sound ? ' O som acompanha; para mantê-lo normal, desligue <b>Inverter áudio</b> na aba Áudio.' : ''}`}</p></div>`;
  }
  function reverseStatus(c) {
    if (c.type !== 'video' || !c.reverse) return '';
    const e = MC.reverseState(c);
    if (e.state === 'ready') return '<p class="hint" style="margin:0 0 6px"><span style="color:var(--ok)">●</span> Prévia do reverso pronta.</p>';
    if (e.state === 'error') return '<p class="hint" style="margin:0 0 6px">Não foi possível preparar a prévia: ela mostra os quadros aos saltos. A exportação inverte o vídeo normalmente.</p>';
    return `<p class="hint" style="margin:0 0 6px"><span style="color:#ffd33d">●</span> Preparando a prévia… ${Math.floor(e.p * 100)}%. Enquanto isso, ela mostra os quadros aos saltos.</p>`;
  }
  MC.on('reverse', () => {
    const el = document.getElementById('revStatus'), c = MC.selectedClips()[0];
    if (el && c) el.innerHTML = reverseStatus(c);
  });

  const NOISE = [['', 'Desligado'], ['leve', 'Leve'], ['moderado', 'Moderado'], ['intenso', 'Intenso']];
  function noiseButtons(c) {
    const level = MCEngine.noiseLevel(c.audio) || '';
    return `<div class="row"><div class="btn-group">${NOISE.map(([k, l]) => `<button data-act="noise:${k}" class="${level === k ? 'active' : ''}">${l}</button>`).join('')}</div></div>
      <p class="hint">Remove chiado, zumbido, vento e barulho de fundo. Leve preserva mais o ambiente; Intenso limpa mais, bom para voz.</p>`;
  }
  let aiOk = null;
  window.mc.aiAvailable().then((v) => { aiOk = v; });
  function voiceSection(c) {
    const v = c.audio.voice || '';
    return `<div class="section"><h4>Voz (IA)</h4><div class="row"><div class="btn-group">
        ${[['', 'Original'], ['remove', 'Remover voz'], ['isolate', 'Só a voz']].map(([k, l]) => `<button data-act="voice:${k}" class="${v === k ? 'active' : ''}" ${aiOk === false && k ? 'disabled' : ''}>${l}</button>`).join('')}
      </div></div>
      <p class="hint">${aiOk === false ? 'O modelo de IA não está nesta instalação.' : 'Remover voz deixa só a música (bom para karaokê ou trilha de fundo). Só a voz tira a música e os sons de fundo. Roda no computador, sem internet: na primeira vez leva cerca de 1 minuto para cada 10 minutos de áudio.'}</p></div>`;
  }
  function soundStatus(c) {
    if (c.audio.muted || !MC.soundFx(c)) return '';
    const st = MC.audioFxState(c);
    const media = MC.mediaById(c.mediaId);
    const sp = media && MC.sepProgress && MC.sepProgress[media.path];
    if (st !== 'ready' && st !== 'error' && c.audio.voice && sp != null && sp < 1) {
      return `<div class="section sound-status"><p class="hint" style="margin:0"><span style="color:#ffd33d">●</span> Separando voz e música com IA… ${Math.round(sp * 100)}%</p><div class="progress" style="margin:8px 0 0"><div style="width:${(sp * 100).toFixed(0)}%"></div></div></div>`;
    }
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
    return `${soundStatus(c)}<div class="section"><h4>Volume</h4>${sw('muted', 'Silenciar', c.audio.muted)}${slider('volume', 'Volume', c)}</div>${kfBar(c, ['volume'])}
      <div class="section"><h4>Fades</h4>${slider('fadeIn', 'Entrada', c)}${slider('fadeOut', 'Saída', c)}</div>
      ${voiceSection(c)}
      <div class="section"><h4>Redução de ruído</h4>${noiseButtons(c)}</div>
      ${eqSection(c)}
      <div class="section"><h4>Separar áudio</h4>
        ${isVideo ? `<button class="action-btn" data-act="detach">${MC_icon('audioSplit', 15)} Separar áudio na timeline</button>` : ''}
        <button class="action-btn" data-act="saveAudio">${MC_icon('download', 15)} Salvar áudio como MP3 ou WAV</button></div>`;
  }

  function animSection(c) {
    c.anim = c.anim || { in: { type: 'none', dur: 0.5 }, out: { type: 'none', dur: 0.5 } };
    const opts = (cur) => Object.entries(MC.ANIMS)
      .filter(([k]) => k !== 'typewriter' || c.type === 'text')
      .map(([k, l]) => `<option value="${k}" ${cur === k ? 'selected' : ''}>${l}</option>`).join('');
    const inT = c.anim.in.type || 'none', outT = c.anim.out.type || 'none';
    return `<div class="section"><h4>Entrada</h4><div class="row"><select data-anim="in">${opts(inT)}</select></div>${inT !== 'none' ? slider('animInDur', 'Duração', c) : ''}</div>
      <div class="section"><h4>Saída</h4><div class="row"><select data-anim="out">${opts(outT)}</select></div>${outT !== 'none' ? slider('animOutDur', 'Duração', c) : ''}
        <p class="hint">Na saída, a animação acontece ao contrário (o item "sai" do jeito que entrou).</p></div>`;
  }

  function shapeSection(c) {
    const sh = c.shape;
    return `<div class="section"><h4>Forma</h4><div class="row"><div class="btn-group">
        ${[['rect', 'Retângulo'], ['circle', 'Círculo'], ['line', 'Linha']].map(([k, l]) => `<button data-act="shapeKind:${k}" class="${sh.kind === k ? 'active' : ''}">${l}</button>`).join('')}
      </div></div>
      <div class="row"><label>Cor</label><input type="color" data-shape="color" value="${sh.color}"></div>
      ${slider('shapeW', 'Largura', c)}${slider('shapeH', sh.kind === 'line' ? 'Espessura' : 'Altura', c)}
      ${sh.kind === 'rect' ? slider('shapeRadius', 'Cantos', c) : ''}</div>
      ${sh.kind !== 'line' ? `<div class="section"><h4>Borda</h4>${slider('shapeBorder', 'Espessura', c)}<div class="row"><label>Cor da borda</label><input type="color" data-shape="borderColor" value="${sh.borderColor || '#ffffff'}"></div></div>` : ''}`;
  }

  // ----- grupos -----
  const layerName = (l) => (l.type === 'text' ? (l.text.content || 'Texto').split('\n')[0].slice(0, 28) : l.type === 'shape' ? 'Forma' : (MC.mediaById(l.mediaId) || {}).name || 'Imagem');
  const layerIcon = (l) => MC_icon(l.type === 'text' ? 'type' : l.type === 'shape' ? 'shapes' : 'image', 14);
  function inLayerMode() {
    const g = MC.selectedClips()[0];
    return !!(g && g.type === 'group' && tab === 'camadas');
  }
  function groupHead(g) {
    return `<div class="section"><div class="row"><label>Nome</label><input class="look-name" data-group-name value="${MC.escape(g.name || 'Grupo')}" maxlength="40"></div>
      <div class="row"><div class="btn-group">
        <button data-act="saveTemplate">${MC_icon('layers', 14)} Salvar como modelo de GC</button>
        <button data-act="ungroup" title="Ctrl+Shift+G">Desagrupar</button>
      </div></div>${fitRow(g)}</div>`;
  }
  const ratioName = (w, h) => { const r = w / h; for (const [k, v] of Object.entries(MC.PRESETS)) if (Math.abs(v.w / v.h - r) < 0.02) return k; return `${w}x${h}`; };
  function fitRow(g) {
    const d = g.design, cv = S.project.canvas;
    if (!d || !d.w || Math.abs(d.w / d.h - cv.w / cv.h) / (d.w / d.h) < 0.02) return '';
    const on = g.fit !== 'off';
    return `<div class="row"><label>Encaixe</label><div class="btn-group">
        <button data-act="groupFit:on" class="${on ? 'active' : ''}">Ajustar à tela</button><button data-act="groupFit:off" class="${on ? '' : 'active'}">Como foi feito</button></div></div>
      <p class="hint">Este GC foi feito para ${ratioName(d.w, d.h)} e a tela está em ${ratioName(cv.w, cv.h)}. ${on ? 'Ele se ajusta sozinho e fica na mesma região da tela.' : 'Ele fica no tamanho original e pode sair da tela.'}</p>`;
  }
  function fieldsSection(g) {
    const fields = (g.layers || []).filter((l) => l.field);
    if (!fields.length) return `<div class="section"><p class="hint">Este grupo não tem campos editáveis. Na aba <b>Camadas</b>, marque "Campo editável" nos textos ou imagens que mudam a cada uso (nome, cargo, foto…).</p></div>`;
    return `<div class="section"><h4>Campos</h4>${fields.map((l) => l.type === 'text'
      ? `<div class="field-row"><label>${MC.escape(l.field.name || 'Texto')}</label><textarea class="text-input small" rows="1" data-fieldtext="${l.id}">${MC.escape(l.text.content)}</textarea></div>`
      : `<div class="field-row"><label>${MC.escape(l.field.name || 'Imagem')}</label><button class="action-btn" data-act="fieldImage:${l.id}">${MC_icon('image', 14)} ${MC.escape(layerName(l))} — trocar</button></div>`).join('')}</div>`;
  }
  function layersSection(g) {
    const ge = MC.state.groupEdit;
    const sel = ge && ge.clipId === g.id ? g.layers.find((l) => l.id === ge.layerId) : null;
    const list = g.layers.slice().reverse().map((l) => `<div class="layer-item${sel && sel.id === l.id ? ' sel' : ''}" data-layer="${l.id}">
        ${layerIcon(l)}<span class="nm">${MC.escape(layerName(l))}</span>${l.field ? '<span class="badge-f">campo</span>' : ''}
        <button class="icon" data-act="layerUp:${l.id}" title="Trazer para frente">${MC_icon('arrowUp', 13)}</button>
        <button class="icon" data-act="layerDown:${l.id}" title="Mandar para trás">${MC_icon('arrowDown', 13)}</button>
        <button class="icon" data-act="layerDel:${l.id}" title="Remover camada">${MC_icon('trash', 13)}</button></div>`).join('');
    let h = `<div class="section"><h4>Camadas (a de cima fica na frente)</h4><div class="layer-list">${list}</div>
      <div class="row" style="margin-top:8px"><div class="btn-group">
        <button data-act="layerAdd:text">${MC_icon('plus', 13)} Texto</button><button data-act="layerAdd:shape">${MC_icon('plus', 13)} Forma</button><button data-act="layerAdd:image">${MC_icon('plus', 13)} Imagem</button>
      </div></div><p class="hint">Clique numa camada na prévia para escolher e arrastar.</p></div>`;
    if (!sel) return h;
    h += `<div class="section layer-editor-head"><h4>Camada: ${MC.escape(layerName(sel))}</h4>
      ${sw('field', 'Campo editável', !!sel.field)}
      ${sel.field ? `<div class="row"><label>Nome do campo</label><input class="look-name" data-field-name="${sel.id}" value="${MC.escape(sel.field.name || '')}" placeholder="Ex.: Nome, Cargo"></div>` : ''}
      <div class="row"><label>Começa em</label><input class="val wide" data-ltime="start" value="${(sel.start || 0).toFixed(2)}"><span class="hint">s</span>
        <label style="width:auto;margin-left:8px">Dura</label><input class="val wide" data-ltime="length" value="${sel.length.toFixed(2)}"><span class="hint">s</span></div></div>`;
    if (sel.type === 'text') h += textSection(sel);
    if (sel.type === 'shape') h += shapeSection(sel);
    h += frameSection(sel);
    h += `<div class="section"><h4>Animação da camada</h4></div>` + animSection(sel);
    return h;
  }

  function textSection(c) {
    const t = c.text;
    const subNote = c.subtitle ? `<div class="section"><p class="hint" style="margin:0 0 8px">Esta é uma legenda. Fonte, cor, tamanho e posição de todas as legendas ficam no painel <b>Legendas</b>.</p><button class="action-btn" data-act="openSubtitles">${MC_icon('captions', 14)} Abrir o painel Legendas</button></div>` : '';
    return `${subNote}<div class="section"><h4>Texto</h4><textarea class="text-input" data-text="content" spellcheck="true">${MC.escape(t.content)}</textarea></div>
      <div class="section"><h4>Fonte</h4>
        <div class="row"><select data-text="font">${MC.FONTS.map((f) => `<option ${f === t.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
        ${slider('textSize', 'Tamanho', c)}
        <div class="row"><label>Cor</label><input type="color" data-text="color" value="${t.color}">
          <div class="btn-group" style="flex:0 0 auto">
            <button data-act="bold" class="${t.bold ? 'active' : ''}" style="font-weight:700;width:32px">B</button>
            <button data-act="italic" class="${t.italic ? 'active' : ''}" style="font-style:italic;width:32px">I</button>
          </div></div>
        <div class="row"><label>Letras</label><select data-text="case">${MC.TEXT_CASES.map(([k, l]) => `<option value="${k}" ${(t.case || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
        <div class="row"><label title="De onde o texto cresce quando muda: bom para tarjas de nome">Fixar pela</label><div class="btn-group">
          ${[['left', 'Esquerda'], ['', 'Centro'], ['right', 'Direita']].map(([k, l]) => `<button data-act="anchor:${k}" class="${(t.anchor || '') === k ? 'active' : ''}">${l}</button>`).join('')}
        </div></div>
        <div class="row"><label>Alinhamento</label><div class="btn-group">
          ${['left', 'center', 'right'].map((a) => `<button data-act="align:${a}" class="${t.align === a ? 'active' : ''}">${MC_icon('align' + a[0].toUpperCase() + a.slice(1), 15)}</button>`).join('')}
        </div></div></div>
      <div class="section"><h4>Caixa do texto</h4>
        ${t.boxW > 0 ? `${slider('boxW', 'Largura', c)}${slider('boxH', 'Altura', c)}
        <p class="hint">O texto quebra linha sozinho dentro da largura da caixa. Na prévia, arraste as alças das laterais, de cima e de baixo.</p>
        <button class="action-btn" data-act="textBox:off">Voltar ao tamanho automático</button>`
        : `<p class="hint">Tamanho automático: a caixa acompanha o texto. Arraste as alças das laterais, de cima ou de baixo na prévia para escolher a largura e a altura; o texto quebra linha dentro dela.</p>
        <button class="action-btn" data-act="textBox:on">Prender a largura atual</button>`}</div>
      <div class="section"><h4>Contorno e sombra</h4>
        <div class="row"><label>Cor do contorno</label><input type="color" data-text="stroke" value="${t.stroke}"></div>
        ${slider('strokeWidth', 'Espessura', c)}
        ${sw('shadow', 'Sombra', t.shadow)}</div>
      <div class="section"><h4>Fundo (tarja)</h4>
        ${sw('bg', 'Mostrar fundo', t.bg)}
        <div class="row"><label>Cor do fundo</label><input type="color" data-text="bgColor" value="${t.bgColor}"></div>
        ${slider('bgOpacity', 'Opacidade', c)}
        ${t.bg ? `${slider('bgRadius', 'Cantos', c)}${slider('bgPadX', 'Largura extra', c)}${slider('bgPadY', 'Altura extra', c)}
        <p class="hint">Largura e altura extra são o espaço entre o texto e a borda da tarja (como o padding).</p>` : ''}</div>`;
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
        ${[['play', 'Reproduzir / pausar'], ['shuttleBack', 'Retroceder / mais devagar'], ['shuttleFwd', 'Acelerar'], ['split', 'Dividir no cursor'], ['markIn', 'Marcar início do trecho'], ['markOut', 'Marcar fim do trecho'], ['pointer', 'Setinha'], ['moveAll', 'Mover do clipe em diante'], ['delete', 'Excluir clipe'], ['copy', 'Copiar clipes'], ['paste', 'Colar no cursor'], ['duplicate', 'Duplicar'], ['undo', 'Desfazer'], ['redo', 'Refazer'], ['frameFwd', 'Quadro a quadro'], ['zoomIn', 'Aumentar zoom'], ['zoomOut', 'Diminuir zoom'], ['export', 'Exportar']]
          .map(([id, l]) => `<kbd>${MC.escape(MC.keyLabel(MC.keyFor(id)))}</kbd><span>${l}</span>`).join('')}
      </div>
      <p class="hint" style="margin-top:12px">Para mudar os atalhos, use o menu <b>Atalhos</b> lá em cima.</p></div></div>`;
  }

  function tabsFor(c, media) {
    if (c.type === 'text') return [['texto', 'Texto'], ['animacao', 'Animação'], ['quadro', 'Posição']];
    if (c.type === 'shape') return [['forma', 'Forma'], ['animacao', 'Animação'], ['quadro', 'Posição']];
    if (c.type === 'group') return (c.layers || []).some((l) => l.field) ? [['campos', 'Campos'], ['camadas', 'Camadas'], ['animacao', 'Animação'], ['quadro', 'Posição']] : [['camadas', 'Camadas'], ['animacao', 'Animação'], ['quadro', 'Posição']];
    if (c.type === 'audio') return [['audio', 'Áudio'], ['velocidade', 'Velocidade']];
    const t = [['quadro', 'Quadro'], ['ajustes', 'Efeitos'], ['areas', 'Áreas']];
    if (c.type === 'image') t.push(['animacao', 'Animação']);
    if (c.type === 'video') t.push(['velocidade', 'Velocidade']);
    if (c.type === 'video' && media && media.hasAudio) t.push(['audio', 'Áudio']);
    return t;
  }

  function render() {
    const sel = MC.selectedClips();
    const setAreaEdit = (id) => { if (MC.state.areaEdit !== id) { MC.state.areaEdit = id; MC.redraw(); } };
    if (sel.length !== 1 && MC.state.groupEdit) { MC.state.groupEdit = null; MC.redraw(); }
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
    const title = c.type === 'text' ? 'Texto' : c.type === 'shape' ? 'Forma' : c.type === 'group' ? c.name || 'Grupo' : media ? media.name : 'Clipe';
    let body = '';
    if (tab === 'quadro') body = frameSection(c);
    else if (tab === 'ajustes') body = adjustSection(c);
    else if (tab === 'areas') body = areasSection(c);
    else if (tab === 'velocidade') body = speedSection(c);
    else if (tab === 'audio') body = audioSection(c, media);
    else if (tab === 'texto') body = textSection(c);
    else if (tab === 'forma') body = shapeSection(c);
    else if (tab === 'animacao') body = animSection(c);
    else if (tab === 'camadas') body = layersSection(c);
    else if (tab === 'campos') body = fieldsSection(c);
    if (c.type === 'group') body = groupHead(c) + body;
    // modo de edição do grupo (a prévia passa a selecionar camadas)
    if (c.type === 'group' && tab === 'camadas') {
      if (!MC.state.groupEdit || MC.state.groupEdit.clipId !== c.id) MC.state.groupEdit = { clipId: c.id, layerId: (c.layers[c.layers.length - 1] || {}).id };
    } else if (MC.state.groupEdit) MC.state.groupEdit = null;
    MC.redraw();
    box.innerHTML = `<div class="panel-head" title="${MC.escape(title)}"><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${MC.escape(title)}</span></div>
      <div class="hint" style="padding:0 14px 10px">Início ${MC.fmtTime(c.start)} · Duração ${MC.fmtTime(c.length)}</div>
      <div class="tabs">${tabs.map(([k, l]) => `<button data-tab="${k}" class="${k === tab ? 'active' : ''}">${l}</button>`).join('')}</div>${body}`;
  }

  /** Item que os controles editam: o clipe, ou a camada escolhida quando se edita um grupo. */
  const current = () => {
    const c = MC.selectedClips()[0];
    if (c && c.type === 'group' && tab === 'camadas') {
      const ge = MC.state.groupEdit;
      return (ge && ge.clipId === c.id && c.layers.find((l) => l.id === ge.layerId)) || null;
    }
    return c;
  };
  const group = () => { const c = MC.selectedClips()[0]; return c && c.type === 'group' ? c : null; };

  // ---------- eventos ----------
  box.addEventListener('input', (e) => {
    const g = group();
    if (g && e.target.dataset.fieldtext) {
      const l = g.layers.find((x) => x.id === e.target.dataset.fieldtext);
      if (l) MC.live(() => { l.text.content = e.target.value; });
      return;
    }
    if (g && e.target.dataset.groupName !== undefined) { MC.live(() => { g.name = e.target.value; }); return; }
    if (g && e.target.dataset.fieldName) {
      const l = g.layers.find((x) => x.id === e.target.dataset.fieldName);
      if (l && l.field) MC.live(() => { l.field.name = e.target.value; });
      return;
    }
    const c = current();
    if (!c) return;
    if (e.target.dataset.shape) { MC.live(() => { c.shape[e.target.dataset.shape] = e.target.value; }); return; }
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
    const g = group();
    if (g && (e.target.dataset.fieldtext || e.target.dataset.groupName !== undefined || e.target.dataset.fieldName)) { MC.endEdit(); return; }
    if (e.target.dataset.shape) { MC.endEdit(); return; }
    if (g && e.target.dataset.ltime) {
      const l = current();
      const v = parseFloat(String(e.target.value).replace(',', '.'));
      if (l && !isNaN(v)) MC.edit(() => {
        if (e.target.dataset.ltime === 'start') l.start = MC.clamp(v, 0, Math.max(0, g.length - 0.1));
        else l.length = MC.clamp(v, 0.1, 3600);
        if (l.start + l.length > g.length) g.length = l.start + l.length; // o grupo cresce para caber
      });
      return;
    }
    const c = current();
    if (!c) return;
    if (e.target.dataset.anim) {
      const which = e.target.dataset.anim;
      MC.edit(() => { c.anim = c.anim || { in: { type: 'none', dur: 0.5 }, out: { type: 'none', dur: 0.5 } }; c.anim[which].type = e.target.value; });
      return;
    }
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
      else if (tk === 'case') MC.edit(() => { c.text.case = e.target.value; });
      else MC.endEdit();
      return;
    }
    const s = e.target.dataset.sw;
    if (s) {
      MC.edit(() => {
        if (s === 'field') c.field = e.target.checked ? { name: c.type === 'text' ? 'Texto' : 'Imagem' } : null;
        else if (s === 'muted') c.audio.muted = e.target.checked;
        else if (s === 'clipReverse') MC.setReverse(c, e.target.checked);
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
    const g = group();
    if (g) {
      const [gn, ga] = act.split(':');
      const idx = ga ? g.layers.findIndex((l) => l.id === ga) : -1;
      if (gn === 'ungroup') return MC.ungroupSelected();
      if (gn === 'saveTemplate') return MC.saveGroupAsTemplate(g);
      if (gn === 'layerUp' && idx >= 0 && idx < g.layers.length - 1) { MC.edit(() => { const [l] = g.layers.splice(idx, 1); g.layers.splice(idx + 1, 0, l); }); return; }
      if (gn === 'layerDown' && idx > 0) { MC.edit(() => { const [l] = g.layers.splice(idx, 1); g.layers.splice(idx - 1, 0, l); }); return; }
      if (gn === 'layerDel' && idx >= 0) {
        if (g.layers.length === 1) { MC.toast('O grupo precisa de pelo menos uma camada. Para apagar o grupo, use Excluir.'); return; }
        MC.edit(() => { g.layers.splice(idx, 1); });
        return;
      }
      if (gn === 'layerAdd') {
        let media = null;
        if (ga === 'image') {
          const files = await window.mc.openMediaDialog();
          if (!files.length) return;
          const added = await MC.importFiles([files[0]], false);
          media = added[0];
          if (!media || media.type !== 'image') { MC.toast('Escolha um arquivo de imagem (PNG, JPG…).'); return; }
        }
        MC.edit(() => {
          const base = MC.makeClip(ga === 'image' ? 'image' : ga, media, null, 0);
          const l = { id: MC.uid(), type: ga, mediaId: media ? media.id : null, start: 0, length: g.length, transform: base.transform, opacity: 1, anim: { in: { type: 'none', dur: 0.5 }, out: { type: 'none', dur: 0.5 } } };
          if (ga === 'text') { l.text = MC.defaultText(); l.transform.y = 0.5; }
          if (ga === 'shape') l.shape = MC.defaultShape();
          if (ga === 'image') l.transform.scale = 0.25;
          g.layers.push(l);
          MC.state.groupEdit = { clipId: g.id, layerId: l.id };
        });
        return;
      }
      if (gn === 'fieldImage') {
        const l = g.layers.find((x) => x.id === ga);
        const files = await window.mc.openMediaDialog();
        if (!files.length || !l) return;
        const added = await MC.importFiles([files[0]], false);
        if (added[0] && added[0].type === 'image') MC.edit(() => { l.mediaId = added[0].id; });
        else MC.toast('Escolha um arquivo de imagem (PNG, JPG…).');
        return;
      }
    }
    if (act === 'openSubtitles') { MC.showLeftPanel('subtitles'); return; }
    if (act.startsWith('stabLevel:')) { try { localStorage.setItem('mc.stabLevel', act.split(':')[1]); } catch (_) {} render(); return; }
    if (act === 'stabCancel') { window.mc.stabilizeCancel(); return; }
    if (act === 'stabRun') { const sc = current(); if (sc && sc.type === 'video') runStabilize(sc); return; }
    if (act === 'stabUndo') {
      const sc = current();
      if (sc && sc.stabilized) MC.edit(() => { sc.mediaId = sc.stabilized.mediaId; sc.inPoint = sc.stabilized.inPoint; delete sc.stabilized; });
      return;
    }
    if (act === 'lutImport') {
      const r = await window.mc.lutImport();
      if (!r) return;
      if (r.error) { MC.toast('Esta LUT não pôde ser lida: ' + r.error, 5000); return; }
      MC.edit(() => { for (const x of MC.selectedClips()) if (x.type === 'video' || x.type === 'image') { x.adjust = MCEffects.normAdjust(x.adjust); x.adjust.lut = { file: r.file, name: r.name, amount: 100 }; } });
      return;
    }
    if (act === 'lutRemove') { MC.edit(() => { for (const x of MC.selectedClips()) if (x.adjust) x.adjust.lut = null; }); return; }
    if (act === 'fxPaste') {
      if (!clipboardFx) return;
      MC.edit(() => { for (const x of MC.selectedClips()) if (x.type === 'video' || x.type === 'image') x.adjust = Object.assign(MCEffects.normAdjust(x.adjust), MC.clone(clipboardFx)); });
      MC.toast('Efeitos colados.');
      return;
    }
    const c = current();
    if (!c) return;
    const [name, arg] = act.split(':');
    if (name.startsWith('kf')) { keyframeAction(c, act.split(':')); return; }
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
      case 'trackRun': runTrack(c, arg); break;
      case 'groupFit': MC.edit(() => { if (arg === 'off') c.fit = 'off'; else delete c.fit; }); break;
      case 'trackCancel': window.mc.areaTrackCancel(); break;
      case 'trackOff': MC.edit(() => { const a = (c.areas || []).find((x) => x.id === arg); if (a) { const p = MC.areaNow(c, a); a.x = p.x; a.y = p.y; delete a.track; } }); break;
      case 'eqPreset': {
        const pr = MCEffects.EQ_PRESETS[arg];
        MC.edit(() => { c.audio.eq = pr ? { bass: pr.bass, mid: pr.mid, treble: pr.treble } : { bass: 0, mid: 0, treble: 0 }; });
        break;
      }
      case 'speed': setSpeed(c, Number(arg)); break;
      case 'smooth': MC.edit(() => MC.setSmooth(c, arg)); break;
      case 'noise': MC.edit(() => { c.audio.noise = arg || ''; delete c.audio.denoise; }); break;
      case 'voice': MC.edit(() => { c.audio.voice = arg || ''; }); break;
      case 'bold': MC.edit(() => { c.text.bold = !c.text.bold; }); break;
      case 'italic': MC.edit(() => { c.text.italic = !c.text.italic; }); break;
      case 'align': MC.edit(() => { c.text.align = arg; }); break;
      case 'textBox': {
        // liga/desliga a caixa com largura fixa (a âncora mantém o texto no lugar)
        const cv = MC.state.project.canvas;
        const ctxm = document.createElement('canvas').getContext('2d');
        MC.edit(() => {
          if (arg === 'on') {
            const b = MC.graphicBox(ctxm, c, (1080 * cv.w) / cv.h, 1080);
            c.text.boxW = Math.ceil((b.w / (c.transform.scale || 1)) * 10) / 10;
          } else { delete c.text.boxW; delete c.text.boxH; }
        });
        break;
      }
      case 'anchor': {
        // mantém o texto no mesmo lugar ao trocar a âncora
        const old = c.text.anchor || '';
        const ctxm = document.createElement('canvas').getContext('2d');
        const cv = MC.state.project.canvas;
        const b = MC.graphicBox(ctxm, c, cv.w, cv.h);
        const k = (a) => (a === 'left' ? -0.5 : a === 'right' ? 0.5 : 0);
        MC.edit(() => {
          c.text.anchor = arg || '';
          c.transform.x += ((k(arg) - k(old)) * b.w * Math.cos(b.rad)) / cv.w;
          c.transform.y += ((k(arg) - k(old)) * b.w * Math.sin(b.rad)) / cv.h;
        });
        break;
      }
      case 'shapeKind': MC.edit(() => { c.shape.kind = arg; if (arg === 'circle') c.shape.h = c.shape.w = Math.max(c.shape.w, c.shape.h) > 600 ? 300 : c.shape.w; if (arg === 'line') c.shape.h = Math.min(c.shape.h, 12); }); break;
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

  function keyframeAction(c, [name, a1, a2]) {
    const local = MC.state.time - c.start;
    if (name === 'kf') {
      if (!MC.cursorInClip(c)) { MC.toast('Leve o cursor para dentro do clipe para criar um keyframe.'); return; }
      const props = KF_GROUPS[a1];
      const t = MC.clipLocalTime(c);
      const on = props.every((p) => MCKeys.indexAt(c, p, t) >= 0);
      MC.edit(() => {
        for (const p of props) {
          if (on) MCKeys.remove(c, p, t);
          else MCKeys.set(c, p, t, MC.propValue(c, p));
        }
      });
      return;
    }
    if (name === 'kfNav') {
      const props = tab === 'audio' ? ['volume'] : MCKeys.VISUAL_PROPS;
      const ts = MCKeys.times(c, props);
      const dir = Number(a1);
      const tgt = dir < 0 ? ts.filter((t) => t < local - MCKeys.EPS).pop() : ts.find((t) => t > local + MCKeys.EPS);
      if (tgt == null) { MC.toast(dir < 0 ? 'Não há keyframe antes do cursor.' : 'Não há keyframe depois do cursor.'); return; }
      MC.pause();
      MC.seek(c.start + MC.clamp(tgt, 0, c.length - 1e-3));
      return;
    }
    if (name === 'kfClear') {
      const props = a1.split(',').flatMap((g) => KF_GROUPS[g]);
      MC.edit(() => { for (const p of props) MCKeys.clear(c, p, MC.clipLocalTime(c)); });
      MC.toast('Keyframes removidos. O valor do cursor ficou fixo.');
      return;
    }
    if (name === 'kfEase') {
      const props = a2.split(',').flatMap((g) => KF_GROUPS[g]);
      MC.edit(() => {
        for (const p of props) { const i = MCKeys.indexAt(c, p, local); if (i >= 0) MCKeys.list(c, p)[i].e = a1; }
      });
    }
  }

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
    // sempre começa no mesmo quadro: no reverso ele é o fim do trecho
    const back = MCTime.reversed(c), out = MCTime.outPoint(c);
    if (m && m.duration) len = Math.min(len, (back ? out : m.duration - (c.inPoint || 0)) / speed);
    MC.edit(() => {
      MCKeys.scaleTimes(c, old / speed); // os keyframes acompanham o mesmo trecho do vídeo
      c.speed = speed;
      c.length = Math.max(0.1, len);
      if (back) c.inPoint = Math.max(0, out - c.length * speed);
      c.audio.fadeIn = Math.min(c.audio.fadeIn, c.length);
      c.audio.fadeOut = Math.min(c.audio.fadeOut, c.length);
    });
  }

  MC.on('keys', () => { if (!MC.selectedClips().length) render(); });
  MC.on('selection', render);
  MC.on('project', render);
  MC.on('cleanaudio', () => { if (tab === 'audio') render(); });
  MC.on('picker', () => { if (tab === 'ajustes') render(); });
  MC.on('areasel', () => { if (tab === 'areas') render(); });
  box.addEventListener('pointerdown', (e) => {
    const li = e.target.closest('[data-layer]');
    if (li && !e.target.closest('button')) {
      const g = group();
      if (g) { MC.state.groupEdit = { clipId: g.id, layerId: li.dataset.layer }; render(); MC.redraw(); }
      return;
    }
    const item = e.target.closest('[data-area]');
    if (item && MC.state.areaSel !== item.dataset.area) { MC.state.areaSel = item.dataset.area; MC.redraw(); box.querySelectorAll('.area-item').forEach((x) => x.classList.toggle('sel', x === item)); }
  });
  MC.on('change', (d) => { if (!(d && d.live)) render(); });
  // com keyframes, os valores e os losangos mudam com o cursor
  let timeT = 0;
  MC.on('time', () => {
    const c = MC.selectedClips()[0];
    if (!c || MC.selectedClips().length !== 1 || !MCKeys.has(c) || (tab !== 'quadro' && tab !== 'audio')) return;
    if (box.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // não atrapalha quem digita
    if (timeT) return;
    timeT = setTimeout(() => { timeT = 0; render(); }, MC.state.playing ? 150 : 30);
  });
  MC.on('layersel', () => { if (tab === 'camadas') render(); });
  MC.on('editGroup', (id) => {
    const g = MC.clipById(id);
    if (!g) return;
    MC.state.selection = new Set([id]);
    tab = 'camadas';
    MC.state.groupEdit = { clipId: id, layerId: (g.layers[g.layers.length - 1] || {}).id };
    MC.emit('selection');
  });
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
