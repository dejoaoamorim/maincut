'use strict';
/* maincut — Automação: ferramentas que o Claude usa pelo MCP (engine/automation-server.js).
   Tudo acontece no projeto aberto na tela; cada ação vira um passo do Desfazer (Ctrl+Z). */
(function () {
  const S = MC.state;
  const root = document.getElementById('modalRoot');
  const FX = () => window.MCEffects;
  const round = (n) => Math.round(n * 1000) / 1000;

  // ---------- registro do que o Claude fez ----------
  const activity = [];
  let busy = 0;
  function note(tool, summary, ok) {
    activity.unshift({ at: new Date(), tool, summary, ok });
    if (activity.length > 60) activity.pop();
    renderLog();
  }
  function setBusy(d) {
    busy = Math.max(0, busy + d);
    const b = document.getElementById('autoBadge');
    if (b) b.classList.toggle('on', busy > 0);
  }

  // ---------- ajudantes ----------
  const need = (cond, msg) => { if (!cond) throw new Error(msg); };
  const clipOrFail = (id) => { const c = MC.clipById(id); need(c, `Clipe não encontrado: ${id}`); return c; };
  const trackOrFail = (id) => { const t = MC.trackById(id); need(t, `Trilha não encontrada: ${id}`); return t; };
  const num = (v, name, min, max) => {
    const n = Number(v);
    need(Number.isFinite(n), `"${name}" precisa ser um número`);
    return min != null || max != null ? MC.clamp(n, min == null ? -Infinity : min, max == null ? Infinity : max) : n;
  };
  function clipInfo(c) {
    const m = c.mediaId ? MC.mediaById(c.mediaId) : null;
    const o = { id: c.id, type: c.type, track_id: c.trackId, start: round(c.start), length: round(c.length), end: round(c.start + c.length) };
    if (m) Object.assign(o, { media_id: m.id, media: m.name, in_point: round(c.inPoint || 0), speed: c.speed || 1, reverse: MCTime.reversed(c) });
    if (c.smooth) o.smooth = c.smooth;
    if (c.audio) Object.assign(o, { volume: c.audio.volume, muted: !!c.audio.muted, fade_in: c.audio.fadeIn || 0, fade_out: c.audio.fadeOut || 0 });
    if (c.type === 'text') o.text = c.text.content;
    if (c.subtitle) o.subtitle = true;
    if (c.type === 'group') o.name = c.name;
    if (c.transition) o.transition = c.transition;
    if (c.transform && c.type !== 'audio') o.transform = c.transform;
    if (c.adjust) {
      const a = {};
      for (const [k, v] of Object.entries(c.adjust)) if (v && JSON.stringify(v) !== JSON.stringify(FX().ADJUST_DEFAULTS[k])) a[k] = v;
      if (Object.keys(a).length) o.effects = a;
    }
    return o;
  }
  function projectInfo() {
    const p = S.project;
    return {
      name: p.name, file: S.path || null, unsaved: !!S.dirty,
      canvas: { width: p.canvas.w, height: p.canvas.h, preset: p.canvas.preset, background: p.canvas.bg, fps: p.canvas.fps || 30 },
      duration: round(MC.duration()), playhead: round(S.time),
      timelines: (p.timelines || []).map((t) => ({ id: t.id, name: t.name, active: t.id === p.activeTimeline })),
      tracks: p.tracks.map((t) => ({ id: t.id, kind: t.kind, name: t.name, muted: !!t.muted, hidden: !!t.hidden, subtitles: !!t.subtitles, clips: MC.clipsOn(t.id).length })),
      clips: p.clips.slice().sort((a, b) => a.start - b.start).map(clipInfo),
      media: p.media.map((m) => ({ id: m.id, name: m.name, type: m.type, path: m.path, duration: round(m.duration || 0), width: m.width, height: m.height, has_audio: !!m.hasAudio, missing: S.missing.has(m.id) })),
      selection: [...S.selection],
    };
  }
  /** Alteração "tudo ou nada": se der erro no meio, o projeto volta como estava. */
  function tx(fn) {
    const snap = JSON.stringify(S.project);
    MC.beginEdit();
    try {
      const r = fn(S.project);
      MC.endEdit();
      return r;
    } catch (err) {
      S.project = JSON.parse(snap);
      MC.endEdit();
      MC.emit('project');
      throw err;
    }
  }
  const waitPaint = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));

  // ---------- ferramentas ----------
  const T = [];
  const tool = (name, description, properties, required, run, opts) => T.push({ name, description, inputSchema: { type: 'object', properties: properties || {}, required: required || [] }, run, ...(opts || {}) });
  const str = (d) => ({ type: 'string', description: d });
  const nr = (d) => ({ type: 'number', description: d });
  const bool = (d) => ({ type: 'boolean', description: d });
  const arr = (d, items) => ({ type: 'array', description: d, items: items || { type: 'string' } });
  const obj = (d, props) => ({ type: 'object', description: d, ...(props ? { properties: props } : {}) });

  tool('get_project', 'Mostra o projeto aberto: tela, duração, timelines, trilhas, clipes (com tempos em segundos), mídias importadas e seleção.', {}, [], () => projectInfo(), { readOnly: true });

  tool('import_media', 'Importa arquivos de vídeo, áudio ou imagem do computador (caminhos completos). Opcionalmente já coloca na timeline, um depois do outro.', {
    paths: arr('Caminhos completos dos arquivos'), add_to_timeline: bool('Colocar na timeline (padrão: não)'), at: nr('Segundo onde o primeiro entra na timeline (padrão: fim da timeline)'),
  }, ['paths'], async (a) => {
    need(Array.isArray(a.paths) && a.paths.length, 'Informe ao menos um caminho');
    const exists = await window.mc.mediaExists(a.paths);
    const missing = a.paths.filter((_, i) => !exists[i]);
    need(!missing.length, 'Arquivo não encontrado: ' + missing.join(', '));
    const added = (await MC.importFiles(a.paths, false)) || [];
    const clips = [];
    if (a.add_to_timeline) {
      let at = a.at != null ? num(a.at, 'at', 0) : MC.duration();
      for (const m of added) { const c = MC.addMediaToTimeline(m, at); if (c) { clips.push(c.id); at = c.start + c.length; } }
    }
    return { media: added.map((m) => ({ id: m.id, name: m.name, type: m.type, duration: round(m.duration || 0) })), clips };
  });

  tool('add_clip', 'Coloca uma mídia importada na timeline.', {
    media_id: str('ID da mídia (veja get_project)'), start: nr('Segundo na timeline (padrão: cursor)'), track_id: str('Trilha preferida'),
    in_point: nr('Começo dentro do arquivo, em segundos'), length: nr('Duração na timeline, em segundos'),
  }, ['media_id'], (a) => {
    const m = MC.mediaById(a.media_id);
    need(m, 'Mídia não encontrada: ' + a.media_id);
    const c = MC.addMediaToTimeline(m, a.start != null ? num(a.start, 'start', 0) : S.time, a.track_id);
    need(c, 'Não foi possível colocar a mídia');
    if (a.in_point != null || a.length != null) {
      tx(() => {
        if (a.in_point != null && c.type !== 'image') c.inPoint = num(a.in_point, 'in_point', 0, (m.duration || 0) - 0.05);
        const max = c.type === 'image' ? 3600 : ((m.duration || 0) - (c.inPoint || 0)) / (c.speed || 1);
        c.length = a.length != null ? num(a.length, 'length', 0.05, max) : Math.min(c.length, max);
      });
    }
    return clipInfo(c);
  });

  tool('add_text', 'Cria um texto (título, chamada) na timeline. Posição x/y vai de 0 a 1 (0,5 = centro).', {
    text: str('Conteúdo (\\n quebra a linha)'), start: nr('Segundo de início (padrão: cursor)'), length: nr('Duração em segundos (padrão 4)'),
    font: str('Fonte'), size: nr('Tamanho (padrão 72, para 1080 de altura)'), color: str('Cor #rrggbb'), bold: bool('Negrito'),
    x: nr('Posição horizontal 0..1'), y: nr('Posição vertical 0..1'), background: str('Cor da tarja #rrggbb (sem = sem tarja)'),
  }, ['text'], (a) => {
    let id = null;
    tx((p) => {
      const start = a.start != null ? num(a.start, 'start', 0) : S.time;
      const len = a.length != null ? num(a.length, 'length', 0.1) : 4;
      const track = MC.trackWithRoom(p, 'text', start, len);
      const c = MC.makeClip('text', null, track.id, start);
      c.length = len;
      c.text = Object.assign(MC.defaultText(), { content: String(a.text) });
      if (a.font) c.text.font = String(a.font);
      if (a.size != null) c.text.size = num(a.size, 'size', 8, 400);
      if (a.color) c.text.color = String(a.color);
      if (a.bold != null) c.text.bold = !!a.bold;
      if (a.background) Object.assign(c.text, { bg: true, bgColor: String(a.background) });
      if (a.x != null) c.transform.x = num(a.x, 'x', 0, 1);
      if (a.y != null) c.transform.y = num(a.y, 'y', 0, 1);
      p.clips.push(c);
      id = c.id;
      S.selection = new Set([id]);
    });
    MC.emit('selection');
    return clipInfo(MC.clipById(id));
  });

  tool('update_clip', 'Muda um clipe: tempo, trilha, velocidade, volume, fades, posição/tamanho, texto e efeitos de imagem. Só os campos informados mudam.', {
    clip_id: str('ID do clipe'), start: nr('Novo início na timeline'), length: nr('Nova duração'), in_point: nr('Começo dentro do arquivo'), track_id: str('Mover para esta trilha'),
    speed: nr('Velocidade 0,25 a 4'), smooth: { type: 'string', enum: ['none', 'blend', 'flow'], description: 'Suavizar o movimento de vídeo com velocidade diferente de 1: blend = mesclagem de quadros, flow = fluxo óptico (mais suave e mais demorado), none = desligado' },
    reverse: bool('Tocar de trás para frente, com o som junto (in_point continua sendo o menor tempo do trecho no arquivo)'), volume: nr('Volume 0 a 4 (1 = 100%, 4 = 400%)'), muted: bool('Silenciar'), fade_in: nr('Fade de entrada (s)'), fade_out: nr('Fade de saída (s)'),
    transform: obj('{ x, y (0..1), scale, rotation (graus), fit: "fit"|"fill" }'),
    text: obj('Para textos: { content, font, size, color, bold, italic, strokeWidth, stroke, bg, bgColor, boxW, boxH } (boxW/boxH: largura/altura da caixa em pixels de 1080p; com boxW o texto quebra linha)'),
    effects: obj('Efeitos de imagem: brightness, contrast, saturation, exposure, temperature, tint, sharpen, vignette, blur, grain (-100..100 ou 0..100), filter ("pb", "sepia", "quente", "frio", "vintage", "cinema" ou "")'),
    transition: obj('Transição no começo do clipe: { type: "fade"|"black"|"white"|"zoomIn"|"zoomOut"|"zoomBlur"|"slide"|"push"|"wipe"|"none", dur }'),
  }, ['clip_id'], (a) => {
    const c = clipOrFail(a.clip_id);
    tx(() => {
      if (a.track_id) { const t = trackOrFail(a.track_id); need(t.kind === MC.trackKindFor(c.type), 'Esta trilha não aceita este tipo de clipe'); c.trackId = t.id; }
      if (a.speed != null && c.audio !== undefined) {
        const out = MCTime.outPoint(c);
        c.speed = num(a.speed, 'speed', 0.25, 4);
        if (MCTime.reversed(c)) c.inPoint = Math.max(0, out - c.length * c.speed); // continua começando no mesmo quadro
      }
      if (a.smooth != null && c.type === 'video') {
        need(['none', 'blend', 'flow'].includes(a.smooth), '"smooth" precisa ser none, blend ou flow');
        MC.setSmooth(c, a.smooth === 'none' ? '' : a.smooth);
      }
      if (a.reverse != null && (c.type === 'video' || c.type === 'audio')) MC.setReverse(c, !!a.reverse);
      if (a.in_point != null && (c.type === 'video' || c.type === 'audio')) c.inPoint = num(a.in_point, 'in_point', 0);
      if (a.start != null) c.start = num(a.start, 'start', 0);
      if (a.length != null) {
        const m = c.mediaId && MC.mediaById(c.mediaId);
        const fixedIn = a.in_point != null && m && m.duration; // o trecho começa no ponto pedido
        const len = num(a.length, 'length', 0.05, fixedIn ? (m.duration - c.inPoint) / (c.speed || 1) : MC.maxLength(c));
        if (!fixedIn && (c.type === 'video' || c.type === 'audio')) c.inPoint = MCTime.trimmedIn(c, 0, c.length - len);
        c.length = len;
      }
      if (c.audio) {
        if (a.volume != null) c.audio.volume = num(a.volume, 'volume', 0, 4);
        if (a.muted != null) c.audio.muted = !!a.muted;
        if (a.fade_in != null) c.audio.fadeIn = num(a.fade_in, 'fade_in', 0, c.length);
        if (a.fade_out != null) c.audio.fadeOut = num(a.fade_out, 'fade_out', 0, c.length);
      }
      if (a.transform && c.transform) {
        for (const k of ['x', 'y', 'scale', 'rotation']) if (a.transform[k] != null) c.transform[k] = num(a.transform[k], k);
        if (a.transform.fit) c.transform.fit = a.transform.fit === 'fill' ? 'fill' : 'fit';
      }
      if (a.text && c.type === 'text') {
        for (const [k, v] of Object.entries(a.text)) if (k in MC.defaultText() || ['case', 'anchor', 'boxW', 'boxH'].includes(k)) c.text[k] = v;
      }
      if (a.effects && (c.type === 'video' || c.type === 'image')) {
        c.adjust = FX().normAdjust(c.adjust);
        for (const [k, v] of Object.entries(a.effects)) {
          need(k in FX().ADJUST_DEFAULTS && !['chroma', 'lut'].includes(k), `Efeito desconhecido: ${k}`);
          c.adjust[k] = k === 'filter' ? (v && FX().FILTERS[v] ? v : '') : num(v, k, -100, 100);
        }
      }
      if (a.transition && (c.type === 'video' || c.type === 'image')) {
        if (!a.transition.type || a.transition.type === 'none') delete c.transition;
        else { need(window.MCTrans.TRANSITIONS[a.transition.type], 'Transição desconhecida: ' + a.transition.type); c.transition = { type: a.transition.type, dur: num(a.transition.dur || 0.5, 'dur', 0.1, 3) }; }
      }
      need(!MC.overlaps(c.trackId, c.start, c.start + c.length, new Set([c.id])), 'O clipe ficaria por cima de outro na mesma trilha');
    });
    return clipInfo(c);
  });

  tool('split_clips', 'Divide clipes num instante (como a tesoura). Sem clip_ids, divide tudo o que estiver sob o instante.', {
    time: nr('Segundo do corte'), clip_ids: arr('Só estes clipes (opcional)'),
  }, ['time'], (a) => {
    const t = num(a.time, 'time', 0);
    const ids = a.clip_ids || S.project.clips.filter((c) => t > c.start + 0.02 && t < c.start + c.length - 0.02).map((c) => c.id);
    need(ids.length, 'Não há clipe sob esse instante');
    S.selection = new Set(ids);
    MC.pause();
    MC.seek(t);
    const before = new Set(S.project.clips.map((c) => c.id));
    MC.split();
    MC.emit('selection');
    return { new_clips: S.project.clips.filter((c) => !before.has(c.id)).map(clipInfo) };
  });

  tool('delete_clips', 'Apaga clipes. Com ripple, os clipes seguintes da mesma trilha andam para trás e fecham o buraco.', {
    clip_ids: arr('IDs dos clipes'), ripple: bool('Fechar o buraco (padrão: não)'),
  }, ['clip_ids'], (a) => {
    const del = a.clip_ids.map(clipOrFail);
    tx((p) => {
      const ids = new Set(del.map((c) => c.id));
      p.clips = p.clips.filter((c) => !ids.has(c.id));
      if (a.ripple) {
        for (const d of del.slice().sort((x, y) => y.start - x.start)) {
          for (const c of p.clips) if (c.trackId === d.trackId && c.start >= d.start + d.length - 1e-6) c.start = Math.max(0, c.start - d.length);
        }
      }
    });
    S.selection = new Set();
    MC.emit('selection');
    return { deleted: del.length };
  });

  tool('remove_range', 'Recorta um trecho da timeline inteira (todas as trilhas) e junta o que vem depois, como tirar um pedaço do meio.', {
    from: nr('Início do trecho (s)'), to: nr('Fim do trecho (s)'),
  }, ['from', 'to'], (a) => {
    const from = num(a.from, 'from', 0), to = num(a.to, 'to', 0);
    need(to > from + 0.01, '"to" precisa ser maior que "from"');
    const len = to - from;
    tx((p) => {
      const out = [];
      for (const c of p.clips) {
        const e = c.start + c.length;
        if (e <= from) { out.push(c); continue; }
        if (c.start >= to) { c.start -= len; out.push(c); continue; }
        const media = c.type === 'video' || c.type === 'audio';
        if (c.start < from) {
          const left = c;
          if (e > to) {
            const right = MC.clone(c);
            right.id = MC.uid();
            right.start = from;
            right.length = e - to;
            if (media) right.inPoint = MCTime.trimmedIn(c, to - c.start, 0);
            delete right.transition;
            out.push(right);
          }
          if (media) left.inPoint = MCTime.trimmedIn(c, 0, e - from);
          left.length = from - c.start;
          out.push(left);
        } else if (e > to) {
          if (media) c.inPoint = MCTime.trimmedIn(c, to - c.start, 0);
          c.length = e - to;
          c.start = from;
          delete c.transition;
          out.push(c);
        }
      }
      p.clips = out;
    });
    return { removed_seconds: round(len), duration: round(MC.duration()) };
  });

  tool('find_silences', 'Acha os silêncios (pausas, respiros, tempo morto) no som dos clipes. Devolve os trechos em tempo da timeline; use remove_range para tirar.', {
    clip_ids: arr('Clipes a analisar (padrão: todos os vídeos e áudios com som)'), threshold_db: nr('Abaixo de quantos dB é silêncio (padrão -35; em gravação com chiado ou ruído de fundo, use -30 ou -25)'), min_duration: nr('Duração mínima do silêncio em segundos (padrão 0,6)'),
  }, [], async (a) => {
    const clips = a.clip_ids ? a.clip_ids.map(clipOrFail) : S.project.clips.filter((c) => (c.type === 'video' || c.type === 'audio') && (MC.mediaById(c.mediaId) || {}).hasAudio);
    const out = [];
    for (const c of clips) {
      const m = MC.mediaById(c.mediaId);
      if (!m || !m.hasAudio) continue;
      const sp = c.speed || 1;
      const list = await window.mc.silences(m.path, { from: c.inPoint || 0, dur: c.length * sp, thresholdDb: a.threshold_db != null ? num(a.threshold_db, 'threshold_db', -90, -5) : -35, minDuration: a.min_duration != null ? num(a.min_duration, 'min_duration', 0.1, 30) : 0.6 });
      for (const r of list) {
        let s = r.start / sp, e = Math.min(c.length, r.end / sp);
        if (c.audio && c.audio.reverse) [s, e] = [c.length - e, c.length - s];
        out.push({ clip_id: c.id, start: round(c.start + s), end: round(c.start + e) });
      }
    }
    out.sort((x, y) => x.start - y.start);
    return { silences: out, total_seconds: round(out.reduce((n, r) => n + r.end - r.start, 0)) };
  }, { readOnly: true });

  tool('blur_area', 'Desfoca uma área de um vídeo (rosto, placa, tela). x/y/w/h de 0 a 1 no quadro do vídeo, no instante "time". Com follow, a área acompanha o objeto pelo clipe inteiro (rastreamento).', {
    clip_id: str('ID do clipe de vídeo'), x: nr('Esquerda 0..1'), y: nr('Topo 0..1'), w: nr('Largura 0..1'), h: nr('Altura 0..1'),
    strength: nr('Intensidade 5..100 (padrão 60)'), time: nr('Segundo da timeline em que a área está certa (padrão: cursor)'), follow: bool('Seguir o objeto (padrão: não)'),
  }, ['clip_id', 'x', 'y', 'w', 'h'], async (a) => {
    const c = clipOrFail(a.clip_id);
    need(c.type === 'video' || c.type === 'image', 'Só funciona em vídeo ou imagem');
    const id = MC.uid();
    tx(() => {
      c.areas = c.areas || [];
      const w = num(a.w, 'w', 0.02, 1), h = num(a.h, 'h', 0.02, 1);
      c.areas.push({ id, type: 'blur', x: num(a.x, 'x', 0, 1 - w), y: num(a.y, 'y', 0, 1 - h), w, h, strength: a.strength != null ? num(a.strength, 'strength', 5, 100) : 60 });
    });
    let followed = null;
    if (a.follow) {
      need(c.type === 'video', 'Seguir o objeto só funciona em vídeo');
      MC.pause();
      MC.seek(a.time != null ? num(a.time, 'time', c.start, c.start + c.length - 0.05) : MC.clamp(S.time, c.start, c.start + c.length - 0.05));
      followed = await MC.trackArea(c.id, id);
      if (followed && followed.error) throw new Error('não foi possível seguir o objeto: ' + followed.error);
    }
    return { area_id: id, followed: !!(followed && followed.points) };
  });

  tool('add_track', 'Cria uma trilha nova.', { kind: { type: 'string', enum: ['video', 'audio', 'text'], description: 'Tipo da trilha' } }, ['kind'], (a) => {
    need(['video', 'audio', 'text'].includes(a.kind), 'kind precisa ser video, audio ou text');
    let t = null;
    tx((p) => { t = MC.addTrack(p, a.kind); });
    return { id: t.id, name: t.name, kind: t.kind };
  });

  tool('update_track', 'Silencia, esconde ou renomeia uma trilha.', { track_id: str('ID da trilha'), muted: bool('Silenciar'), hidden: bool('Esconder'), name: str('Nome') }, ['track_id'], (a) => {
    const t = trackOrFail(a.track_id);
    tx(() => { if (a.muted != null) t.muted = !!a.muted; if (a.hidden != null) t.hidden = !!a.hidden; if (a.name) t.name = String(a.name); });
    return { id: t.id, name: t.name, muted: !!t.muted, hidden: !!t.hidden };
  });

  tool('set_canvas', 'Muda o formato do vídeo: "16:9" (YouTube), "9:16" (Reels/TikTok), "1:1", "4:5", "4:3", ou largura e altura livres. Também a cor de fundo.', {
    preset: { type: 'string', enum: Object.keys(MC.PRESETS), description: 'Formato pronto' }, width: nr('Largura livre'), height: nr('Altura livre'), background: str('Cor de fundo #rrggbb'),
  }, [], (a) => {
    tx((p) => {
      if (a.preset) { need(MC.PRESETS[a.preset], 'Formato desconhecido'); Object.assign(p.canvas, { preset: a.preset, w: MC.PRESETS[a.preset].w, h: MC.PRESETS[a.preset].h, auto: false }); }
      else if (a.width && a.height) Object.assign(p.canvas, { preset: 'livre', w: Math.round(num(a.width, 'width', 64, 7680) / 2) * 2, h: Math.round(num(a.height, 'height', 64, 7680) / 2) * 2, auto: false });
      if (a.background) p.canvas.bg = String(a.background);
    });
    MC.emit('project');
    return projectInfo().canvas;
  });

  tool('list_templates', 'Lista os modelos de GC (tarjas, chamadas, créditos) e os campos que cada um aceita.', {}, [], () =>
    MC.allTemplates().map((t) => ({ id: t.id, name: t.name, category: t.category, length: t.length || (t.group && t.group.length), fields: ((t.group && t.group.layers) || t.layers || []).filter((l) => l.field).map((l) => l.field.name) })), { readOnly: true });

  tool('insert_template', 'Insere um modelo de GC com os campos preenchidos (ex.: { "Nome": "Maria Silva", "Cargo": "Prefeita" }).', {
    template_id: str('ID do modelo (veja list_templates)'), start: nr('Segundo de início (padrão: cursor)'), fields: obj('Campos do modelo'),
  }, ['template_id'], async (a) => {
    const tpl = MC.allTemplates().find((t) => t.id === a.template_id || t.name === a.template_id);
    need(tpl, 'Modelo não encontrado: ' + a.template_id);
    const id = await MC.insertTemplate(tpl, { fields: a.fields || {}, start: a.start != null ? num(a.start, 'start', 0) : S.time });
    return clipInfo(MC.clipById(id));
  });

  tool('generate_subtitles', 'Gera legendas automáticas da fala (IA no próprio computador) na trilha Legendas. Pode levar alguns minutos.', {
    clip_ids: arr('Só a fala destes clipes (padrão: toda a timeline)'), lines: { type: 'number', enum: [1, 2], description: 'Linhas por legenda' }, max_chars: nr('Letras por linha (16 a 50)'),
  }, [], async (a) => {
    need(await MC.subtitles.ready(), 'O modelo de legendas ainda não foi baixado. Peça ao usuário para abrir o painel Legendas e clicar em Baixar o modelo.');
    if (a.clip_ids) S.selection = new Set(a.clip_ids.map((id) => clipOrFail(id).id));
    const r = await MC.subtitles.generate({ scope: a.clip_ids ? 'sel' : 'all', lines: a.lines === 1 ? 1 : 2, maxChars: a.max_chars ? num(a.max_chars, 'max_chars', 16, 50) : undefined, force: true });
    if (r && r.error) throw new Error(r.error);
    const subs = S.project.clips.filter((c) => c.subtitle).sort((x, y) => x.start - y.start);
    return { ...r, subtitles: subs.map((c) => ({ id: c.id, start: round(c.start), end: round(c.start + c.length), text: c.text.content })) };
  });

  tool('set_subtitle_style', 'Muda o estilo de todas as legendas de uma vez.', {
    font: str('Fonte'), size: nr('Tamanho'), color: str('Cor #rrggbb'), bold: bool('Negrito'), stroke: str('Cor do contorno'), strokeWidth: nr('Contorno 0..16'),
    shadow: bool('Sombra'), bg: bool('Tarja de fundo'), bgColor: str('Cor da tarja'), bgOpacity: nr('Opacidade da tarja 0..1'), case: { type: 'string', enum: ['', 'upper', 'lower', 'sentence', 'title'] }, y: nr('Altura 0..1 (0,86 = embaixo)'),
  }, [], (a) => {
    need(MC.subTrack(), 'Ainda não há legendas nesta timeline');
    MC.subtitles.setStyle(a);
    return MC.clone(MC.subTrack().subStyle);
  });

  tool('get_frame', 'Mostra a imagem da prévia num instante (para conferir o resultado).', { time: nr('Segundo (padrão: cursor)') }, [], async (a) => {
    MC.pause();
    if (a.time != null) MC.seek(num(a.time, 'time', 0));
    // sem as alças de seleção na imagem
    const sel = S.selection;
    S.selection = new Set();
    MC.emit('selection');
    await waitPaint();
    await new Promise((r) => setTimeout(r, 350));
    MC.redraw();
    await waitPaint();
    const cv = document.getElementById('preview');
    // a prévia tem o tamanho da tela; a imagem enviada fica com até 960 px no lado maior
    const k = Math.min(1, 960 / Math.max(cv.width, cv.height));
    const out = document.createElement('canvas');
    out.width = Math.round(cv.width * k); out.height = Math.round(cv.height * k);
    out.getContext('2d').drawImage(cv, 0, 0, out.width, out.height);
    S.selection = sel;
    MC.emit('selection');
    const data = out.toDataURL('image/jpeg', 0.85);
    return { __image: data.split(',')[1], mime: 'image/jpeg', text: `Prévia em ${MC.fmtTime(S.time)} (${S.project.canvas.w}x${S.project.canvas.h})` };
  }, { readOnly: true });

  tool('seek', 'Move o cursor (agulha) da timeline.', { time: nr('Segundo') }, ['time'], (a) => { MC.pause(); MC.seek(num(a.time, 'time', 0)); return { playhead: round(S.time) }; });

  tool('switch_timeline', 'Troca a timeline ativa do projeto.', { timeline_id: str('ID (veja get_project)') }, ['timeline_id'], (a) => {
    need((S.project.timelines || []).some((t) => t.id === a.timeline_id), 'Timeline não encontrada');
    MC.switchTimeline(a.timeline_id);
    return { active: a.timeline_id };
  });

  tool('undo', 'Desfaz a última alteração (como Ctrl+Z).', { steps: nr('Quantos passos (padrão 1)') }, [], (a) => {
    const n = a.steps ? num(a.steps, 'steps', 1, 50) : 1;
    let done = 0;
    for (let i = 0; i < n && MC.canUndo(); i++) { MC.undo(); done++; }
    return { undone: done };
  });
  tool('redo', 'Refaz o que foi desfeito.', {}, [], () => { const ok = MC.canRedo(); if (ok) MC.redo(); return { redone: ok ? 1 : 0 }; });

  tool('export_video', 'Exporta o vídeo da timeline ativa para um arquivo. Se o usuário marcou um trecho (teclas I e O), exporta só ele. Pode levar alguns minutos.', {
    output_path: str('Caminho completo do arquivo (.mp4, .mov, .webm ou .mp3)'), resolution: { type: 'number', enum: [480, 720, 1080, 1440, 2160], description: 'Altura (padrão 1080)' },
    quality: { type: 'string', enum: ['normal', 'alta', 'maxima'], description: 'Qualidade (padrão alta)' }, fps: { type: 'number', enum: [24, 25, 30, 50, 60] }, overwrite: bool('Substituir se o arquivo já existir'),
    whole_timeline: bool('Exportar a timeline inteira mesmo com um trecho marcado'),
  }, ['output_path'], async (a) => {
    const out = String(a.output_path);
    const ext = (out.split('.').pop() || '').toLowerCase();
    need(['mp4', 'mov', 'webm', 'mp3'].includes(ext), 'Use .mp4, .mov, .webm ou .mp3');
    need(/^([a-zA-Z]:[\\/]|\/|\\\\)/.test(out), 'Informe o caminho completo');
    if (!a.overwrite) need(!(await window.mc.mediaExists([out]))[0], 'Esse arquivo já existe. Use overwrite: true para substituir.');
    const res = await MC.exportTo(out, { format: ext, res: a.resolution || 1080, quality: a.quality || 'alta', ...(a.fps ? { fps: a.fps } : {}) }, !!a.whole_timeline);
    if (res.error) throw new Error(res.error + (res.details ? ' — ' + String(res.details).slice(-400) : ''));
    if (res.cancelled) throw new Error('Exportação cancelada');
    return { output: out, seconds: round(res.seconds || 0) };
  });

  tool('save_project', 'Salva o projeto (no arquivo atual ou no caminho informado, .maincut).', { path: str('Caminho completo .maincut (opcional se o projeto já tem arquivo)') }, [], async (a) => {
    let file = a.path ? String(a.path) : S.path;
    need(file, 'O projeto ainda não tem arquivo: informe "path"');
    if (!/\.maincut$/i.test(file)) file += '.maincut';
    const out = await MC.saveProjectAs(file);
    need(out, 'Não foi possível salvar');
    return { saved: out };
  });

  tool('open_project', 'Abre um projeto .maincut. Se o atual tiver mudanças sem salvar, o usuário é perguntado na tela.', { path: str('Caminho completo do .maincut') }, ['path'], async (a) => {
    need((await window.mc.mediaExists([a.path]))[0], 'Arquivo não encontrado');
    await MC.openProjectPath(String(a.path));
    return { name: S.project.name, file: S.path };
  });

  // ---------- chamada vinda do servidor ----------
  const brief = (args) => {
    const s = JSON.stringify(args || {});
    return s === '{}' ? '' : s.length > 90 ? s.slice(0, 87) + '…' : s;
  };
  MC.automation = {
    tools: () => T.map(({ name, description, inputSchema, readOnly }) => ({ name, description, inputSchema, ...(readOnly ? { annotations: { readOnlyHint: true } } : {}) })),
    call: async (name, args) => {
      const t = T.find((x) => x.name === name);
      if (!t) return { content: [{ type: 'text', text: `Ferramenta desconhecida: ${name}` }], isError: true };
      setBusy(1);
      try {
        const r = await t.run(args || {});
        if (!t.readOnly) note(name, brief(args), true);
        if (r && r.__image) return { content: [{ type: 'image', data: r.__image, mimeType: r.mime }, { type: 'text', text: r.text }] };
        return { content: [{ type: 'text', text: JSON.stringify(r == null ? { ok: true } : r, null, 1) }] };
      } catch (err) {
        note(name, err.message, false);
        return { content: [{ type: 'text', text: 'Erro: ' + err.message }], isError: true };
      } finally {
        setBusy(-1);
      }
    },
  };

  // ---------- menu Automação ----------
  // Modelo "endereço + porta + token": um interruptor liga o servidor MCP em 127.0.0.1:<porta>, e
  // qualquer agente com MCP por HTTP se conecta mandando o token. Porta e token ficam no app.
  let st = { on: false, port: 0, host: '127.0.0.1', token: '', url: '' };
  let showToken = false;
  const pref = () => { try { return localStorage.getItem('mc.auto') === '1'; } catch (_) { return false; } };
  const setPref = (v) => { try { localStorage.setItem('mc.auto', v ? '1' : '0'); } catch (_) {} };
  function badge() {
    const b = document.getElementById('autoBadge');
    if (b) b.classList.toggle('ready', !!st.on);
  }
  async function turn(on) {
    st = await (on ? window.mc.autoStart() : window.mc.autoStop());
    setPref(on);
    badge();
    render();
  }
  const fmtClock = (d) => d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  function logHtml() {
    if (!activity.length) return '<p class="hint" style="margin:0">Nada ainda. Quando um agente mexer no projeto, cada ação aparece aqui.</p>';
    return activity.map((x) => `<div class="auto-log-row${x.ok ? '' : ' err'}"><span class="hint">${fmtClock(x.at)}</span><b>${MC.escape(x.tool)}</b><span class="auto-log-sum">${MC.escape(x.summary || '')}</span></div>`).join('');
  }
  function renderLog() { const l = document.getElementById('autoLog'); if (l) l.innerHTML = logHtml(); }
  function render() {
    const m = root.querySelector('[data-auto]');
    if (!m) return;
    m.querySelector('.body').innerHTML = body();
  }
  const help = (text) => `<span class="auto-help" title="${MC.escape(text)}">?</span>`;
  function statusLine() {
    if (st.error) return `<span class="auto-dot err"></span><span class="warn">${MC.escape(st.error)}</span>`;
    if (st.on) return `<span class="auto-dot on"></span>Ligado: escutando em <b>${MC.escape(st.host)}:${st.activePort || st.port}</b>`;
    return '<span class="auto-dot"></span>Desligado';
  }
  function body() {
    return `<div class="auto-head"><b>Agentes de IA (MCP)</b>${help('Liga um servidor MCP só neste computador. Agentes como o Claude se conectam pelo endereço e porta abaixo, usando o token como senha.')}<span style="flex:1"></span><label class="switch"><input type="checkbox" data-au="toggle" ${st.on ? 'checked' : ''}><span></span></label></div>
      <div class="auto-status hint">${statusLine()}</div>
      <p class="hint" style="margin-top:4px">Agentes de IA como o Claude se conectam por MCP: aponte o agente para o endereço abaixo com o token. Enquanto isto estiver ligado, eles editam o projeto aberto aqui: cortam, montam, colocam textos e GCs, geram legendas, aplicam efeitos e exportam. Cada ação aparece na tela e pode ser desfeita com Ctrl+Z.</p>
      <div class="auto-label">Endereço${help('O servidor só aceita conexões deste computador (127.0.0.1). Troque a porta se outro programa já estiver usando a 47321.')}</div>
      <div class="auto-field"><input class="auto-input" value="${MC.escape(st.host)}" readonly data-au-addr><span class="auto-sep">:</span><input class="auto-input auto-port" type="number" min="1024" max="65535" value="${st.port}" data-au="port" title="Porta"></div>
      <div class="auto-label">Token${help('Senha que o agente manda a cada pedido (cabeçalho Authorization: Bearer <token>). Gere um novo se ele vazar: quem usava o antigo perde o acesso.')}</div>
      <div class="auto-field"><input class="auto-input auto-token" type="${showToken ? 'text' : 'password'}" value="${MC.escape(st.token)}" readonly data-au-token>
        <button class="icon auto-btn" data-au="reveal" title="${showToken ? 'Esconder' : 'Mostrar'} token">${MC_icon(showToken ? 'eyeOff' : 'eye', 14)}</button>
        <button class="icon auto-btn" data-au="copy-token" title="Copiar token">${MC_icon('copy', 14)}</button>
        <button class="auto-btn auto-new" data-au="new-token" title="Gerar um token novo">${MC_icon('refresh', 13)} Novo token</button></div>
      <div class="panel-sub">Conectar um agente</div>
      <div class="auto-connect">
        <button class="action-btn" data-au="code" title="Copia o comando que conecta o Claude Code por HTTP (endereço, porta e token)">${MC_icon('copy', 14)} Claude Code</button>
        <button class="action-btn" data-au="config" title="Copia a configuração MCP (JSON com endereço e token) para Cursor, VS Code e outros">${MC_icon('copy', 14)} Outros agentes (JSON)</button>
        <button class="action-btn" data-au="desktop" title="Grava o maincut na configuração do Claude Desktop">${MC_icon('wand', 14)} Claude Desktop</button>
      </div>
      <p class="hint" id="autoMsg">No Claude Code, cole o comando no terminal. Outros agentes com MCP por HTTP (Cursor, VS Code…) usam a configuração copiada. O Claude Desktop é conectado por uma ponte que acompanha a porta e o token sozinha e abre o maincut se ele estiver fechado. Depois peça, por exemplo: <i>"no maincut, tire os silêncios do começo e coloque a tarja com o nome da entrevistada"</i>.</p>
      <div class="panel-sub">O que o Claude fez</div>
      <div class="auto-log" id="autoLog">${logHtml()}</div>`;
  }
  const say = (html) => { const m = document.getElementById('autoMsg'); if (m) m.innerHTML = html; };
  MC.openAutomation = async () => {
    st = await window.mc.autoStatus();
    root.innerHTML = `<div class="modal" data-auto style="width:600px"><header>Automação<button class="icon" data-au="close">${MC_icon('x', 16)}</button></header><div class="body">${body()}</div></div>`;
  };
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-au]');
    if (!b || !root.querySelector('[data-auto]')) return;
    const a = b.dataset.au;
    if (a === 'close') { root.innerHTML = ''; return; }
    if (a === 'reveal') { showToken = !showToken; render(); return; }
    if (a === 'copy-token') { await window.mc.copyText(st.token); say('<b>Token copiado.</b>'); return; }
    if (a === 'new-token') {
      st = await window.mc.autoNewToken();
      render();
      say('<b>Token novo gerado.</b> Agentes configurados com o token antigo param de funcionar até receberem o novo (copie o comando ou a configuração de novo). O Claude Desktop pega o novo sozinho.');
      return;
    }
    if (a === 'desktop') {
      if (!st.on) await turn(true);
      if (!st.on) return;
      const r = await window.mc.autoConnectDesktop();
      if (r.error) say(`<span class="warn">${MC.escape(r.error)}</span>`);
      else say(r.installed
        ? '<b>Pronto.</b> Feche o Claude Desktop (também pela bandeja, perto do relógio) e abra de novo. O maincut aparece nas ferramentas do Claude.'
        : '<b>Configuração gravada</b>, mas o Claude Desktop não parece instalado neste computador. Instale em claude.ai/download e abra: o maincut já vai estar lá.');
    }
    if (a === 'code') {
      if (!st.on) await turn(true);
      if (!st.on) return;
      await window.mc.copyText(await window.mc.autoCodeCommand());
      say('<b>Comando copiado.</b> Cole no terminal (PowerShell) e aperte Enter. Depois, no Claude Code, o maincut aparece em /mcp. Se trocar a porta ou o token, rode o comando de novo (antes, <code>claude mcp remove maincut --scope user</code>).');
    }
    if (a === 'config') {
      if (!st.on) await turn(true);
      if (!st.on) return;
      await window.mc.copyText(await window.mc.autoHttpConfig());
      say('<b>Configuração copiada</b> (JSON com endereço e token). Cole na lista de servidores MCP do seu agente.');
    }
  });
  root.addEventListener('change', async (e) => {
    if (!root.querySelector('[data-auto]') || !e.target.dataset) return;
    if (e.target.dataset.au === 'toggle') return turn(e.target.checked);
    if (e.target.dataset.au === 'port') {
      const r = await window.mc.autoSetPort(Number(e.target.value));
      st = r;
      badge();
      render();
      if (r.portError) say(`<span class="warn">${MC.escape(r.portError)}</span>`);
      else if (r.on) say(`<b>Porta trocada para ${r.port}.</b> Agentes configurados com a porta antiga precisam do endereço novo (o Claude Desktop acompanha sozinho).`);
    }
  });

  // liga sozinha na abertura se ficou ligada da última vez
  if (pref()) turn(true).catch(() => {});
})();
