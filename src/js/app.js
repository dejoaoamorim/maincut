'use strict';
/* maincut — ligação geral: botões, atalhos, projetos, arrastar arquivos */
(function () {
  const S = MC.state;
  MC_applyIcons();

  // ---------- projeto: novo / abrir / salvar ----------
  async function confirmDiscard() {
    if (!S.dirty) return true;
    const r = await window.mc.confirm({ message: 'Salvar as alterações do projeto atual?', buttons: ['Salvar', 'Não salvar', 'Cancelar'] });
    if (r === 2) return false;
    if (r === 0) return save(false);
    return true;
  }

  // Projeto salvo mostra o nome do arquivo. Um nome digitado no topo depois de salvar
  // vale só para aquele arquivo (nameFor): "Salvar como" ou renomear o arquivo troca o nome.
  const fileTitle = (path) => path.split(/[\\/]/).pop().replace(/\.maincut$/i, '');
  function syncName() {
    const p = S.project;
    if (S.path && !(p.name && p.nameFor === fileTitle(S.path))) {
      p.name = fileTitle(S.path);
      delete p.nameFor;
    }
    showName();
  }
  function renameProject(text) {
    const p = S.project;
    const name = text.trim();
    delete p.nameFor;
    p.name = name || (S.path ? fileTitle(S.path) : 'Projeto sem título');
    if (name && S.path) p.nameFor = fileTitle(S.path);
    showName();
    MC.setDirty(true);
  }

  function loadProject(project, path) {
    MC.pause();
    MC.ensureTimelines(project);
    S.project = project;
    S.path = path;
    syncName();
    S.selection.clear();
    S.time = 0;
    S.visuals = {};
    MC.resetProxies();
    S.missing = new Set();
    S.relinked = {};
    MC.resetHistory();
    MC.setDirty(false);
    MC.autosave.reset();
    MC.emit('project');
    MC.emit('change');
    MC.emit('time');
    checkMissing().then(() => project.media.forEach((m) => MC.loadVisuals(m)));
    setTimeout(() => MC.zoomFit(), 50);
  }

  async function checkMissing() {
    const p = S.project;
    if (!p.media.length) return;
    const ok = await window.mc.mediaExists(p.media.map((m) => m.path));
    p.media.forEach((m, i) => { if (!ok[i]) S.missing.add(m.id); });
    if (S.missing.size) {
      MC.toast(`${S.missing.size} arquivo(s) do projeto não foram encontrados. No painel Mídia, clique com o botão direito para localizar ou apagar.`, 6000);
      MC.emit('project');
    }
  }

  /** Aponta a mídia para o arquivo no lugar novo. Fica fora do histórico: desfazer não volta ao caminho antigo. */
  function setMediaFile(m, info) {
    const f = { path: info.path, name: info.name, duration: info.duration || m.duration, width: info.width, height: info.height, hasAudio: info.hasAudio };
    if (info.alpha) { f.alpha = true; f.origPath = info.origPath; } // GIF animado convertido
    Object.assign(m, f);
    S.relinked[m.id] = f;
    S.missing.delete(m.id);
    delete S.visuals[m.id];
  }

  MC.relinkMedia = async (m) => {
    const file = await window.mc.relink(m.name);
    if (!file) return;
    try {
      const info = await window.mc.probe(file);
      if (info.type !== m.type) { MC.toast('Esse arquivo é de outro tipo. Escolha ' + ({ video: 'um vídeo', audio: 'um áudio', image: 'uma imagem' }[m.type]) + '.', 4000); return; }
      const shorter = m.duration && info.duration && info.duration < m.duration - 0.5;
      setMediaFile(m, info);
      // tenta achar os outros arquivos que faltam na mesma pasta
      const dir = file.replace(/[\\/][^\\/]+$/, '');
      const sep = file.includes('\\') ? '\\' : '/';
      const others = S.project.media.filter((x) => S.missing.has(x.id));
      let found = 1;
      if (others.length) {
        const cands = others.map((x) => dir + sep + (x.origPath || x.path).split(/[\\/]/).pop());
        const ex = await window.mc.mediaExists(cands);
        for (let i = 0; i < others.length; i++) {
          if (!ex[i]) continue;
          const other = await window.mc.probe(cands[i]).catch(() => null);
          if (other && other.type === others[i].type) { setMediaFile(others[i], other); found++; }
        }
      }
      MC.setDirty(true);
      MC.emit('change');
      S.project.media.forEach((x) => { if (!S.missing.has(x.id) && !S.visuals[x.id]) MC.loadVisuals(x); });
      MC.emit('project');
      const left = S.project.media.filter((x) => S.missing.has(x.id)).length;
      if (shorter) MC.toast('Arquivo localizado, mas ele é mais curto que o original. Confira os clipes na timeline.', 6000);
      else MC.toast((found > 1 ? `${found} arquivos localizados nessa pasta.` : 'Arquivo localizado.') + (left ? ` Ainda faltam: ${left}.` : '') + ' Salve o projeto para guardar o novo local.', 5000);
    } catch (_) { MC.toast('Não foi possível abrir esse arquivo.'); }
  };

  async function newProject() {
    if (!(await confirmDiscard())) return;
    loadProject(MC.newProject(), null);
  }

  async function openProject(givenPath) {
    if (!(await confirmDiscard())) return;
    try {
      const r = await window.mc.openProject(givenPath);
      if (!r) return;
      const data = JSON.parse(r.data);
      if (!data || !Array.isArray(data.clips) || !Array.isArray(data.tracks)) throw new Error('arquivo inválido');
      loadProject(data, r.path);
      MC.toast('Projeto aberto: ' + r.path.split(/[\\/]/).pop());
    } catch (err) {
      MC.toast('Não foi possível abrir o projeto.');
    }
  }

  async function save(saveAs) {
    const p = S.project;
    const suggested = S.path || (p.name || 'Projeto') + '.maincut';
    const out = await window.mc.saveProject(JSON.stringify(p, null, 1), saveAs ? suggested : S.path || suggested, saveAs || !S.path);
    if (!out) return false;
    S.path = out;
    syncName();
    MC.setDirty(false);
    MC.autosave.reset();
    MC.toast('Projeto salvo.');
    return true;
  }
  MC.saveProject = save;
  MC.openProjectPath = openProject;
  MC.newProjectFlow = newProject;
  /** Salva num caminho dado, sem perguntar (Automação). */
  MC.saveProjectAs = async (file) => {
    const out = await window.mc.saveProject(JSON.stringify(S.project, null, 1), file, false);
    if (!out) return null;
    S.path = out;
    syncName();
    MC.setDirty(false);
    MC.autosave.reset();
    return out;
  };

  // ---------- salvamento automático e recuperação ----------
  // Enquanto há alterações não salvas, grava uma cópia de segurança fora do
  // .maincut do usuário. Ela some ao salvar, descartar ou fechar normalmente;
  // se ainda existir ao abrir o app, o maincut caiu e oferecemos recuperar.
  MC.autosave = (() => {
    const INTERVAL = 30 * 1000; // suposição: 30 s equilibra segurança e custo de gravar
    let last = null; // conteúdo da última cópia gravada
    let lastAt = 0;
    let queue = Promise.resolve(); // grava/apaga sempre em ordem
    const run = (fn) => (queue = queue.then(fn).catch(() => {}));
    const dot = () => document.getElementById('dirtyDot');

    function showTime() {
      const el = dot();
      if (!el) return;
      el.title = S.dirty && lastAt
        ? 'Alterações não salvas (cópia de segurança às ' + new Date(lastAt).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }) + ')'
        : 'Alterações não salvas';
    }

    function now(force) {
      if (!S.dirty && !force) return queue;
      const data = JSON.stringify(S.project);
      if (data === last) return queue;
      last = data;
      return run(async () => {
        if (await window.mc.autosaveWrite({ data, path: S.path, name: S.project.name })) { lastAt = Date.now(); showTime(); }
      });
    }

    function reset() {
      last = null;
      lastAt = 0;
      showTime();
      return run(() => window.mc.autosaveClear());
    }

    setInterval(() => now(false), INTERVAL);
    MC.on('dirty', showTime);
    return { now, reset, interval: INTERVAL };
  })();

  async function offerRecovery() {
    const rec = await window.mc.autosavePending();
    if (!rec) return false;
    const when = rec.savedAt ? new Date(rec.savedAt).toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' }) : '';
    const where = rec.path ? rec.path : 'projeto ainda não salvo';
    const r = await window.mc.confirm({
      message: 'O maincut foi fechado de forma inesperada. Recuperar o trabalho que não foi salvo?',
      detail: `"${rec.name || 'Projeto sem título'}" (${where})` + (when ? `\nCópia de segurança de ${when}.` : '')
        + '\n\nSe descartar, a cópia fica guardada na pasta de salvamento automático do maincut.',
      buttons: ['Recuperar', 'Descartar'],
    });
    if (r !== 0) { await window.mc.autosaveDiscard(); return false; }
    try {
      const data = JSON.parse(rec.data);
      loadProject(data, rec.path);
      MC.setDirty(true); // o usuário ainda precisa salvar
      await MC.autosave.now(true); // mantém a cópia até ele salvar
      MC.toast('Projeto recuperado. Salve (Ctrl+S) para manter as alterações.', 6000);
      return true;
    } catch (_) {
      MC.toast('Não foi possível recuperar o projeto.');
      return false;
    }
  }

  // ---------- nome do projeto ----------
  const nameInput = document.getElementById('projectName');
  function showName() { nameInput.value = S.project.name || ''; }
  nameInput.addEventListener('change', () => renameProject(nameInput.value));
  nameInput.addEventListener('keydown', (e) => { e.stopPropagation(); if (e.key === 'Enter') nameInput.blur(); });
  MC.on('project', showName);
  MC.on('dirty', () => {
    document.getElementById('dirtyDot').classList.toggle('on', S.dirty);
    document.title = (S.dirty ? '● ' : '') + (S.project.name || 'maincut') + ' — maincut';
  });

  // ---------- botões ----------
  const ACTIONS = {
    new: newProject,
    open: () => openProject(),
    save: () => save(false),
    saveAs: () => save(true),
    undo: MC.undo,
    redo: MC.redo,
    export: () => MC.openExport(),
    play: MC.togglePlay,
    pause: () => MC.pause(),
    shuttleBack: () => MC.shuttle(-1),
    shuttleFwd: () => MC.shuttle(1),
    toStart: () => { MC.pause(); MC.seek(0); },
    toEnd: () => { MC.pause(); MC.seek(MC.duration()); },
    frameBack: () => { MC.pause(); MC.seek(S.time - 1 / (S.project.canvas.fps || 30)); },
    frameFwd: () => { MC.pause(); MC.seek(S.time + 1 / (S.project.canvas.fps || 30)); },
    split: MC.split,
    markIn: MC.markIn,
    markOut: MC.markOut,
    clearMarks: MC.clearMarks,
    pointer: () => MC.setMoveAll(false),
    moveAll: MC.toggleMoveAll,
    duplicate: MC.duplicateSelected,
    repeat: MC.repeatSelected,
    delete: MC.deleteSelected,
    rippleDelete: MC.rippleDeleteSelected,
    detachAudio: MC.detachAudio,
    group: MC.groupSelected,
    ungroup: MC.ungroupSelected,
    zoomIn: MC.zoomIn,
    zoomOut: MC.zoomOut,
    zoomFit: MC.zoomFit,
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-action]');
    if (!b || b.disabled) return;
    b.blur(); // Espaço não deve "clicar" de novo no botão
    const a = b.dataset.action;
    if (a.startsWith('addTrack:')) return MC.addTrackOfKind(a.split(':')[1]);
    if (ACTIONS[a]) ACTIONS[a]();
  });

  // ---------- atalhos (configuráveis no menu Atalhos) ----------
  const step = (sec) => { MC.pause(); MC.seek(S.time + sec); };
  const fps = () => S.project.canvas.fps || 30;
  Object.assign(ACTIONS, {
    copy: MC.copySelected,
    paste: MC.pasteClips,
    selectAll: () => { S.selection = new Set(S.project.clips.filter((c) => !MC.clipLocked(c)).map((c) => c.id)); MC.emit('selection'); },
    deselect: () => { MC.setMoveAll(false); S.selection.clear(); MC.emit('selection'); },
    back1s: () => step(-1),
    fwd1s: () => step(1),
    frameBack: () => step(-1 / fps()),
    frameFwd: () => step(1 / fps()),
    snap: () => document.getElementById('snapToggle').click(),
    shortcuts: MC.openShortcuts,
    automation: () => MC.openAutomation(),
    settings: () => MC.openSettings(),
    about: MC.openAbout,
  });
  document.addEventListener('keydown', (e) => {
    if (document.getElementById('modalRoot').innerHTML) { if (e.key === 'Escape') document.getElementById('modalRoot').innerHTML = ''; return; }
    const tag = (e.target.tagName || '').toLowerCase();
    if (tag === 'input' || tag === 'textarea' || tag === 'select') return;
    const id = MC.actionForEvent(e);
    if (!id || !ACTIONS[id]) return;
    e.preventDefault();
    ACTIONS[id]();
  });
  // títulos dos botões mostram o atalho atual
  function updateTitles() {
    const t = (sel, label, id) => { const b = document.querySelector(sel); if (b) b.title = `${label} (${MC.keyLabel(MC.keyFor(id))})`; };
    t('[data-action="split"]', 'Dividir no cursor', 'split');
    t('[data-action="markIn"]', 'Marcar início do trecho a exportar', 'markIn');
    t('[data-action="markOut"]', 'Marcar fim do trecho a exportar', 'markOut');
    t('[data-action="clearMarks"]', 'Limpar marcação do trecho', 'clearMarks');
    t('[data-action="pointer"]', 'Setinha: selecionar e mover clipes', 'pointer');
    t('[data-action="moveAll"]', 'Mover do clipe em diante: arraste um clipe e tudo o que vem depois dele vai junto, em todas as trilhas', 'moveAll');
    t('[data-action="duplicate"]', 'Duplicar', 'duplicate');
    t('[data-action="delete"]', 'Excluir', 'delete');
    t('[data-action="play"]', 'Reproduzir / pausar', 'play');
    t('[data-action="shuttleBack"]', 'Retroceder / mais devagar', 'shuttleBack');
    t('[data-action="shuttleFwd"]', 'Acelerar', 'shuttleFwd');
    t('[data-action="zoomIn"]', 'Aumentar zoom', 'zoomIn');
    t('[data-action="zoomOut"]', 'Diminuir zoom', 'zoomOut');
    t('[data-action="undo"]', 'Desfazer', 'undo');
    t('[data-action="redo"]', 'Refazer', 'redo');
    t('[data-action="export"]', 'Exportar', 'export');
    t('[data-action="group"]', 'Agrupar textos, formas e imagens', 'group');
  }
  MC.on('keys', updateTitles);
  updateTitles();

  // ---------- tempo e estado dos botões ----------
  const playBtn = document.querySelector('[data-action="play"]');
  function updatePlayBtn() {
    playBtn.innerHTML = MC_icon(S.playing ? 'pause' : 'play', 18);
    // velocidade atual, só quando não é a normal
    const badge = document.getElementById('rateBadge');
    const r = S.rate || 1;
    const show = S.playing && r !== 1;
    badge.textContent = show ? `${r < 0 ? '◀ ' : ''}${String(Math.abs(r)).replace('.', ',')}x` : '';
    badge.classList.toggle('on', show);
    badge.classList.toggle('rev', show && r < 0);
  }
  function updateTimes() {
    const fps = S.project.canvas.fps || 30;
    document.getElementById('timeNow').textContent = MC.timecode(S.time, fps);
    document.getElementById('timeTotal').textContent = MC.timecode(MC.duration(), fps);
  }
  function updateButtons() {
    document.querySelector('[data-action="undo"]').disabled = !MC.canUndo();
    document.querySelector('[data-action="redo"]').disabled = !MC.canRedo();
    const sel = MC.selectedClips();
    document.querySelector('[data-action="duplicate"]').disabled = !sel.length;
    document.querySelector('[data-action="repeat"]').disabled = sel.length !== 1;
    document.querySelector('[data-action="delete"]').disabled = !sel.length;
    document.querySelector('[data-action="detachAudio"]').disabled = !sel.some((c) => c.type === 'video' && MC.mediaById(c.mediaId)?.hasAudio && !c.audio.muted);
  }
  MC.on('playstate', updatePlayBtn);
  MC.on('time', updateTimes);
  MC.on('change', () => { updateTimes(); updateButtons(); });
  MC.on('selection', updateButtons);

  // ---------- arrastar arquivos do Explorer ----------
  const overlay = document.getElementById('dropOverlay');
  let dragDepth = 0;
  const isFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
  window.addEventListener('dragenter', (e) => { if (isFiles(e)) { dragDepth++; overlay.classList.add('show'); } });
  window.addEventListener('dragleave', (e) => { if (isFiles(e) && --dragDepth <= 0) { dragDepth = 0; overlay.classList.remove('show'); } });
  window.addEventListener('dragover', (e) => { if (isFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', (e) => {
    if (!isFiles(e)) return;
    e.preventDefault();
    dragDepth = 0;
    overlay.classList.remove('show');
    const paths = [...e.dataTransfer.files].map((f) => window.mc.pathForFile(f)).filter(Boolean);
    const project = paths.find((p) => p.toLowerCase().endsWith('.maincut'));
    if (project) { openProject(project); return; }
    // soltar na timeline já adiciona; em outros lugares só importa
    const onTimeline = !!e.target.closest('#timelineArea, #previewWrap');
    MC.importFiles(paths, onTimeline || !S.project.clips.length);
  });

  // ---------- fechar a janela ----------
  window.mc.on('app:before-close', async () => {
    if (!(await confirmDiscard())) return;
    await MC.autosave.reset(); // fechou normalmente: não há o que recuperar
    window.mc.closeNow();
  });
  window.mc.on('project:open-path', (p) => openProject(p));

  // ---------- qualidade da prévia ----------
  const qSel = document.getElementById('previewQuality');
  qSel.value = String(S.previewQuality);
  qSel.addEventListener('change', () => { MC.setPreviewQuality(Number(qSel.value)); qSel.blur(); });
  const pxBox = document.getElementById('useProxies');
  pxBox.checked = S.useProxies;
  pxBox.addEventListener('change', () => {
    S.useProxies = pxBox.checked;
    try { localStorage.setItem('mc.useProxies', S.useProxies ? '1' : '0'); } catch (_) {}
    pxBox.blur();
    MC.emit('proxy');
    MC.emit('project');
  });
  const pxMode = document.getElementById('proxyMode');
  pxMode.value = S.proxyMode;
  pxMode.addEventListener('change', () => { MC.setProxyMode(pxMode.value); pxMode.blur(); });

  // ---------- início ----------
  showName();
  updatePlayBtn();
  updateTimes();
  updateButtons();
  MC.emit('dirty');
  offerRecovery().then(async () => {
    const f = await window.mc.pendingFile();
    if (f) openProject(f); // se recuperou, confirmDiscard pergunta antes de trocar
  });
})();
