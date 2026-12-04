'use strict';
/* maincut — biblioteca de modelos de GC.
   Um modelo é um grupo salvo (camadas, animações e campos editáveis). As imagens vão embutidas
   no próprio modelo, então um arquivo .gcpack funciona em qualquer computador com o maincut. */
(function () {
  const S = MC.state;
  MC.GC_CATEGORIES = ['Nome e cargo', 'Chamada', 'Local', 'Ao vivo', 'Créditos', 'Redes sociais', 'Outros'];

  // ---------- pacote inicial ----------
  const A = (inT, inD, outT, outD) => ({ in: { type: inT, dur: inD }, out: { type: outT || 'none', dur: outD || 0.4 } });
  const T = (content, o) => ({
    type: 'text', start: 0, transform: { x: o.x, y: o.y, scale: 1, rotation: 0 }, opacity: 1, anim: o.anim || A('none', 0.5),
    text: Object.assign(MC.defaultText(), { content, shadow: false }, o.text || {}), field: o.field ? { name: o.field } : null, ...(o.at || {}),
  });
  const R = (o) => ({
    type: 'shape', start: 0, transform: { x: o.x, y: o.y, scale: 1, rotation: 0 }, opacity: o.opacity == null ? 1 : o.opacity, anim: o.anim || A('none', 0.5),
    shape: Object.assign(MC.defaultShape(), o.shape), ...(o.at || {}),
  });
  const BUILTIN = [
    {
      id: 'mc-nome-cargo', name: 'Tarja nome e cargo', category: 'Nome e cargo', length: 5,
      layers: [
        R({ x: 0.258, y: 0.8, shape: { w: 760, h: 120, color: '#004aad' }, anim: A('slideLeft', 0.5, 'slideLeft', 0.4) }),
        R({ x: 0.258, y: 0.861, shape: { w: 760, h: 10, color: '#ffd400' }, anim: A('wipe', 0.5, 'fade', 0.3), at: { start: 0.25 } }),
        T('Nome da pessoa', { x: 0.08, y: 0.778, text: { size: 54, bold: true, anchor: 'left', align: 'left' }, field: 'Nome', anim: A('fade', 0.4, 'fade', 0.3), at: { start: 0.3 } }),
        T('Cargo ou função', { x: 0.08, y: 0.83, text: { size: 34, bold: false, color: '#d8e6ff', anchor: 'left', align: 'left' }, field: 'Cargo', anim: A('fade', 0.4, 'fade', 0.3), at: { start: 0.45 } }),
      ],
    },
    {
      id: 'mc-chamada', name: 'Chamada urgente', category: 'Chamada', length: 6,
      layers: [
        R({ x: 0.5, y: 0.82, shape: { w: 1720, h: 124, color: '#ffffff' }, anim: A('wipe', 0.6, 'fade', 0.4) }),
        T('URGENTE', { x: 0.052, y: 0.735, text: { size: 44, font: 'Arial Black', color: '#111111', bg: true, bgColor: '#ffd400', anchor: 'left' }, field: 'Etiqueta', anim: A('pop', 0.45, 'fade', 0.3) }),
        T('Manchete da notícia em uma linha', { x: 0.065, y: 0.82, text: { size: 50, bold: true, color: '#111111', anchor: 'left', align: 'left' }, field: 'Manchete', anim: A('typewriter', 1.2, 'fade', 0.3), at: { start: 0.4 } }),
      ],
    },
    {
      id: 'mc-local', name: 'Local e data', category: 'Local', length: 5,
      layers: [
        R({ x: 0.072, y: 0.1, shape: { kind: 'circle', w: 26, h: 26, color: '#e5484d' }, anim: A('pop', 0.4, 'fade', 0.3) }),
        T('Manhuaçu · MG', { x: 0.09, y: 0.1, text: { size: 44, bold: true, anchor: 'left', align: 'left', shadow: true }, field: 'Local', anim: A('slideDown', 0.5, 'fade', 0.3) }),
        T('3 de dezembro de 2026', { x: 0.09, y: 0.148, text: { size: 30, bold: false, color: '#dfe5ee', anchor: 'left', align: 'left', shadow: true }, field: 'Data', anim: A('fade', 0.5, 'fade', 0.3), at: { start: 0.2 } }),
      ],
    },
    {
      id: 'mc-ao-vivo', name: 'Ao vivo', category: 'Ao vivo', length: 10,
      layers: [
        R({ x: 0.9, y: 0.08, shape: { w: 230, h: 66, color: '#e5484d', radius: 33 }, anim: A('pop', 0.45, 'zoom', 0.3) }),
        R({ x: 0.857, y: 0.08, shape: { kind: 'circle', w: 18, h: 18, color: '#ffffff' }, anim: A('fade', 0.6, 'fade', 0.3) }),
        T('AO VIVO', { x: 0.913, y: 0.08, text: { size: 34, bold: true }, field: 'Texto', anim: A('fade', 0.5, 'fade', 0.3) }),
      ],
    },
    {
      id: 'mc-creditos', name: 'Créditos', category: 'Créditos', length: 5,
      layers: [
        T('Reportagem', { x: 0.5, y: 0.45, text: { size: 34, bold: false, color: '#bcd0ee', shadow: true }, field: 'Função', anim: A('fade', 0.6, 'fade', 0.5) }),
        R({ x: 0.5, y: 0.49, shape: { kind: 'line', w: 300, h: 4, color: '#ffd400' }, anim: A('wipe', 0.6, 'fade', 0.5), at: { start: 0.2 } }),
        T('Nome do repórter', { x: 0.5, y: 0.545, text: { size: 64, bold: true, shadow: true }, field: 'Nome', anim: A('slideUp', 0.6, 'fade', 0.5), at: { start: 0.3 } }),
      ],
    },
    {
      id: 'mc-redes', name: 'Redes sociais', category: 'Redes sociais', length: 5,
      layers: [
        R({ x: 0.5, y: 0.88, shape: { w: 560, h: 86, color: '#000000', radius: 43 }, opacity: 0.65, anim: A('slideUp', 0.5, 'slideUp', 0.4) }),
        T('@seuperfil', { x: 0.5, y: 0.88, text: { size: 46, bold: true }, field: 'Perfil', anim: A('slideUp', 0.5, 'slideUp', 0.4), at: { start: 0.1 } }),
      ],
    },
  ].map((t) => ({ ...t, builtin: true, group: { length: t.length, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0 }, opacity: 1, anim: A('none', 0.5), layers: t.layers.map((l) => ({ id: MC.uid(), length: t.length - (l.start || 0), ...l })) } }));

  // ---------- lista ----------
  let userTemplates = [];
  MC.loadTemplates = async () => {
    try { userTemplates = await window.mc.templatesList(); } catch (_) { userTemplates = []; }
    MC.emit('templates');
    return userTemplates;
  };
  MC.allTemplates = () => [...BUILTIN, ...userTemplates];

  /** Miniatura de um modelo (os do pacote inicial são desenhados na hora). */
  const thumbCache = new Map();
  MC.templateThumb = (tpl) => {
    if (tpl.thumb) return tpl.thumb;
    if (thumbCache.has(tpl.id)) return thumbCache.get(tpl.id);
    const c = document.createElement('canvas');
    c.width = 320; c.height = 180;
    const x = c.getContext('2d');
    const grd = x.createLinearGradient(0, 0, 320, 180);
    grd.addColorStop(0, '#3a4a5e'); grd.addColorStop(1, '#1d2430');
    x.fillStyle = grd; x.fillRect(0, 0, 320, 180);
    const g = { ...tpl.group, type: 'group', layers: tpl.group.layers };
    MC.drawGraphic(x, g, 320, 180, Math.min(2, g.length * 0.6));
    const url = c.toDataURL('image/jpeg', 0.85);
    thumbCache.set(tpl.id, url);
    return url;
  };

  // ---------- inserir ----------
  async function materialize(tpl) {
    const g = MC.clone(tpl.group);
    for (const l of g.layers) {
      l.id = MC.uid();
      if (l.type === 'image') {
        if (l.embed) {
          const file = await window.mc.templateAsset(l.embed, l.embedName || 'imagem.png');
          const [m] = await MC.importFiles([file], false);
          l.mediaId = m ? m.id : null;
          delete l.embed; delete l.embedName;
        }
      }
    }
    g.layers = g.layers.filter((l) => l.type !== 'image' || l.mediaId);
    return g;
  }

  /** opts (Automação): { fields: { 'Nome': 'Maria' }, start } preenche sem abrir o formulário. */
  MC.insertTemplate = async (tpl, opts) => {
    const g = await materialize(tpl);
    const fields = g.layers.filter((l) => l.field);
    if (opts && opts.fields) {
      for (const l of fields) {
        const v = opts.fields[l.field.name];
        if (v != null && l.type === 'text') l.text.content = String(v);
      }
    } else if (fields.length) {
      const ok = await fieldsForm(tpl.name, fields);
      if (!ok) return;
    }
    let id = null;
    MC.edit((p) => {
      const start = opts && opts.start != null ? Math.max(0, opts.start) : S.time;
      const track = MC.trackWithRoom(p, 'text', start, g.length);
      const clip = MC.makeClip('group', null, track.id, MC.overlaps(track.id, start, start + g.length) ? MC.freeSpot(track.id, start, g.length) : start, {
        length: g.length, layers: g.layers, name: tpl.name, transform: g.transform, opacity: g.opacity, anim: g.anim,
        // formato para o qual o modelo foi desenhado: em outro formato ele se encaixa sozinho
        design: MC.clone((tpl.group && tpl.group.design) || tpl.canvas || { w: 1920, h: 1080 }),
      });
      p.clips.push(clip);
      id = clip.id;
      S.selection = new Set([id]);
    });
    MC.emit('selection');
    if (!opts) MC.toast(`"${tpl.name}" inserido. Clique duas vezes nele para mexer nas camadas.`);
    return id;
  };

  /** Formulário com os campos do modelo antes de inserir. Resolve true ao confirmar. */
  function fieldsForm(title, fields) {
    const root = document.getElementById('modalRoot');
    return new Promise((resolve) => {
      root.innerHTML = `<div class="modal" data-tform><header>${MC.escape(title)}<button class="icon" data-t="cancel">${MC_icon('x', 16)}</button></header>
        <div class="body">${fields.map((l, i) => l.type === 'text'
          ? `<div class="field-row"><label>${MC.escape(l.field.name || 'Texto')}</label><textarea class="text-input small" rows="1" data-fi="${i}">${MC.escape(l.text.content)}</textarea></div>`
          : `<div class="field-row"><label>${MC.escape(l.field.name || 'Imagem')}</label><button class="action-btn" data-t="img:${i}">${MC_icon('image', 14)} Escolher imagem…</button></div>`).join('')}
          <p class="hint">Dá para mudar depois na aba Campos do grupo.</p></div>
        <footer><button class="secondary" data-t="cancel">Cancelar</button><button class="primary" data-t="ok">Inserir</button></footer></div>`;
      const first = root.querySelector('textarea');
      if (first) { first.focus(); first.select(); }
      const done = (v) => { root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); root.innerHTML = ''; resolve(v); };
      const onKey = (e) => { e.stopPropagation(); if (e.key === 'Enter' && !e.shiftKey && e.target.tagName === 'TEXTAREA') { e.preventDefault(); onClick({ target: root.querySelector('[data-t="ok"]') }); } };
      const onClick = async (e) => {
        const b = e.target.closest && e.target.closest('[data-t]');
        if (!b) return;
        const a = b.dataset.t;
        if (a === 'cancel') return done(false);
        if (a.startsWith('img:')) {
          const l = fields[Number(a.split(':')[1])];
          const files = await window.mc.openMediaDialog();
          if (!files.length) return;
          const [m] = await MC.importFiles([files[0]], false);
          if (m && m.type === 'image') { l.mediaId = m.id; b.innerHTML = `${MC_icon('image', 14)} ${MC.escape(m.name)}`; }
          return;
        }
        if (a === 'ok') {
          root.querySelectorAll('[data-fi]').forEach((ta) => { fields[Number(ta.dataset.fi)].text.content = ta.value; });
          done(true);
        }
      };
      root.addEventListener('click', onClick);
      root.addEventListener('keydown', onKey);
    });
  }

  // ---------- salvar ----------
  MC.saveGroupAsTemplate = (g) => {
    const root = document.getElementById('modalRoot');
    root.innerHTML = `<div class="modal"><header>Salvar como modelo de GC<button class="icon" data-s="cancel">${MC_icon('x', 16)}</button></header>
      <div class="body">
        <div class="row"><label>Nome</label><input class="look-name" data-s-name value="${MC.escape(g.name || 'Meu GC')}" maxlength="50"></div>
        <div class="row"><label>Categoria</label><select data-s-cat>${MC.GC_CATEGORIES.map((c) => `<option>${c}</option>`).join('')}</select></div>
        ${MC.sharedTemplatesInfo && MC.sharedTemplatesInfo() && MC.sharedTemplatesInfo().available ? `<div class="row"><label>Salvar</label><div class="btn-group" data-s-where>
          <button data-s="where:me" class="active">Só para mim</button><button data-s="where:team">Para a equipe</button></div></div>` : ''}
        <p class="hint">${(g.layers || []).filter((l) => l.field).length
          ? `Campos editáveis: ${(g.layers || []).filter((l) => l.field).map((l) => MC.escape(l.field.name)).join(', ')}.`
          : 'Dica: marque "Campo editável" nas camadas que mudam a cada uso (aba Camadas), para o modelo abrir um formulário ao ser inserido.'}</p>
      </div>
      <footer><button class="secondary" data-s="cancel">Cancelar</button><button class="primary" data-s="ok">Salvar modelo</button></footer></div>`;
    const input = root.querySelector('[data-s-name]');
    input.focus(); input.select();
    const finish = () => { root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); root.innerHTML = ''; };
    const onKey = (e) => { e.stopPropagation(); if (e.key === 'Enter') onClick({ target: root.querySelector('[data-s="ok"]') }); if (e.key === 'Escape') finish(); };
    const onClick = async (e) => {
      const b = e.target.closest && e.target.closest('[data-s]');
      if (!b) return;
      if (b.dataset.s === 'cancel') return finish();
      if (b.dataset.s.startsWith('where:')) { root.querySelectorAll('[data-s-where] button').forEach((x) => x.classList.toggle('active', x === b)); return; }
      const toTeam = !!root.querySelector('[data-s="where:team"].active');
      const name = root.querySelector('[data-s-name]').value.trim() || 'Meu GC';
      const category = root.querySelector('[data-s-cat]').value;
      finish();
      try {
        const cv0 = S.project.canvas;
        const design = g.design && g.design.w ? { w: g.design.w, h: g.design.h } : { w: cv0.w, h: cv0.h };
        const group = MC.clone({ length: g.length, transform: g.transform, opacity: g.opacity, anim: g.anim, layers: g.layers, design });
        await MC.preloadGraphicImages([g]);
        // miniatura no formato do modelo
        const cv = design;
        const c = document.createElement('canvas');
        c.width = 320; c.height = Math.round((320 * cv.h) / cv.w);
        const x = c.getContext('2d');
        x.fillStyle = '#2a3442'; x.fillRect(0, 0, c.width, c.height);
        MC.drawGraphic(x, { ...g, design }, c.width, c.height, Math.min(2, g.length * 0.6));
        for (const l of group.layers) {
          if (l.type === 'image' && l.mediaId) {
            const m = MC.mediaById(l.mediaId);
            if (m) { l.embed = await window.mc.fileDataUrl(m.path); l.embedName = m.name; }
            delete l.mediaId;
          }
        }
        await window.mc.templatesSave({ id: 'u-' + MC.uid(), name, category, created: Date.now(), canvas: { w: cv.w, h: cv.h }, thumb: c.toDataURL('image/jpeg', 0.85), group }, toTeam);
        await MC.loadTemplates();
        MC.toast(toTeam ? `Modelo "${name}" salvo na pasta da equipe: os colegas já podem usar.` : `Modelo "${name}" salvo na biblioteca (painel Modelos).`, 3500);
      } catch (err) {
        MC.toast('Não foi possível salvar o modelo.');
      }
    };
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
  };

  MC.loadTemplates();
})();
