'use strict';
/* maincut — legendas automáticas: painel da esquerda "Legendas".
   A fala é transcrita por IA no próprio computador (engine/transcribe-worker.js). Cada legenda
   vira um texto na trilha "Legendas"; o estilo (fonte, cor, tamanho, posição) fica na trilha e
   vale para todas de uma vez. */
(function () {
  const S = MC.state;
  const panel = document.getElementById('leftPanel');
  const SUB = window.MCSubs;

  let status = { ready: false, downloading: false, checked: false };
  let dl = null; // { stage, p, error }
  let job = null; // { p }
  const prefs = (() => { try { return JSON.parse(localStorage.getItem('mc.subs') || '{}'); } catch (_) { return {}; } })();
  const savePrefs = () => { try { localStorage.setItem('mc.subs', JSON.stringify(prefs)); } catch (_) {} };

  const vertical = () => S.project.canvas.h > S.project.canvas.w * 1.05;
  const opt = () => ({
    scope: prefs.scope || 'all',
    lines: prefs.lines || 2,
    maxChars: prefs.maxChars || (vertical() ? 24 : 38),
  });

  MC.subTrack = (p) => (p || S.project).tracks.find((t) => t.subtitles);
  const subClips = (track) => (track ? MC.clipsOn(track.id).filter((c) => c.type === 'text') : []);

  function newStyle() {
    const st = SUB.defaultStyle();
    if (vertical()) { st.size = 40; st.y = 0.78; st.maxChars = 24; }
    return st;
  }
  function ensureTrack(p) {
    let t = MC.subTrack(p);
    if (!t) {
      t = { id: MC.uid(), kind: 'text', name: 'Legendas', subtitles: true, subStyle: newStyle() };
      p.tracks.unshift(t);
    }
    if (!t.subStyle) t.subStyle = newStyle();
    return t;
  }
  const STYLE_TEXT_KEYS = ['font', 'size', 'color', 'bold', 'italic', 'stroke', 'strokeWidth', 'shadow', 'bg', 'bgColor', 'bgOpacity', 'case'];
  /** Copia o estilo da trilha para uma legenda. */
  function styleClip(c, st) {
    c.subtitle = true;
    for (const k of STYLE_TEXT_KEYS) c.text[k] = st[k];
    c.text.align = 'center';
    c.text.anchor = '';
    c.transform.x = 0.5;
    c.transform.y = st.y;
    c.transform.scale = 1;
    c.transform.rotation = 0;
    c.anim = { in: { type: 'none', dur: 0.3 }, out: { type: 'none', dur: 0.3 } };
  }
  function applyStyle(p) {
    const t = MC.subTrack(p);
    if (!t) return;
    for (const c of p.clips) if (c.trackId === t.id && c.type === 'text') styleClip(c, t.subStyle);
  }
  function makeCueClip(track, cue) {
    const c = MC.makeClip('text', null, track.id, cue.s);
    c.length = Math.max(0.2, cue.e - cue.s);
    c.text = MC.defaultText();
    c.text.content = cue.text;
    styleClip(c, track.subStyle);
    return c;
  }

  // ---------- o que legendar ----------
  /** Clipes com som que entram na transcrição: [{ clip, seg: { file, from, dur } }] */
  function sources(scope) {
    const p = S.project;
    let clips = p.clips.filter((c) => c.type === 'video' || c.type === 'audio');
    if (scope === 'sel') clips = clips.filter((c) => S.selection.has(c.id));
    const out = [];
    for (const c of clips) {
      const m = MC.mediaById(c.mediaId);
      const tr = MC.trackById(c.trackId) || {};
      const au = c.audio || {};
      if (!m || !m.hasAudio || S.missing.has(m.id) || tr.muted || au.muted || au.volume === 0 || au.voice === 'remove' || au.reverse) continue; // fala ao contrário não dá legenda
      out.push({ clip: c, seg: { file: m.path, from: c.inPoint || 0, dur: c.length * (c.speed || 1) } });
    }
    return out.sort((a, b) => a.clip.start - b.clip.start);
  }

  // ---------- transcrição ----------
  /** ext (Automação): { scope, lines, maxChars, force } — sem perguntas; devolve o resultado. */
  async function generate(ext) {
    const o = Object.assign(opt(), ext || {});
    const src = sources(o.scope);
    if (!src.length) {
      const msg = o.scope === 'sel' ? 'Selecione na timeline os vídeos ou áudios com fala.' : 'A timeline não tem vídeo ou áudio com som para legendar.';
      if (!ext) MC.toast(msg, 4000);
      return { error: msg };
    }
    if (!status.ready) return { error: 'O modelo de legendas ainda não foi baixado (painel Legendas).' };
    const existing = subClips(MC.subTrack());
    const range = [Math.min(...src.map((x) => x.clip.start)), Math.max(...src.map((x) => x.clip.start + x.clip.length))];
    const hit = existing.filter((c) => c.start < range[1] && c.start + c.length > range[0]);
    if (hit.length && !(ext && ext.force)) {
      const r = await window.mc.confirm({ message: 'Fazer as legendas de novo?', detail: `As ${hit.length} legenda(s) já existentes ${o.scope === 'sel' ? 'neste trecho ' : ''}serão trocadas pelas novas, e as correções feitas nelas serão perdidas.`, buttons: ['Fazer de novo', 'Cancelar'] });
      if (r !== 0) return { cancelled: true };
    }
    MC.pause();
    job = { p: 0 };
    render();
    const res = await window.mc.subsTranscribe(src.map((x) => x.seg));
    job = null;
    if (res.cancelled) { render(); MC.toast('Legendas canceladas.'); return { cancelled: true }; }
    if (res.error) { render(); MC.toast(res.error, 6000); return { error: res.error }; }
    // tempo do arquivo -> tempo da timeline (velocidade e posição de cada clipe)
    const words = [];
    res.segments.forEach((seg, i) => {
      const c = src[i].clip, sp = c.speed || 1;
      for (const w of seg.words) {
        const s = c.start + w.s / sp, e = c.start + w.e / sp;
        if (s < c.start - 0.05 || s > c.start + c.length) continue;
        words.push({ w: w.w, s: Math.max(c.start, s), e: Math.min(c.start + c.length, e) });
      }
    });
    words.sort((a, b) => a.s - b.s);
    if (!words.length) { render(); MC.toast('Nenhuma fala encontrada no áudio.', 4000); return { created: 0 }; }
    let n = 0;
    MC.edit((p) => {
      const track = ensureTrack(p);
      track.subStyle.lines = o.lines;
      track.subStyle.maxChars = o.maxChars;
      const inRange = (c) => c.start < range[1] && c.start + c.length > range[0];
      p.clips = p.clips.filter((c) => !(c.trackId === track.id && inRange(c)));
      // as palavras ficam guardadas para poder dividir de novo com outro tamanho
      track.subWords = (track.subWords || []).filter((w) => w.s < range[0] || w.s >= range[1]).concat(words).sort((a, b) => a.s - b.s);
      for (const cue of SUB.buildCues(words, { maxChars: o.maxChars, lines: o.lines })) {
        const s = Math.max(cue.s, range[0]), e = Math.min(cue.e, range[1]);
        if (e - s < 0.1 || MC.overlaps(track.id, s, e)) continue;
        p.clips.push(makeCueClip(track, { ...cue, s, e }));
        n++;
      }
    });
    MC.emit('project');
    MC.toast(`${n} legenda(s) criada(s). Confira o texto na lista do painel.`, 4000);
    return { created: n };
  }

  async function resplit() {
    const track = MC.subTrack();
    if (!track || !(track.subWords || []).length) return;
    const r = await window.mc.confirm({ message: 'Dividir as legendas de novo?', detail: 'As legendas são refeitas com o novo tamanho a partir da fala reconhecida. Correções de texto feitas nelas serão perdidas.', buttons: ['Dividir de novo', 'Cancelar'] });
    if (r !== 0) return;
    const o = opt();
    MC.edit((p) => {
      const t = MC.subTrack(p);
      t.subStyle.lines = o.lines;
      t.subStyle.maxChars = o.maxChars;
      p.clips = p.clips.filter((c) => c.trackId !== t.id);
      for (const cue of SUB.buildCues(t.subWords, { maxChars: o.maxChars, lines: o.lines })) p.clips.push(makeCueClip(t, cue));
    });
    MC.emit('project');
  }

  // ---------- modelo de IA ----------
  async function refreshStatus() {
    try { status = Object.assign(await window.mc.subsStatus(), { checked: true }); } catch (_) { status.checked = true; }
    if (MC.leftPanelCurrent() === 'subtitles') render();
  }
  async function download() {
    dl = { stage: 'download', p: 0 };
    render();
    const r = await window.mc.subsDownload();
    if (r.ok) { dl = null; await refreshStatus(); MC.toast('Modelo de legendas instalado. Já pode gerar as legendas.'); return; }
    dl = r.cancelled ? null : { error: r.message || 'erro desconhecido' };
    render();
  }
  window.mc.on('subs:download', (d) => {
    if (!dl || dl.error) return;
    dl = d;
    const bar = document.getElementById('subDlBar');
    if (bar) { bar.style.width = (d.p * 100).toFixed(1) + '%'; document.getElementById('subDlTxt').textContent = dlLabel(); } else render();
  });
  window.mc.on('subs:progress', (p) => {
    if (!job) return;
    job.p = p;
    const bar = document.getElementById('subJobBar');
    if (bar) { bar.style.width = (p * 100).toFixed(1) + '%'; document.getElementById('subJobTxt').textContent = `Ouvindo e escrevendo… ${Math.floor(p * 100)}%`; }
  });
  const dlLabel = () => (dl.stage === 'extract' ? `Preparando o modelo… ${Math.floor(dl.p * 100)}%` : `Baixando o modelo… ${Math.floor(dl.p * 100)}% de ~490 MB`);

  // ---------- painel ----------
  const fmt = (t) => MC.fmtTime(t);
  function modelBlock() {
    if (!status.checked) return '<p class="hint">Verificando…</p>';
    if (dl && !dl.error) {
      return `<p class="hint" style="margin-top:0" id="subDlTxt">${dlLabel()}</p><div class="progress"><div id="subDlBar" style="width:${(dl.p * 100).toFixed(1)}%"></div></div>
        <button class="action-btn" data-sub="dlCancel">Cancelar</button>`;
    }
    return `<p class="hint" style="margin-top:0">As legendas são feitas por IA no próprio computador, sem mandar o vídeo para a internet. Na primeira vez é preciso baixar o modelo de fala (cerca de <b>490 MB</b>, uma vez só). Depois funciona sem internet.</p>
      ${dl && dl.error ? `<p class="hint warn">Não foi possível baixar: ${MC.escape(dl.error)}. Confira a internet e tente de novo.</p>` : ''}
      <button class="action-btn primary-ish" data-sub="download">${MC_icon('download', 15)} Baixar o modelo de legendas</button>`;
  }
  function genBlock() {
    const o = opt();
    if (job) {
      return `<p class="hint" style="margin-top:0" id="subJobTxt">Ouvindo e escrevendo… ${Math.floor(job.p * 100)}%</p><div class="progress"><div id="subJobBar" style="width:${(job.p * 100).toFixed(1)}%"></div></div>
        <button class="action-btn" data-sub="cancel">Cancelar</button>`;
    }
    const track = MC.subTrack();
    const canResplit = track && (track.subWords || []).length && (track.subStyle.lines !== o.lines || track.subStyle.maxChars !== o.maxChars);
    return `<div class="row"><label>Legendar</label><div class="btn-group">
        <button data-subopt="scope:all" class="${o.scope === 'all' ? 'active' : ''}">Tudo</button>
        <button data-subopt="scope:sel" class="${o.scope === 'sel' ? 'active' : ''}" title="Só os vídeos e áudios selecionados na timeline">Selecionados</button></div></div>
      <div class="row"><label>Linhas</label><div class="btn-group">
        <button data-subopt="lines:1" class="${o.lines === 1 ? 'active' : ''}">1 linha</button>
        <button data-subopt="lines:2" class="${o.lines === 2 ? 'active' : ''}">2 linhas</button></div></div>
      <div class="row"><label title="Quantas letras cabem em cada linha">Letras por linha</label><input type="range" min="16" max="50" step="1" data-subopt-range="maxChars" value="${o.maxChars}"><span class="hint" style="width:26px;text-align:right" id="subMaxChars">${o.maxChars}</span></div>
      <button class="action-btn primary-ish" data-sub="generate" ${status.ready ? '' : 'disabled'}>${MC_icon('captions', 15)} Gerar legendas</button>
      ${canResplit ? `<button class="action-btn" data-sub="resplit">${MC_icon('refresh', 14)} Dividir as legendas com o novo tamanho</button>` : ''}
      <p class="hint">Usa o som dos vídeos e áudios da timeline (trilhas sem som ficam de fora). Se houver música em outra trilha, prefira <b>Selecionados</b> e escolha só os clipes com fala.</p>`;
  }
  function styleBlock(track) {
    const st = track.subStyle;
    const pos = Math.abs(st.y - 0.5) < 0.04 ? 'mid' : st.y < 0.5 ? 'top' : 'bottom';
    return `<div class="panel-sub">Estilo de todas as legendas</div>
      <div class="row"><select data-sstyle="font">${MC.FONTS.map((f) => `<option ${f === st.font ? 'selected' : ''} style="font-family:'${f}'">${f}</option>`).join('')}</select></div>
      <div class="row"><label>Tamanho</label><input type="range" min="20" max="140" step="1" data-sstyle="size" value="${st.size}"><span class="hint sval">${Math.round(st.size)}</span></div>
      <div class="row"><label>Cor</label><input type="color" data-sstyle="color" value="${st.color}">
        <div class="btn-group"><button data-sflag="bold" class="${st.bold ? 'active' : ''}"><b>N</b></button><button data-sflag="italic" class="${st.italic ? 'active' : ''}"><i>I</i></button></div></div>
      <div class="row"><label>Letras</label><select data-sstyle="case">${MC.TEXT_CASES.map(([k, l]) => `<option value="${k}" ${(st.case || '') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="row"><label>Contorno</label><input type="range" min="0" max="16" step="1" data-sstyle="strokeWidth" value="${st.strokeWidth}"><input type="color" data-sstyle="stroke" value="${st.stroke}"></div>
      <div class="row"><label>Sombra</label><label class="switch"><input type="checkbox" data-sflag-cb="shadow" ${st.shadow ? 'checked' : ''}><span></span></label></div>
      <div class="row"><label>Tarja de fundo</label><label class="switch"><input type="checkbox" data-sflag-cb="bg" ${st.bg ? 'checked' : ''}><span></span></label>
        ${st.bg ? `<input type="color" data-sstyle="bgColor" value="${st.bgColor}">` : ''}</div>
      ${st.bg ? `<div class="row"><label>Opacidade</label><input type="range" min="0" max="100" step="1" data-sstyle="bgOpacity" value="${Math.round(st.bgOpacity * 100)}"><span class="hint sval">${Math.round(st.bgOpacity * 100)}%</span></div>` : ''}
      <div class="row"><label>Posição</label><div class="btn-group">
        <button data-spos="0.14" class="${pos === 'top' ? 'active' : ''}">Cima</button><button data-spos="0.5" class="${pos === 'mid' ? 'active' : ''}">Meio</button><button data-spos="${vertical() ? 0.78 : 0.86}" class="${pos === 'bottom' ? 'active' : ''}">Baixo</button></div></div>
      <div class="row"><label>Altura</label><input type="range" min="0.05" max="0.95" step="0.005" data-sstyle="y" value="${st.y}"><span class="hint sval">${Math.round(st.y * 100)}%</span></div>`;
  }
  function listBlock(track) {
    const clips = subClips(track);
    const now = S.time;
    return `<div class="panel-sub" style="display:flex;align-items:center">Legendas (${clips.length})</div>
      <div class="sub-list">${clips.map((c) => `<div class="sub-row${now >= c.start && now < c.start + c.length ? ' now' : ''}${S.selection.has(c.id) ? ' sel' : ''}" data-subrow="${c.id}">
        <button class="sub-time" data-subseek="${c.id}" title="Ir para esta legenda">${fmt(c.start)}</button>
        <textarea data-subtext="${c.id}" rows="1" spellcheck="true">${MC.escape(c.text.content)}</textarea>
        <button class="sub-del" data-subdel="${c.id}" title="Apagar esta legenda">${MC_icon('x', 12)}</button></div>`).join('')}</div>
      <p class="hint">Enter quebra a linha. Para mudar o tempo, arraste ou apare a legenda na timeline.</p>
      <div class="row" style="margin-top:8px"><div class="btn-group">
        <button data-sub="exportSrt">${MC_icon('download', 13)} Salvar .srt</button>
        <button data-sub="importSrt">${MC_icon('upload', 13)} Importar .srt</button></div></div>
      <button class="action-btn" data-sub="removeAll">${MC_icon('trash', 14)} Apagar todas as legendas</button>`;
  }
  function panelHtml() {
    if (!status.checked) refreshStatus();
    const track = MC.subTrack();
    const hasSubs = track && subClips(track).length;
    return `<div class="panel-head">Legendas</div>
      <div class="panel-body">
        ${status.ready ? '' : `<div class="sub-model">${modelBlock()}</div>`}
        ${genBlock()}
        ${hasSubs ? styleBlock(track) + listBlock(track) : `${status.ready ? '' : ''}<div class="row" style="margin-top:8px"><div class="btn-group"><button data-sub="importSrt">${MC_icon('upload', 13)} Importar legendas .srt</button></div></div>`}
      </div>`;
  }
  MC.extraPanels = MC.extraPanels || {};
  MC.extraPanels.subtitles = panelHtml;
  const isOpen = () => MC.leftPanelCurrent && MC.leftPanelCurrent() === 'subtitles';
  const render = () => { if (isOpen()) MC.renderLeftPanel(); };

  // ---------- eventos do painel ----------
  panel.addEventListener('click', async (e) => {
    if (!isOpen()) return;
    const o = e.target.closest('[data-subopt]');
    if (o) {
      const [k, v] = o.dataset.subopt.split(':');
      prefs[k] = k === 'lines' ? Number(v) : v;
      savePrefs();
      render();
      return;
    }
    const seek = e.target.closest('[data-subseek]');
    if (seek) {
      const c = MC.clipById(seek.dataset.subseek);
      if (c) { MC.pause(); MC.seek(c.start + 0.01); S.selection = new Set([c.id]); MC.emit('selection'); }
      return;
    }
    const del = e.target.closest('[data-subdel]');
    if (del) { MC.edit((p) => { p.clips = p.clips.filter((c) => c.id !== del.dataset.subdel); }); render(); return; }
    const fl = e.target.closest('[data-sflag]');
    if (fl) { const k = fl.dataset.sflag; MC.edit((p) => { const t = MC.subTrack(p); t.subStyle[k] = !t.subStyle[k]; applyStyle(p); }); render(); return; }
    const sp = e.target.closest('[data-spos]');
    if (sp) { MC.edit((p) => { MC.subTrack(p).subStyle.y = Number(sp.dataset.spos); applyStyle(p); }); render(); return; }
    const b = e.target.closest('[data-sub]');
    if (!b || b.disabled) return;
    switch (b.dataset.sub) {
      case 'download': download(); break;
      case 'dlCancel': window.mc.subsDownloadCancel(); dl = null; render(); break;
      case 'generate': generate(); break;
      case 'cancel': window.mc.subsCancel(); break;
      case 'resplit': resplit(); break;
      case 'exportSrt': {
        const cues = subClips(MC.subTrack()).map((c) => ({ s: c.start, e: c.start + c.length, text: c.text.content }));
        const name = (S.project.name || 'legendas') + (S.project.timelines && S.project.timelines.length > 1 ? ' - ' + MC.activeTimelineName() : '');
        const out = await window.mc.subsSaveSrt(SUB.toSRT(cues), name.replace(/[\\/:*?"<>|]/g, '-'));
        if (out) MC.toast('Legendas salvas: ' + out.split(/[\\/]/).pop());
        break;
      }
      case 'importSrt': {
        const txt = await window.mc.subsOpenSrt();
        if (txt == null) return;
        const cues = SUB.parseSRT(txt);
        if (!cues.length) { MC.toast('Nenhuma legenda encontrada nesse arquivo.'); return; }
        const old = subClips(MC.subTrack()).length;
        if (old) {
          const r = await window.mc.confirm({ message: 'Trocar as legendas atuais pelas do arquivo?', detail: `As ${old} legenda(s) atuais serão apagadas.`, buttons: ['Trocar', 'Cancelar'] });
          if (r !== 0) return;
        }
        MC.edit((p) => {
          const t = ensureTrack(p);
          t.subWords = [];
          p.clips = p.clips.filter((c) => c.trackId !== t.id);
          let last = 0;
          for (const cue of cues) {
            const s = Math.max(cue.s, last), e = cue.e;
            if (e - s < 0.05) continue;
            p.clips.push(makeCueClip(t, { s, e, text: cue.text }));
            last = e;
          }
        });
        MC.emit('project');
        MC.toast(`${cues.length} legenda(s) importada(s).`);
        break;
      }
      case 'removeAll': {
        const r = await window.mc.confirm({ message: 'Apagar todas as legendas desta timeline?', buttons: ['Apagar', 'Cancelar'] });
        if (r !== 0) return;
        MC.edit((p) => { const t = MC.subTrack(p); if (!t) return; p.clips = p.clips.filter((c) => c.trackId !== t.id); p.tracks = p.tracks.filter((x) => x !== t); });
        MC.emit('project');
        break;
      }
    }
  });

  panel.addEventListener('input', (e) => {
    if (!isOpen()) return;
    const t = e.target;
    if (t.dataset.subtext) {
      const c = MC.clipById(t.dataset.subtext);
      if (c) MC.live(() => { c.text.content = t.value; });
      return;
    }
    if (t.dataset.suboptRange) {
      prefs[t.dataset.suboptRange] = Number(t.value);
      document.getElementById('subMaxChars').textContent = t.value;
      return;
    }
    const k = t.dataset.sstyle;
    if (!k) return;
    let v = t.type === 'range' ? Number(t.value) : t.value;
    if (k === 'bgOpacity') v /= 100;
    MC.live((p) => { MC.subTrack(p).subStyle[k] = v; applyStyle(p); });
    const lbl = t.parentElement.querySelector('.sval');
    if (lbl) lbl.textContent = k === 'y' ? Math.round(v * 100) + '%' : k === 'bgOpacity' ? Math.round(v * 100) + '%' : Math.round(v);
  });
  panel.addEventListener('change', (e) => {
    if (!isOpen()) return;
    const t = e.target;
    if (t.dataset.subtext) { MC.endEdit(); return; }
    if (t.dataset.suboptRange) { savePrefs(); render(); return; }
    if (t.dataset.sflagCb) { const k = t.dataset.sflagCb; MC.edit((p) => { MC.subTrack(p).subStyle[k] = t.checked; applyStyle(p); }); render(); return; }
    if (t.dataset.sstyle) {
      if (t.tagName === 'SELECT') MC.edit((p) => { MC.subTrack(p).subStyle[t.dataset.sstyle] = t.value; applyStyle(p); });
      else MC.endEdit();
      render();
    }
  });
  panel.addEventListener('focusin', (e) => {
    const id = e.target.dataset && e.target.dataset.subtext;
    if (!id) return;
    const c = MC.clipById(id);
    if (c && !S.selection.has(id)) { S.selection = new Set([id]); MC.pause(); MC.seek(c.start + 0.01); MC.emit('selection'); }
  });

  // mantém a lista em dia sem atrapalhar quem está digitando
  const typing = () => panel.contains(document.activeElement) && /TEXTAREA|INPUT|SELECT/.test(document.activeElement.tagName);
  MC.on('change', (d) => { if (isOpen() && !(d && d.live) && !typing()) render(); });
  MC.on('selection', () => {
    if (!isOpen()) return;
    panel.querySelectorAll('.sub-row').forEach((r) => r.classList.toggle('sel', S.selection.has(r.dataset.subrow)));
  });
  MC.on('time', () => {
    if (!isOpen()) return;
    const t = S.time;
    let cur = null;
    panel.querySelectorAll('.sub-row').forEach((r) => {
      const c = MC.clipById(r.dataset.subrow);
      const on = !!c && t >= c.start && t < c.start + c.length;
      if (on && !r.classList.contains('now')) cur = r;
      r.classList.toggle('now', on);
    });
    // durante a reprodução a lista acompanha a legenda atual
    if (cur && S.playing) cur.scrollIntoView({ block: 'nearest' });
  });

  MC.subtitles = {
    applyStyle, sources, refreshStatus, generate,
    ready: async () => { await refreshStatus(); return status.ready; },
    setStyle: (st) => MC.edit((p) => { const t = MC.subTrack(p); if (!t) return; Object.assign(t.subStyle, st); applyStyle(p); }),
  };
})();
