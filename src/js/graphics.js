'use strict';
/* maincut — gráficos: textos, formas, imagens dentro de grupos e grupos (GCs), com animações
   de entrada e saída. O mesmo desenho serve para a prévia e para a exportação (quadro a quadro),
   então o GC exportado é idêntico ao que aparece na tela. */
(function () {
  const REF_H = 1080;
  MC.GRAPHIC = new Set(['text', 'shape', 'group']);
  MC.isGraphic = (type) => MC.GRAPHIC.has(type);

  // ---------- animações ----------
  MC.ANIMS = {
    none: 'Nenhuma',
    fade: 'Surgir',
    slideLeft: 'Deslizar da esquerda',
    slideRight: 'Deslizar da direita',
    slideUp: 'Subir',
    slideDown: 'Descer',
    zoom: 'Zoom',
    pop: 'Pular',
    wipe: 'Revelar',
    typewriter: 'Digitação',
  };
  const easeOut = (p) => 1 - Math.pow(1 - p, 3);
  const backOut = (p) => { const c1 = 1.70158, c3 = c1 + 1; return 1 + c3 * Math.pow(p - 1, 3) + c1 * Math.pow(p - 1, 2); };

  /** Estado da animação de um item no tempo local (segundos desde o início dele). */
  function animState(item, local) {
    const st = { alpha: 1, dx: 0, dy: 0, scale: 1, reveal: 1, chars: 1 };
    const an = item.anim || {};
    const apply = (a, p) => {
      if (!a || !a.type || a.type === 'none') return;
      const e = easeOut(p);
      switch (a.type) {
        case 'fade': st.alpha *= e; break;
        case 'slideLeft': st.dx += -(1 - e) * 0.3; st.alpha *= Math.min(1, p * 3); break;
        case 'slideRight': st.dx += (1 - e) * 0.3; st.alpha *= Math.min(1, p * 3); break;
        case 'slideUp': st.dy += (1 - e) * 0.2; st.alpha *= Math.min(1, p * 3); break;
        case 'slideDown': st.dy += -(1 - e) * 0.2; st.alpha *= Math.min(1, p * 3); break;
        case 'zoom': st.scale *= 0.6 + 0.4 * e; st.alpha *= e; break;
        case 'pop': st.scale *= Math.max(0.01, backOut(p)); st.alpha *= Math.min(1, p * 4); break;
        case 'wipe': st.reveal = Math.min(st.reveal, e); break;
        case 'typewriter': st.chars = Math.min(st.chars, p); break;
      }
    };
    const len = item.length || 0;
    if (an.in && an.in.type && an.in.type !== 'none') {
      const d = Math.max(0.05, Math.min(an.in.dur || 0.5, len));
      if (local < d) apply(an.in, MC.clamp(local / d, 0, 1));
    }
    if (an.out && an.out.type && an.out.type !== 'none') {
      const d = Math.max(0.05, Math.min(an.out.dur || 0.5, len));
      const left = len - local;
      if (left < d) apply(an.out, MC.clamp(left / d, 0, 1));
    }
    return st;
  }
  MC.animState = animState;
  MC.hasAnimation = (item) => {
    const an = item.anim || {};
    const on = (a) => a && a.type && a.type !== 'none';
    if (on(an.in) || on(an.out)) return true;
    if (MCKeys.hasVisual(item)) return true;
    if (item.type === 'group') return (item.layers || []).some((l) => MC.hasAnimation(l) || l.start > 0.001 || l.start + l.length < item.length - 0.001);
    return false;
  };

  // ---------- texto ----------
  function textFont(tx, s) {
    return `${tx.italic ? 'italic ' : ''}${tx.bold ? '700' : '400'} ${Math.max(1, tx.size * s)}px "${tx.font}", "Segoe UI", "Segoe UI Emoji", sans-serif`;
  }
  /** Maiúsculas / minúsculas / primeira letra / iniciais de cada palavra. */
  MC.TEXT_CASES = [['', 'Como digitado'], ['upper', 'MAIÚSCULAS'], ['lower', 'minúsculas'], ['sentence', 'Primeira letra'], ['title', 'Iniciais Das Palavras']];
  MC.applyCase = (str, mode) => {
    str = String(str || '');
    if (mode === 'upper') return str.toLocaleUpperCase('pt-BR');
    if (mode === 'lower') return str.toLocaleLowerCase('pt-BR');
    if (mode === 'sentence') {
      // primeira letra de cada frase (início, depois de . ! ? e de quebra de linha)
      return str.toLocaleLowerCase('pt-BR').replace(/(^|[.!?]\s+|\n\s*)(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'));
    }
    if (mode === 'title') return str.toLocaleLowerCase('pt-BR').replace(/(^|[\s\-/("'“])(\p{L})/gu, (m, a, b) => a + b.toLocaleUpperCase('pt-BR'));
    return str;
  };
  /** Medidas do fundo (tarja) em pixels da referência de 1080: espaço lateral, vertical e cantos. */
  MC.textBgBox = (tx) => ({
    padX: tx.bgPadX == null ? tx.size * 0.35 : tx.bgPadX,
    padY: tx.bgPadY == null ? tx.size * 0.35 : tx.bgPadY,
    radius: tx.bgRadius == null ? tx.size * 0.18 : tx.bgRadius,
  });
  // fontes embutidas carregam sob demanda: quando chegam, a prévia é redesenhada
  const fontAsked = new Set();
  function ensureFont(tx) {
    if (!MC.EMBEDDED_FONTS.includes(tx.font)) return null;
    const spec = `${tx.italic ? 'italic ' : ''}${tx.bold ? '700' : '400'} 40px "${tx.font}"`;
    if (fontAsked.has(spec)) return null;
    fontAsked.add(spec);
    return document.fonts.load(spec).then(() => MC.redraw && MC.redraw()).catch(() => {});
  }
  /**
   * Quebra cada parágrafo em linhas que cabem em maxW (pixels). Quebra entre palavras;
   * uma palavra sozinha maior que a largura é cortada por letras.
   */
  function wrapLines(c, paragraphs, maxW) {
    const out = [];
    for (const para of paragraphs) {
      const words = para.split(/ +/);
      let line = '';
      for (let word of words) {
        const tryLine = line ? line + ' ' + word : word;
        if (!line || c.measureText(tryLine).width <= maxW) {
          if (line || c.measureText(word).width <= maxW) { line = tryLine; continue; }
        } else {
          out.push(line);
          line = '';
          if (c.measureText(word).width <= maxW) { line = word; continue; }
        }
        // palavra maior que a caixa: corta por letras
        for (const ch of Array.from(word)) {
          if (line && c.measureText(line + ch).width > maxW) { out.push(line); line = ch; } else line += ch;
        }
      }
      out.push(line);
    }
    return out;
  }
  MC.wrapTextLines = wrapLines;
  function measureText(c, item, Hd) {
    const tx = item.text, s = Hd / REF_H;
    ensureFont(tx);
    c.font = textFont(tx, s);
    const bb = MC.textBgBox(tx);
    const padX = tx.bg ? bb.padX * s : 0, padY = tx.bg ? bb.padY * s : 0;
    const paragraphs = MC.applyCase(tx.content, tx.case).split('\n');
    // caixa com largura definida (alças da prévia): o texto quebra linha dentro dela
    const boxW = tx.boxW > 0 ? tx.boxW * s : 0;
    const lines = boxW ? wrapLines(c, paragraphs, Math.max(1, boxW - padX * 2)) : paragraphs;
    const lineH = tx.size * s * 1.2;
    const widths = lines.map((l) => c.measureText(l || ' ').width);
    const textH = lines.length * lineH + padY * 2;
    const h = tx.boxH > 0 ? Math.max(textH, tx.boxH * s) : textH;
    return { lines, lineH, widths, w: boxW || Math.max(...widths, 1) + padX * 2, h, pad: padX, padY, radius: bb.radius * s, s };
  }
  function roundRect(c, x, y, w, h, r) {
    r = Math.max(0, Math.min(r, w / 2, h / 2));
    c.beginPath();
    c.moveTo(x + r, y);
    c.arcTo(x + w, y, x + w, y + h, r);
    c.arcTo(x + w, y + h, x, y + h, r);
    c.arcTo(x, y + h, x, y, r);
    c.arcTo(x, y, x + w, y, r);
    c.closePath();
  }

  /** Tamanho (sem rotação/escala) de um item gráfico em pixels. */
  function itemSize(c, item, Wd, Hd) {
    if (item.type === 'text') { const m = measureText(c, item, Hd); return { w: m.w, h: m.h, m }; }
    if (item.type === 'shape') { const s = Hd / REF_H; return { w: Math.max(1, item.shape.w * s), h: Math.max(1, item.shape.h * s) }; }
    if (item.type === 'image') {
      const img = item.mediaId && imageForMedia(item.mediaId);
      const iw = img && img.naturalWidth ? img.naturalWidth : 400, ih = img && img.naturalHeight ? img.naturalHeight : 400;
      const g = MCEngine.clipGeometry(item, { width: iw, height: ih }, Wd, Hd);
      const sc = item.transform.scale || 1;
      return { w: g.w / sc, h: g.h / sc, img };
    }
    return { w: 1, h: 1 };
  }

  // imagens por mídia (logos dentro de grupos)
  const imgCache = new Map();
  function imageForMedia(mediaId) {
    const m = MC.mediaById(mediaId);
    if (!m) return null;
    let img = imgCache.get(m.path);
    if (!img) {
      img = new Image();
      img.onload = () => MC.redraw && MC.redraw();
      img.src = MC.fileUrl(m.path);
      imgCache.set(m.path, img);
    }
    return img;
  }
  /** Espera as imagens usadas por gráficos carregarem (antes de exportar). */
  MC.preloadGraphicImages = async (clips) => {
    const waits = [];
    const visit = (it) => {
      if (it.type === 'text' && it.text && MC.EMBEDDED_FONTS.includes(it.text.font)) {
        waits.push(document.fonts.load(`${it.text.italic ? 'italic ' : ''}${it.text.bold ? '700' : '400'} 40px "${it.text.font}"`).catch(() => {}));
      }
      if (it.type === 'image' && it.mediaId) { const img = imageForMedia(it.mediaId); if (img && !img.complete) waits.push(img.decode().catch(() => {})); }
      (it.layers || []).forEach(visit);
    };
    clips.forEach(visit);
    await Promise.all(waits);
  };

  /** Desenha o conteúdo de um item centrado em (0,0), já com a revelação da animação. */
  function drawItemBody(c, item, Wd, Hd, size, st) {
    const left = -size.w / 2, top = -size.h / 2;
    if (st.reveal < 1) {
      c.beginPath();
      c.rect(left, top - Hd, size.w * st.reveal, size.h + Hd * 2);
      c.clip();
    }
    if (item.type === 'shape') {
      const sh = item.shape, s = Hd / REF_H;
      c.fillStyle = sh.color || '#004aad';
      if (sh.kind === 'circle') { c.beginPath(); c.ellipse(0, 0, size.w / 2, size.h / 2, 0, 0, Math.PI * 2); c.fill(); }
      else if (sh.kind === 'line') { c.fillRect(left, -Math.max(1, size.h) / 2, size.w, Math.max(1, size.h)); }
      else { roundRect(c, left, top, size.w, size.h, (sh.radius || 0) * s); c.fill(); }
      if (sh.borderWidth > 0 && sh.kind !== 'line') {
        c.lineWidth = sh.borderWidth * s;
        c.strokeStyle = sh.borderColor || '#ffffff';
        if (sh.kind === 'circle') { c.beginPath(); c.ellipse(0, 0, size.w / 2, size.h / 2, 0, 0, Math.PI * 2); c.stroke(); }
        else { roundRect(c, left, top, size.w, size.h, (sh.radius || 0) * s); c.stroke(); }
      }
      return;
    }
    if (item.type === 'image') {
      const img = size.img;
      if (img && img.complete && img.naturalWidth) {
        c.save();
        c.scale(item.transform.flipH ? -1 : 1, item.transform.flipV ? -1 : 1);
        c.drawImage(img, left, top, size.w, size.h);
        c.restore();
      }
      return;
    }
    // texto
    const tx = item.text, m = size.m;
    if (tx.bg) {
      c.save();
      c.globalAlpha *= tx.bgOpacity == null ? 1 : tx.bgOpacity;
      c.fillStyle = tx.bgColor;
      roundRect(c, left, top, m.w, m.h, m.radius);
      c.fill();
      c.restore();
    }
    c.font = textFont(tx, m.s);
    c.textBaseline = 'middle';
    c.textAlign = tx.align;
    c.lineJoin = 'round';
    const ax = tx.align === 'left' ? left + m.pad : tx.align === 'right' ? left + m.w - m.pad : 0;
    // digitação: mostra só parte dos caracteres
    let budget = st.chars < 1 ? Math.floor(m.lines.join('').length * st.chars) : Infinity;
    m.lines.forEach((full, i) => {
      if (budget <= 0) return;
      const line = full.slice(0, budget);
      budget -= full.length;
      const y = top + m.padY + m.lineH * (i + 0.5);
      const shadow = () => { c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = tx.size * m.s * 0.12; c.shadowOffsetY = tx.size * m.s * 0.04; };
      // na digitação a linha é desenhada a partir da posição da linha completa (não "anda")
      let x = ax;
      if (line.length < full.length && tx.align !== 'left') {
        const fw = c.measureText(full).width, lw = c.measureText(line).width;
        x = tx.align === 'center' ? ax - fw / 2 + lw / 2 : ax - fw + lw;
      }
      if (tx.strokeWidth > 0) {
        c.save(); c.strokeStyle = tx.stroke; c.lineWidth = tx.strokeWidth * m.s * 2;
        if (tx.shadow) shadow();
        c.strokeText(line, x, y); c.restore();
      }
      c.save();
      if (tx.shadow && !(tx.strokeWidth > 0)) shadow();
      c.fillStyle = tx.color;
      c.fillText(line, x, y);
      c.restore();
    });
  }

  /**
   * Desenha um item (texto, forma ou imagem) no tempo local. Retorna a caixa na tela
   * { cx, cy, w, h, rad } para seleção.
   */
  /** Deslocamento do centro quando o texto está ancorado pela esquerda ou pela direita. */
  function anchorShift(item, w, rad) {
    const a = item.text && item.text.anchor;
    const k = a === 'left' ? 0.5 : a === 'right' ? -0.5 : 0;
    return { x: Math.cos(rad) * w * k, y: Math.sin(rad) * w * k };
  }

  function drawItem(c, item, Wd, Hd, local) {
    const tr = item.transform;
    const st = animState(item, local);
    const size = itemSize(c, item, Wd, Hd);
    const sc = (tr.scale || 1) * st.scale;
    const rad = ((tr.rotation || 0) * Math.PI) / 180;
    const sh = anchorShift(item, size.w * sc, rad);
    const cx = (tr.x + st.dx) * Wd + sh.x, cy = (tr.y + st.dy) * Hd + sh.y;
    if (st.alpha > 0.001) {
      c.save();
      c.globalAlpha *= (item.opacity == null ? 1 : item.opacity) * st.alpha;
      c.translate(cx, cy);
      c.rotate(rad);
      c.scale(sc, sc);
      drawItemBody(c, item, Wd, Hd, size, st);
      c.restore();
    }
    const sb = anchorShift(item, size.w * (tr.scale || 1), rad);
    return { cx: tr.x * Wd + sb.x, cy: tr.y * Hd + sb.y, w: size.w * (tr.scale || 1), h: size.h * (tr.scale || 1), rad };
  }

  /** Caixa (sem animação) de um item, para clicar e arrastar. */
  MC.graphicBox = (c, item, Wd, Hd) => {
    const tr = item.transform, size = itemSize(c, item, Wd, Hd);
    const rad = ((tr.rotation || 0) * Math.PI) / 180;
    const sb = anchorShift(item, size.w * (tr.scale || 1), rad);
    return { cx: tr.x * Wd + sb.x, cy: tr.y * Hd + sb.y, w: size.w * (tr.scale || 1), h: size.h * (tr.scale || 1), rad };
  };

  // ---------- grupos ----------
  /** Aplica a transformação do grupo: as camadas usam coordenadas como se o grupo estivesse no centro. */
  /**
   * Moldura do GC: um GC feito para um formato (group.design, ex. 1920x1080) é desenhado numa
   * moldura desse formato, encaixada na tela atual. A moldura mantém a posição relativa do
   * conteúdo: uma tarja no terço de baixo continua embaixo; um selo no canto continua no canto.
   * Mesmo formato (ou GC antigo, sem design): a moldura é a própria tela.
   */
  const measureCtx = document.createElement('canvas').getContext('2d');
  const FIT_MARGIN = 0.06;
  function groupFrame(group, Wd, Hd) {
    const d = group.design;
    if (!d || !d.w || !d.h || group.fit === 'off') return { ox: 0, oy: 0, w: Wd, h: Hd };
    const da = d.w / d.h, ca = Wd / Hd;
    if (Math.abs(ca - da) / da < 0.02) return { ox: 0, oy: 0, w: Wd, h: Hd };
    // caixa do conteúdo no formato original (0..1), medida uma vez por versão das camadas
    if (!Object.prototype.hasOwnProperty.call(group, '__fit')) Object.defineProperty(group, '__fit', { value: {}, enumerable: false, writable: true });
    const cache = group.__fit;
    const key = d.w + 'x' + d.h + '|' + JSON.stringify((group.layers || []).map((l) => [l.transform, l.text, l.shape, l.mediaId]));
    if (cache.key !== key) {
      let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
      for (const l of group.layers || []) {
        const b = MC.graphicBox(measureCtx, l, d.w, d.h);
        const cs = Math.abs(Math.cos(b.rad)), sn = Math.abs(Math.sin(b.rad));
        const hw = (b.w * cs + b.h * sn) / 2, hh = (b.w * sn + b.h * cs) / 2;
        x0 = Math.min(x0, b.cx - hw); x1 = Math.max(x1, b.cx + hw); y0 = Math.min(y0, b.cy - hh); y1 = Math.max(y1, b.cy + hh);
      }
      if (!isFinite(x0)) { x0 = 0; x1 = d.w; y0 = 0; y1 = d.h; }
      Object.assign(cache, { key, x0: x0 / d.w, x1: x1 / d.w, y0: y0 / d.h, y1: y1 / d.h });
    }
    const { x0, x1, y0, y1 } = cache;
    const cwn = Math.max(1e-3, x1 - x0), chn = Math.max(1e-3, y1 - y0);
    // maior tamanho que cabe dentro das margens, nunca maior que o GC sem ajuste (altura da tela)
    const m = FIT_MARGIN;
    const sc = Math.min(1, ((1 - 2 * m) * Wd) / (cwn * Hd * da), (1 - 2 * m) / chn);
    const h = sc * Hd, w = h * da;
    const cw = cwn * w, ch = chn * h;
    // mesma região da tela: o centro do conteúdo fica na mesma fração, sem passar das margens
    const fx = (x0 + x1) / 2, fy = (y0 + y1) / 2;
    const left = Math.min(Math.max(fx * Wd - cw / 2, m * Wd), Wd - m * Wd - cw);
    const top = Math.min(Math.max(fy * Hd - ch / 2, m * Hd), Hd - m * Hd - ch);
    return { ox: left - x0 * w, oy: top - y0 * h, w, h };
  }
  MC.groupFrame = groupFrame;

  function groupMatrix(group, Wd, Hd, st) {
    const tr = group.transform;
    const s = (tr.scale || 1) * (st ? st.scale : 1);
    return {
      tx: (tr.x + (st ? st.dx : 0)) * Wd, ty: (tr.y + (st ? st.dy : 0)) * Hd,
      s, rad: ((tr.rotation || 0) * Math.PI) / 180,
    };
  }
  /** Ponto em coordenadas do grupo (pixels) -> tela. */
  function groupToCanvas(gm, x, y, Wd, Hd) {
    const dx = (x - Wd / 2) * gm.s, dy = (y - Hd / 2) * gm.s;
    const c = Math.cos(gm.rad), s = Math.sin(gm.rad);
    return { x: gm.tx + dx * c - dy * s, y: gm.ty + dx * s + dy * c };
  }
  MC.groupMatrix = groupMatrix;
  MC.groupToCanvas = groupToCanvas;

  /** Caixa de uma camada do grupo já na tela (para seleção ao editar o grupo). */
  MC.layerBox = (c, group, layer, Wd, Hd) => {
    const gm = groupMatrix(group, Wd, Hd);
    const F = groupFrame(group, Wd, Hd);
    const b = MC.graphicBox(c, layer, F.w, F.h);
    const p = groupToCanvas(gm, b.cx + F.ox, b.cy + F.oy, Wd, Hd);
    return { cx: p.x, cy: p.y, w: b.w * gm.s, h: b.h * gm.s, rad: b.rad + gm.rad };
  };

  /** Caixa que envolve todas as camadas (sem animação), já na tela. */
  function groupBox(c, group, Wd, Hd) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const F = groupFrame(group, Wd, Hd);
    for (const l of group.layers || []) {
      const b0 = MC.graphicBox(c, l, F.w, F.h);
      const b = { ...b0, cx: b0.cx + F.ox, cy: b0.cy + F.oy };
      const cs = Math.abs(Math.cos(b.rad)), sn = Math.abs(Math.sin(b.rad));
      const hw = (b.w * cs + b.h * sn) / 2, hh = (b.w * sn + b.h * cs) / 2;
      x0 = Math.min(x0, b.cx - hw); x1 = Math.max(x1, b.cx + hw); y0 = Math.min(y0, b.cy - hh); y1 = Math.max(y1, b.cy + hh);
    }
    if (!isFinite(x0)) { x0 = Wd * 0.4; x1 = Wd * 0.6; y0 = Hd * 0.4; y1 = Hd * 0.6; }
    const gm = groupMatrix(group, Wd, Hd);
    const p = groupToCanvas(gm, (x0 + x1) / 2, (y0 + y1) / 2, Wd, Hd);
    return { cx: p.x, cy: p.y, w: (x1 - x0) * gm.s, h: (y1 - y0) * gm.s, rad: gm.rad };
  }

  function drawGroup(c, group, Wd, Hd, local) {
    const st = animState(group, local);
    const gm = groupMatrix(group, Wd, Hd, st);
    if (st.alpha > 0.001) {
      c.save();
      c.globalAlpha *= (group.opacity == null ? 1 : group.opacity) * st.alpha;
      if (st.reveal < 1) {
        const b = groupBox(c, group, Wd, Hd);
        c.beginPath(); c.rect(b.cx - b.w / 2, 0, b.w * st.reveal, Hd); c.clip();
      }
      c.translate(gm.tx, gm.ty);
      c.rotate(gm.rad);
      c.scale(gm.s, gm.s);
      const F = groupFrame(group, Wd, Hd);
      c.translate(-Wd / 2 + F.ox, -Hd / 2 + F.oy);
      for (const layer of group.layers || []) {
        const ll = local - (layer.start || 0);
        if (ll < 0 || ll >= layer.length) continue;
        drawItem(c, layer, F.w, F.h, ll);
      }
      c.restore();
    }
    return groupBox(c, group, Wd, Hd);
  }

  /** Desenha qualquer clipe gráfico no tempo local; devolve a caixa na tela. */
  MC.drawGraphic = (c, clip, Wd, Hd, local) => {
    clip = MCKeys.effective(clip, local); // keyframes de posição, escala e opacidade
    if (clip.type === 'group') return drawGroup(c, clip, Wd, Hd, local);
    return drawItem(c, clip, Wd, Hd, local);
  };
  MC.graphicClipBox = (c, clip, Wd, Hd) => (clip.type === 'group' ? groupBox(c, clip, Wd, Hd) : MC.graphicBox(c, clip, Wd, Hd));

  // compatibilidade com o código da 0.1/0.2
  MC.drawText = (c, clip, Wd, Hd) => MC.drawGraphic(c, clip, Wd, Hd, (clip.length || 1) / 2);

  /**
   * Quadros para a exportação. Sem animação: um único PNG.
   * Com animação: um PNG por quadro (quadros iguais são repetidos sem redesenhar).
   */
  MC.renderGraphicFrames = async (clip, Wd, Hd, fps, onProgress) => {
    const off = document.createElement('canvas');
    off.width = Wd; off.height = Hd;
    const c = off.getContext('2d');
    const n = Math.max(1, Math.ceil(clip.length * fps));
    // exportação de um trecho: desenha o clipe inteiro, mas só os quadros que aparecem
    const from = clip.cut ? clip.cut.from : 0;
    if (clip.cut) clip = { ...clip, length: clip.cut.length };
    if (!MC.hasAnimation(clip)) {
      MC.drawGraphic(c, clip, Wd, Hd, clip.length / 2);
      return off.toDataURL('image/png');
    }
    const frames = [];
    let lastKey = null, lastUrl = null;
    for (let i = 0; i < n; i++) {
      const t = from + i / fps;
      // chave: quadros fora das animações são iguais entre si
      const key = frameKey(clip, t);
      if (key !== null && key === lastKey) { frames.push(lastUrl); continue; }
      c.clearRect(0, 0, Wd, Hd);
      MC.drawGraphic(c, clip, Wd, Hd, t);
      lastUrl = off.toDataURL('image/png');
      lastKey = key;
      frames.push(lastUrl);
      if (onProgress && i % 10 === 0) { onProgress(i / n); await new Promise((r) => setTimeout(r, 0)); }
    }
    return frames;
  };
  /** Identifica quadros "parados" (nenhuma animação acontecendo) para reaproveitar o desenho. */
  function frameKey(clip, t) {
    const busy = (item, local) => {
      if (local < 0 || local >= item.length) return 'off';
      const an = item.anim || {};
      const din = an.in && an.in.type && an.in.type !== 'none' ? Math.max(0.05, an.in.dur || 0.5) : 0;
      const dout = an.out && an.out.type && an.out.type !== 'none' ? Math.max(0.05, an.out.dur || 0.5) : 0;
      if (local < din || item.length - local < dout) return null;
      return 'on';
    };
    const parts = [busy(clip, t)];
    // com keyframes, o quadro depende dos valores do instante
    if (MCKeys.hasVisual(clip)) { const e = MCKeys.effective(clip, t); parts.push([e.transform.x, e.transform.y, e.transform.scale, e.opacity].map((v) => Number(v).toFixed(4)).join('/')); }
    if (clip.type === 'group') for (const l of clip.layers || []) parts.push(busy(l, t - (l.start || 0)));
    return parts.includes(null) ? null : parts.join(',');
  }

  // ---------- criação ----------
  MC.SHAPES = {
    faixa: { name: 'Faixa', shape: { kind: 'rect', w: 1100, h: 110, color: '#004aad', radius: 0 } },
    caixa: { name: 'Caixa arredondada', shape: { kind: 'rect', w: 520, h: 300, color: '#004aad', radius: 28 } },
    circulo: { name: 'Círculo', shape: { kind: 'circle', w: 200, h: 200, color: '#ffffff' } },
    linha: { name: 'Linha', shape: { kind: 'line', w: 700, h: 6, color: '#ffffff' } },
    tarja: { name: 'Tarja escura', shape: { kind: 'rect', w: 1920, h: 160, color: '#000000', radius: 0 }, opacity: 0.6 },
    selo: { name: 'Selo', shape: { kind: 'rect', w: 260, h: 70, color: '#e5484d', radius: 35 } },
  };
  MC.defaultShape = () => ({ kind: 'rect', w: 600, h: 120, color: '#004aad', radius: 0, borderWidth: 0, borderColor: '#ffffff' });
})();
