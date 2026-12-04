'use strict';
/* maincut — Sobre e suporte, atalhos configuráveis, copiar e colar na timeline,
   painéis com largura ajustável e medidor de áudio */
(function () {
  const S = MC.state;
  const root = document.getElementById('modalRoot');
  const store = {
    get: (k, d) => { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (_) { return d; } },
    set: (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (_) {} },
  };

  // =====================================================================
  // Atalhos do teclado
  // =====================================================================
  MC.KEY_ACTIONS = [
    { id: 'play', label: 'Reproduzir / pausar', group: 'Reprodução', def: 'Space' },
    { id: 'frameBack', label: 'Quadro anterior', group: 'Reprodução', def: 'ArrowLeft' },
    { id: 'frameFwd', label: 'Próximo quadro', group: 'Reprodução', def: 'ArrowRight' },
    { id: 'back1s', label: 'Voltar 1 segundo', group: 'Reprodução', def: 'Shift+ArrowLeft' },
    { id: 'fwd1s', label: 'Avançar 1 segundo', group: 'Reprodução', def: 'Shift+ArrowRight' },
    { id: 'toStart', label: 'Ir para o início', group: 'Reprodução', def: 'Home' },
    { id: 'toEnd', label: 'Ir para o fim', group: 'Reprodução', def: 'End' },
    { id: 'split', label: 'Dividir no cursor', group: 'Edição', def: 'C' },
    { id: 'delete', label: 'Excluir', group: 'Edição', def: 'Delete' },
    { id: 'copy', label: 'Copiar clipes', group: 'Edição', def: 'Ctrl+C' },
    { id: 'paste', label: 'Colar clipes no cursor', group: 'Edição', def: 'Ctrl+V' },
    { id: 'duplicate', label: 'Duplicar', group: 'Edição', def: 'Ctrl+D' },
    { id: 'selectAll', label: 'Selecionar tudo', group: 'Edição', def: 'Ctrl+A' },
    { id: 'deselect', label: 'Limpar seleção', group: 'Edição', def: 'Escape' },
    { id: 'group', label: 'Agrupar', group: 'Edição', def: 'Ctrl+G' },
    { id: 'ungroup', label: 'Desagrupar', group: 'Edição', def: 'Ctrl+Shift+G' },
    { id: 'undo', label: 'Desfazer', group: 'Edição', def: 'Ctrl+Z' },
    { id: 'redo', label: 'Refazer', group: 'Edição', def: 'Ctrl+Y' },
    { id: 'zoomIn', label: 'Aumentar zoom da timeline', group: 'Timeline', def: '+' },
    { id: 'zoomOut', label: 'Diminuir zoom da timeline', group: 'Timeline', def: '-' },
    { id: 'zoomFit', label: 'Ajustar timeline à tela', group: 'Timeline', def: 'Ctrl+0' },
    { id: 'snap', label: 'Ligar / desligar o ímã', group: 'Timeline', def: 'M' },
    { id: 'new', label: 'Novo projeto', group: 'Projeto', def: 'Ctrl+N' },
    { id: 'open', label: 'Abrir projeto', group: 'Projeto', def: 'Ctrl+O' },
    { id: 'save', label: 'Salvar', group: 'Projeto', def: 'Ctrl+S' },
    { id: 'saveAs', label: 'Salvar como', group: 'Projeto', def: 'Ctrl+Shift+S' },
    { id: 'export', label: 'Exportar', group: 'Projeto', def: 'Ctrl+E' },
  ];
  // atalhos extras fixos (continuam valendo além dos configuráveis)
  const ALIASES = { Backspace: 'delete', 'Ctrl+Shift+Z': 'redo', 'Ctrl++': 'zoomIn', 'Ctrl+-': 'zoomOut' };

  let userKeys = store.get('mc.keys', {});
  MC.keyFor = (id) => {
    if (userKeys[id] !== undefined) return userKeys[id];
    const a = MC.KEY_ACTIONS.find((x) => x.id === id);
    return a ? a.def : '';
  };

  /** Combinação no formato "Ctrl+Shift+K" a partir do evento (independe do layout ABNT/US para + e -). */
  MC.comboFromEvent = (e) => {
    let k = e.key;
    if (!k || ['Control', 'Shift', 'Alt', 'Meta', 'AltGraph', 'CapsLock'].includes(k)) return null;
    if (k === ' ') k = 'Space';
    if (k === '=' ) k = '+';
    if (k === '_') k = '-';
    if (k.length === 1) k = k.toUpperCase();
    const parts = [];
    if (e.ctrlKey || e.metaKey) parts.push('Ctrl');
    if (e.altKey) parts.push('Alt');
    // Shift faz parte de "+" em vários teclados: não conta para + e -
    if (e.shiftKey && k !== '+' && k !== '-') parts.push('Shift');
    parts.push(k);
    return parts.join('+');
  };
  const KEY_NAMES = { Space: 'Espaço', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', Delete: 'Del', Escape: 'Esc', Home: 'Home', End: 'End' };
  const fixLabel = (c) => {
    if (!c) return '—';
    if (c === '+' || c.endsWith('++')) return c;
    return c.split('+').map((p) => KEY_NAMES[p] || p).join('+');
  };
  MC.keyLabel = fixLabel;

  /** Ação ligada a um evento de teclado (ou null). */
  MC.actionForEvent = (e) => {
    const combo = MC.comboFromEvent(e);
    if (!combo) return null;
    for (const a of MC.KEY_ACTIONS) if (MC.keyFor(a.id) === combo) return a.id;
    return ALIASES[combo] || null;
  };

  let capturing = null;
  function shortcutsModal() {
    const groups = [...new Set(MC.KEY_ACTIONS.map((a) => a.group))];
    root.innerHTML = `<div class="modal wide" id="keysModal">
      <header>Atalhos do teclado<button class="icon" data-k="close">${MC_icon('x', 16)}</button></header>
      <div class="body">
        <p class="hint" style="margin-top:0">Clique no atalho e aperte a nova tecla (ou combinação com Ctrl, Shift e Alt). <kbd>Esc</kbd> cancela, <kbd>Backspace</kbd> deixa sem atalho.</p>
        <div class="keys-list">${groups.map((g) => `<div class="key-group">${g}</div>` + MC.KEY_ACTIONS.filter((a) => a.group === g).map((a) => `
          <div class="key-row${capturing === a.id ? ' capturing' : ''}" data-key-row="${a.id}"><span>${a.label}</span>
            <button class="kb" data-key="${a.id}">${capturing === a.id ? 'Pressione uma tecla…' : MC.escape(fixLabel(MC.keyFor(a.id)))}</button></div>`).join('')).join('')}
        </div>
      </div>
      <footer><button class="secondary" data-k="reset" style="margin-right:auto">Restaurar padrões</button><button class="primary" data-k="close">Pronto</button></footer></div>`;
  }
  root.addEventListener('click', (e) => {
    if (!document.getElementById('keysModal')) return;
    const kb = e.target.closest('[data-key]');
    if (kb) { capturing = capturing === kb.dataset.key ? null : kb.dataset.key; shortcutsModal(); return; }
    const k = e.target.closest('[data-k]');
    if (!k) return;
    if (k.dataset.k === 'close') { capturing = null; root.innerHTML = ''; MC.emit('keys'); }
    if (k.dataset.k === 'reset') { userKeys = {}; store.set('mc.keys', userKeys); capturing = null; shortcutsModal(); MC.emit('keys'); }
  });
  // captura da tecla nova (antes de qualquer outro atalho)
  window.addEventListener('keydown', (e) => {
    if (!capturing || !document.getElementById('keysModal')) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.key === 'Escape') { capturing = null; shortcutsModal(); return; }
    let combo = e.key === 'Backspace' && !e.ctrlKey && !e.shiftKey ? '' : MC.comboFromEvent(e);
    if (combo === null) return; // só um modificador por enquanto
    if (combo) {
      // a tecla sai de quem já a usava
      for (const a of MC.KEY_ACTIONS) if (a.id !== capturing && MC.keyFor(a.id) === combo) userKeys[a.id] = '';
    }
    userKeys[capturing] = combo;
    store.set('mc.keys', userKeys);
    const label = MC.KEY_ACTIONS.find((a) => a.id === capturing).label;
    capturing = null;
    shortcutsModal();
    MC.toast(combo ? `${label}: ${fixLabel(combo)}` : `${label}: sem atalho`);
    MC.emit('keys');
  }, true);
  MC.openShortcuts = () => { capturing = null; shortcutsModal(); };

  // =====================================================================
  // Sobre e suporte
  // =====================================================================
  let version = '';
  window.mc.version().then((v) => { version = v; });
  MC.openAbout = () => {
    root.innerHTML = `<div class="modal" id="aboutModal">
      <header>Sobre<button class="icon" data-ab="close">${MC_icon('x', 16)}</button></header>
      <div class="body">
        <div class="about-head"><img src="assets/logo.png" alt="">
          <div><h2>maincut</h2><p class="hint">Versão ${MC.escape(version)}</p>
            <button class="update-btn" data-ab="update">Procurar atualização</button></div></div>
        <p class="hint" style="margin-top:14px">Editor de vídeo rápido e intuitivo para Windows. Funciona offline, sem marca d'água e sem limite de tamanho.</p>
        <p class="hint">Desenvolvido por <b>João Pedro Amorim</b> e <b>Claude</b> (Anthropic).</p>
        <div class="about-sep"></div>
        <b>Suporte</b>
        <p class="hint" style="margin:4px 0 0">Precisa de ajuda? Deixe o seu e-mail que entraremos em contato.</p>
        <div class="support-row"><input type="email" id="supportEmail" placeholder="seu@email.com" spellcheck="false"><button class="small-btn" data-ab="send">Enviar</button></div>
        <p class="hint" id="supportMsg" style="min-height:18px;margin-top:6px"></p>
      </div></div>`;
    setTimeout(() => document.getElementById('supportEmail')?.focus(), 50);
  };
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-ab]');
    if (!b || !document.getElementById('aboutModal')) return;
    if (b.dataset.ab === 'close') root.innerHTML = '';
    if (b.dataset.ab === 'update') MC.toast('A atualização automática chega na próxima versão do maincut.', 3500);
    if (b.dataset.ab === 'send') sendSupport(b);
  });
  root.addEventListener('keydown', (e) => { if (e.target.id === 'supportEmail' && e.key === 'Enter') root.querySelector('[data-ab="send"]').click(); });
  async function sendSupport(btn) {
    const input = document.getElementById('supportEmail');
    const msg = document.getElementById('supportMsg');
    const email = (input.value || '').trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email)) { msg.textContent = 'Digite um e-mail válido.'; msg.className = 'hint warn'; input.focus(); return; }
    btn.disabled = true;
    msg.className = 'hint'; msg.textContent = 'Enviando…';
    const r = await window.mc.supportRequest(email, version).catch(() => ({ ok: false }));
    btn.disabled = false;
    if (r && r.ok) { msg.textContent = 'Recebemos o seu pedido. Vamos responder no seu e-mail.'; input.value = ''; return; }
    msg.className = 'hint warn';
    msg.innerHTML = (r && r.offline ? 'Sem conexão com o servidor de suporte.' : 'O servidor de suporte recusou o envio' + (r && r.message ? ` (${MC.escape(r.message.slice(0, 160))})` : '') + '.')
      + ' <a href="#" data-ab="mail" style="color:#8fb8ff">Enviar pelo seu programa de e-mail</a>';
  }
  root.addEventListener('click', (e) => {
    const a = e.target.closest('[data-ab="mail"]');
    if (!a) return;
    e.preventDefault();
    window.mc.supportMail((document.getElementById('supportEmail') || {}).value || '');
  });

  // =====================================================================
  // Copiar e colar clipes na timeline (Ctrl+C / Ctrl+V)
  // =====================================================================
  let clipboard = null; // { clips, base } — funciona entre timelines do mesmo projeto
  MC.copySelected = () => {
    const sel = MC.selectedClips();
    if (!sel.length) { MC.toast('Selecione clipes na timeline para copiar.'); return; }
    const base = Math.min(...sel.map((c) => c.start));
    clipboard = { clips: MC.clone(sel), base };
    MC.toast(sel.length === 1 ? 'Clipe copiado. Ctrl+V cola no cursor.' : `${sel.length} clipes copiados. Ctrl+V cola no cursor.`);
  };
  MC.pasteClips = () => {
    if (!clipboard || !clipboard.clips.length) { MC.toast('Nada copiado ainda (Ctrl+C).'); return; }
    const at = S.time;
    MC.edit((p) => {
      const newSel = new Set();
      for (const src of clipboard.clips) {
        if (src.mediaId && !p.media.some((m) => m.id === src.mediaId)) continue; // mídia removida
        const c = MC.clone(src);
        c.id = MC.uid();
        delete c.transition; // a transição depende do vizinho: não vai junto
        c.start = at + (src.start - clipboard.base);
        const kind = MC.trackKindFor(c.type);
        let track = p.tracks.find((t) => t.id === src.trackId && t.kind === kind);
        if (!track || MC.overlaps(track.id, c.start, c.start + c.length)) track = MC.trackWithRoom(p, kind, c.start, c.length, track && track.id);
        c.trackId = track.id;
        if (MC.overlaps(track.id, c.start, c.start + c.length)) c.start = MC.freeSpot(track.id, c.start, c.length);
        p.clips.push(c);
        newSel.add(c.id);
      }
      S.selection = newSel;
    });
    MC.emit('selection');
  };

  // =====================================================================
  // Largura dos painéis (esquerda, direita e medidor)
  // =====================================================================
  const widths = Object.assign({ left: 290, right: 300, meter: 84 }, store.get('mc.panels', {}));
  const LIM = { left: [220, 560], right: [240, 600], meter: [50, 260] };
  function applyWidths() {
    document.body.style.setProperty('--left-w', widths.left + 'px');
    document.body.style.setProperty('--right-w', widths.right + 'px');
    document.body.style.setProperty('--meter-w', widths.meter + 'px');
    MC.layoutPreview && MC.layoutPreview();
  }
  function resizer(el, key, dir) {
    el.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      el.classList.add('drag');
      const x0 = e.clientX, w0 = widths[key];
      const move = (ev) => {
        widths[key] = Math.round(MC.clamp(w0 + (ev.clientX - x0) * dir, LIM[key][0], LIM[key][1]));
        applyWidths();
      };
      const up = () => {
        el.classList.remove('drag');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        store.set('mc.panels', widths);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
    el.addEventListener('dblclick', () => { widths[key] = { left: 290, right: 300, meter: 84 }[key]; applyWidths(); store.set('mc.panels', widths); });
  }
  resizer(document.getElementById('resizeLeft'), 'left', 1);
  resizer(document.getElementById('resizeRight'), 'right', -1);
  resizer(document.getElementById('resizeMeter'), 'meter', -1);
  applyWidths();

  // =====================================================================
  // Medidor de áudio (L e R) — lê o som que a prévia está tocando
  // =====================================================================
  const meter = document.getElementById('meter');
  const mctx = meter.getContext('2d');
  let level = [-90, -90], peak = [-90, -90], peakAt = [0, 0];
  const SCALE = [0, -6, -12, -24, -36, -48, -60];
  const yOf = (db, top, h) => top + h * (Math.min(0, Math.max(-60, db)) / -60);
  function drawMeter() {
    const dpr = window.devicePixelRatio || 1;
    const cw = meter.clientWidth, ch = meter.clientHeight;
    if (!cw || !ch) return;
    if (meter.width !== Math.round(cw * dpr) || meter.height !== Math.round(ch * dpr)) { meter.width = Math.round(cw * dpr); meter.height = Math.round(ch * dpr); }
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    mctx.clearRect(0, 0, cw, ch);
    const top = 12, bottom = 22, h = ch - top - bottom;
    const labelW = 26, gap = 3;
    const barW = Math.max(4, (cw - labelW - 10 - gap) / 2);
    mctx.font = '10px "Segoe UI", sans-serif';
    mctx.textAlign = 'right';
    mctx.textBaseline = 'middle';
    for (const db of SCALE) {
      const y = yOf(db, top, h);
      mctx.fillStyle = '#5d6573';
      mctx.fillText(String(db), labelW - 4, y);
      mctx.fillStyle = '#232833';
      mctx.fillRect(labelW, Math.round(y), cw - labelW - 6, 1);
    }
    const grad = mctx.createLinearGradient(0, top, 0, top + h);
    grad.addColorStop(0, '#ff3b3b');
    grad.addColorStop(yOf(-6, 0, 1), '#ffb020');
    grad.addColorStop(yOf(-12, 0, 1), '#e8d82a');
    grad.addColorStop(yOf(-18, 0, 1), '#3ccf63');
    grad.addColorStop(1, '#1f8f45');
    for (let i = 0; i < 2; i++) {
      const x = labelW + 2 + i * (barW + gap);
      mctx.fillStyle = '#1a1e26';
      mctx.fillRect(x, top, barW, h);
      const y = yOf(level[i], top, h);
      mctx.fillStyle = grad;
      mctx.fillRect(x, y, barW, top + h - y);
      if (peak[i] > -60) { mctx.fillStyle = '#fff'; mctx.fillRect(x, yOf(peak[i], top, h), barW, 2); }
      mctx.fillStyle = '#8b93a1';
      mctx.textAlign = 'center';
      mctx.fillText(i ? 'R' : 'L', x + barW / 2, ch - 10);
      mctx.textAlign = 'right';
    }
  }
  function meterTick() {
    const now = performance.now();
    const raw = MC.audioLevels ? MC.audioLevels() : null;
    for (let i = 0; i < 2; i++) {
      const target = raw && S.playing ? raw[i] : -90;
      // sobe na hora, desce devagar (como os medidores de verdade)
      level[i] = target > level[i] ? target : Math.max(target, level[i] - 1.2);
      if (level[i] >= peak[i] || now - peakAt[i] > 1500) { peak[i] = level[i]; peakAt[i] = now; }
    }
    drawMeter();
    requestAnimationFrame(meterTick);
  }
  new ResizeObserver(drawMeter).observe(meter);
  requestAnimationFrame(meterTick);
})();
