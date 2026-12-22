'use strict';
/* maincut — várias timelines no mesmo projeto (abas acima da timeline).
   A timeline ativa fica em project.tracks / project.clips / project.canvas, como antes;
   as outras ficam guardadas em project.timelines. A mídia é compartilhada por todas. */
(function () {
  const S = MC.state;
  const bar = document.getElementById('tlTabs');

  /** Projetos antigos (uma timeline só) ganham a lista de timelines. */
  MC.ensureTimelines = (p) => {
    if (!Array.isArray(p.timelines) || !p.timelines.length) {
      p.timelines = [{ id: MC.uid(), name: 'Timeline 1' }];
      p.activeTimeline = p.timelines[0].id;
    }
    if (!p.timelines.some((t) => t.id === p.activeTimeline)) p.activeTimeline = p.timelines[0].id;
    return p;
  };

  const active = () => S.project.timelines.find((t) => t.id === S.project.activeTimeline);
  MC.activeTimelineName = () => (active() || {}).name || 'Timeline 1';

  /** Todos os clipes de todas as timelines (para saber se uma mídia está em uso). */
  MC.allClips = (p) => {
    const list = p.clips.slice();
    for (const t of p.timelines || []) if (t.id !== p.activeTimeline && t.clips) list.push(...t.clips);
    return list;
  };
  /** Ids das mídias em uso em qualquer timeline (inclui imagens dentro de grupos e o original de clipes estabilizados). */
  MC.usedMediaIds = (p) => {
    const used = new Set();
    for (const c of MC.allClips(p)) {
      for (const x of [c, c.stabilized, ...(c.layers || [])]) if (x && x.mediaId) used.add(x.mediaId);
    }
    return used;
  };
  /** Remove clipes de uma mídia em todas as timelines. */
  MC.removeMediaEverywhere = (p, mediaId) => {
    const clean = (clips) => clips.filter((c) => {
      if (c.mediaId === mediaId) return false;
      if (c.stabilized && c.stabilized.mediaId === mediaId) delete c.stabilized; // sem o original, não há para onde voltar
      if (!c.layers || !c.layers.some((l) => l.mediaId === mediaId)) return true;
      c.layers = c.layers.filter((l) => l.mediaId !== mediaId);
      return c.layers.length > 0;
    });
    p.clips = clean(p.clips);
    for (const t of p.timelines || []) if (t.clips) t.clips = clean(t.clips);
  };

  function stash(p) {
    const cur = p.timelines.find((t) => t.id === p.activeTimeline);
    if (cur) { cur.tracks = p.tracks; cur.clips = p.clips; cur.canvas = p.canvas; cur.range = p.range; }
  }
  function load(p, id) {
    const t = p.timelines.find((x) => x.id === id);
    p.tracks = t.tracks || MC.newProject().tracks;
    p.clips = t.clips || [];
    p.canvas = t.canvas || MC.clone(p.canvas);
    p.range = t.range;
    delete t.tracks; delete t.clips; delete t.canvas; delete t.range;
    p.activeTimeline = id;
  }
  function afterSwitch() {
    MC.pause();
    S.selection.clear();
    S.time = Math.min(S.time, MC.duration());
    MC.emit('project');
    MC.emit('time');
    setTimeout(() => MC.zoomFit(), 30);
  }

  MC.switchTimeline = (id) => {
    if (id === S.project.activeTimeline) return;
    MC.edit((p) => { stash(p); load(p, id); });
    afterSwitch();
  };

  function nextName(base) {
    const names = new Set(S.project.timelines.map((t) => t.name));
    if (!names.has(base)) return base;
    let n = 2;
    while (names.has(`${base} ${n}`)) n++;
    return `${base} ${n}`;
  }

  MC.newTimeline = () => {
    MC.edit((p) => {
      stash(p);
      const n = p.timelines.length + 1;
      const t = { id: MC.uid(), name: nextName(`Timeline ${n}`), tracks: MC.newProject().tracks, clips: [], canvas: MC.clone(p.canvas) };
      p.timelines.push(t);
      load(p, t.id);
    });
    afterSwitch();
  };

  /** Cria uma cópia (nova versão) de uma timeline, com clipes e trilhas independentes. */
  MC.duplicateTimeline = (id) => {
    MC.edit((p) => {
      stash(p);
      const src = p.timelines.find((t) => t.id === id);
      const trackMap = {};
      const tracks = src.tracks.map((tr) => { const c = MC.clone(tr); c.id = MC.uid(); trackMap[tr.id] = c.id; return c; });
      const clips = src.clips.map((cl) => { const c = MC.clone(cl); c.id = MC.uid(); c.trackId = trackMap[cl.trackId]; return c; });
      const copy = { id: MC.uid(), name: nextName(`${src.name} (cópia)`), tracks, clips, canvas: MC.clone(src.canvas), range: src.range && MC.clone(src.range) };
      p.timelines.splice(p.timelines.indexOf(src) + 1, 0, copy);
      load(p, copy.id);
    });
    afterSwitch();
    MC.toast('Cópia criada. Edite à vontade: a original não muda.');
  };

  MC.renameTimeline = (id, name) => {
    name = String(name || '').trim();
    if (!name) return;
    MC.edit((p) => { const t = p.timelines.find((x) => x.id === id); if (t) t.name = name; });
  };

  MC.deleteTimeline = async (id) => {
    const p = S.project;
    if (p.timelines.length < 2) { MC.toast('O projeto precisa ter pelo menos uma timeline.'); return; }
    const t = p.timelines.find((x) => x.id === id);
    const clips = id === p.activeTimeline ? p.clips.length : (t.clips || []).length;
    if (clips) {
      const r = await window.mc.confirm({ message: `Excluir "${t.name}"?`, detail: `Os ${clips} clipe(s) dessa timeline serão apagados. Os arquivos de mídia continuam no projeto.`, buttons: ['Excluir', 'Cancelar'] });
      if (r !== 0) return;
    }
    MC.edit((pr) => {
      const idx = pr.timelines.findIndex((x) => x.id === id);
      if (id === pr.activeTimeline) {
        const other = pr.timelines[idx + 1] || pr.timelines[idx - 1];
        load(pr, other.id); // a timeline excluída não é guardada
      }
      pr.timelines.splice(idx, 1);
    });
    afterSwitch();
  };

  // ---------- menu de contexto simples ----------
  let menuEl = null;
  function closeMenu() { if (menuEl) { menuEl.remove(); menuEl = null; } }
  MC.menu = (x, y, items) => {
    closeMenu();
    menuEl = document.createElement('div');
    menuEl.className = 'ctx-menu';
    menuEl.innerHTML = items.map((it, i) => (it === '-' ? '<div class="sep"></div>' : `<button data-i="${i}" ${it.disabled ? 'disabled' : ''} class="${it.danger ? 'danger' : ''}">${MC.escape(it.label)}</button>`)).join('');
    document.body.appendChild(menuEl);
    const r = menuEl.getBoundingClientRect();
    menuEl.style.left = Math.min(x, window.innerWidth - r.width - 8) + 'px';
    menuEl.style.top = (y + r.height > window.innerHeight - 8 ? y - r.height : y) + 'px';
    menuEl.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (!b) return;
      const it = items[Number(b.dataset.i)];
      closeMenu();
      it.action();
    });
  };
  window.addEventListener('pointerdown', (e) => { if (menuEl && !menuEl.contains(e.target)) closeMenu(); }, true);
  window.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  window.addEventListener('blur', closeMenu);

  // ---------- abas ----------
  function render() {
    const p = S.project;
    if (!p.timelines) return;
    bar.innerHTML = p.timelines.map((t) => `<div class="tl-tab${t.id === p.activeTimeline ? ' active' : ''}" data-tl="${t.id}" title="Clique duas vezes para renomear; botão direito para mais opções">
        <span class="nm">${MC.escape(t.name)}</span>
        ${p.timelines.length > 1 ? `<button class="x" data-tlx="${t.id}" title="Excluir timeline">${MC_icon('x', 12)}</button>` : ''}
      </div>`).join('') + `<button class="tl-add" title="Nova timeline">${MC_icon('plus', 16)}</button>`;
  }

  function startRename(tab) {
    const id = tab.dataset.tl;
    const t = S.project.timelines.find((x) => x.id === id);
    const nm = tab.querySelector('.nm');
    const input = document.createElement('input');
    input.className = 'tl-rename';
    input.value = t.name;
    nm.replaceWith(input);
    input.focus();
    input.select();
    let done = false;
    const finish = (ok) => {
      if (done) return;
      done = true;
      if (ok && input.value.trim() && input.value.trim() !== t.name) MC.renameTimeline(id, input.value);
      else render();
    };
    input.addEventListener('keydown', (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') finish(true);
      if (e.key === 'Escape') finish(false);
    });
    input.addEventListener('blur', () => finish(true));
  }

  bar.addEventListener('click', (e) => {
    const x = e.target.closest('[data-tlx]');
    if (x) { e.stopPropagation(); MC.deleteTimeline(x.dataset.tlx); return; }
    if (e.target.closest('.tl-add')) {
      const r = e.target.closest('.tl-add').getBoundingClientRect();
      MC.menu(r.left, r.bottom + 4, [
        { label: 'Nova timeline vazia', action: MC.newTimeline },
        { label: `Duplicar "${MC.activeTimelineName()}" (nova versão)`, action: () => MC.duplicateTimeline(S.project.activeTimeline) },
      ]);
      return;
    }
    const tab = e.target.closest('.tl-tab');
    if (tab && !e.target.closest('input')) MC.switchTimeline(tab.dataset.tl);
  });
  bar.addEventListener('dblclick', (e) => {
    const tab = e.target.closest('.tl-tab');
    if (tab && tab.dataset.tl === S.project.activeTimeline) startRename(tab);
  });
  bar.addEventListener('contextmenu', (e) => {
    const tab = e.target.closest('.tl-tab');
    if (!tab) return;
    e.preventDefault();
    const id = tab.dataset.tl;
    MC.menu(e.clientX, e.clientY, [
      { label: 'Abrir', action: () => MC.switchTimeline(id), disabled: id === S.project.activeTimeline },
      { label: 'Renomear', action: () => { if (id !== S.project.activeTimeline) MC.switchTimeline(id); setTimeout(() => { const t = bar.querySelector(`[data-tl="${id}"]`); if (t) startRename(t); }, 0); } },
      { label: 'Duplicar (nova versão)', action: () => MC.duplicateTimeline(id) },
      '-',
      { label: 'Excluir', danger: true, action: () => MC.deleteTimeline(id), disabled: S.project.timelines.length < 2 },
    ]);
  });

  MC.ensureTimelines(S.project);
  MC.on('project', render);
  MC.on('change', (d) => { if (!(d && d.live)) render(); });
  render();
})();
