(function () {
'use strict';
/**
 * maincut — legendas: palavras com tempo -> blocos de legenda, SRT e a lista de imagens
 * que a exportação usa. Funções puras, usadas pela interface e pelos testes.
 */

/**
 * Agrupa palavras ({ w, s, e } em segundos da timeline) em legendas { s, e, text }.
 * opts: maxChars (por linha), lines (1 ou 2), maxDur, minDur, gap (pausa que força um corte)
 */
function buildCues(words, opts) {
  const o = Object.assign({ maxChars: 38, lines: 2, maxDur: 6, minDur: 0.9, gap: 0.6 }, opts || {});
  const lines = Math.max(1, Math.min(2, o.lines | 0 || 1));
  const limit = o.maxChars * lines;
  const list = (words || []).filter((w) => w && String(w.w || '').trim())
    .map((w) => ({ w: String(w.w).trim().replace(/\s+/g, ' '), s: Number(w.s) || 0, e: Math.max(Number(w.e) || 0, (Number(w.s) || 0) + 0.05) }))
    .sort((a, b) => a.s - b.s);
  // 1) frases: cortes obrigatórios no fim de frase e nas pausas
  const phrases = [];
  let cur = [];
  for (const w of list) {
    if (cur.length) {
      const prev = cur[cur.length - 1];
      if (w.s - prev.e > o.gap || /[.!?…]["”»)]?$/.test(prev.w)) { phrases.push(cur); cur = []; }
    }
    cur.push(w);
  }
  if (cur.length) phrases.push(cur);
  // frases muito curtas (uma ou duas palavras) se juntam à seguinte quando cabem e não há pausa longa
  for (let i = 0; i < phrases.length - 1; i++) {
    const a = phrases[i], b = phrases[i + 1];
    const joined = a.concat(b);
    if (a.length <= 2 && b[0].s - a[a.length - 1].e < o.gap * 1.5 && fits(joined, o.maxChars, lines) && joined[joined.length - 1].e - joined[0].s <= o.maxDur) {
      phrases.splice(i, 2, joined); i--;
    }
  }
  // 2) cada frase vira uma ou mais legendas de tamanho parecido (sem palavra sobrando sozinha)
  const cues = [];
  for (const ph of phrases) {
    for (const part of splitPhrase(ph, o, lines, limit)) cues.push({ s: part[0].s, e: part[part.length - 1].e, words: part });
  }
  // tempos: duração mínima (sem invadir a próxima) e um pequeno respiro no fim
  for (let i = 0; i < cues.length; i++) {
    const c = cues[i], next = cues[i + 1];
    const limitEnd = next ? next.s : Infinity;
    c.e = Math.min(Math.max(c.e + 0.15, c.s + o.minDur), limitEnd);
    if (next && next.s - c.e < 0.25) c.e = next.s; // emenda legendas muito próximas (sem piscar)
    c.text = splitLines(c.words.map((w) => w.w).join(' '), o.maxChars, o.lines);
    c.s = round(c.s); c.e = round(c.e);
    delete c.words;
  }
  return cues;
}

const joinW = (ws) => ws.map((w) => w.w).join(' ');
/** O trecho cabe em `lines` linhas de até maxChars (sem cortar palavras)? */
function fits(ws, maxChars, lines) {
  const t = joinW(ws);
  if (t.length <= maxChars) return true;
  if (lines < 2) return false;
  let a = 0;
  for (let i = 0; i < ws.length - 1; i++) {
    a += ws[i].w.length + (i ? 1 : 0);
    if (a <= maxChars && t.length - a - 1 <= maxChars) return true;
  }
  return false;
}

/** Divide uma frase em legendas que cabem, com o menor número de partes e tamanhos parecidos. */
function splitPhrase(ws, o, lines, limit) {
  const n = ws.length;
  const best = new Array(n + 1).fill(Infinity), from = new Array(n + 1).fill(-1);
  best[0] = 0;
  for (let j = 1; j <= n; j++) {
    for (let i = j - 1; i >= 0; i--) {
      const piece = ws.slice(i, j);
      const ok = j - i === 1 || (fits(piece, o.maxChars, lines) && piece[piece.length - 1].e - piece[0].s <= o.maxDur);
      if (!ok) break; // pedaços maiores também não cabem
      const fill = Math.min(1, joinW(piece).length / limit);
      let cost = 4 + (1 - fill) * (1 - fill) * 6; // cada legenda custa: prefere menos legendas e cheias
      if (j - i === 1 && n > 1) cost += 8; // palavra sozinha
      if (j < n && /[,;:]$/.test(ws[j - 1].w)) cost -= 2.5; // corte depois de vírgula é natural
      if (j < n && /^(e|ou|mas|que|de|da|do|a|o|em|no|na|por|para|com)$/i.test(ws[j - 1].w)) cost += 2; // não termina em "de", "a"…
      if (best[i] + cost < best[j]) { best[j] = best[i] + cost; from[j] = i; }
    }
  }
  const parts = [];
  for (let j = n; j > 0; j = from[j]) parts.unshift(ws.slice(from[j], j));
  return parts;
}

/** Quebra o texto em até `lines` linhas de tamanho parecido (sem cortar palavras). */
function splitLines(text, maxChars, lines) {
  text = String(text || '').replace(/\s+/g, ' ').trim();
  if (lines < 2 || text.length <= maxChars) return text;
  const words = text.split(' ');
  let best = null;
  for (let i = 1; i < words.length; i++) {
    const a = words.slice(0, i).join(' '), b = words.slice(i).join(' ');
    // prefere linhas equilibradas, com a de cima um pouco menor, e quebra depois de vírgula
    let score = Math.abs(a.length - b.length) + (a.length > b.length ? 2 : 0) - (/[,;:]$/.test(a) ? 6 : 0)
      + (/\s(e|ou|mas|que|de|da|do|a|o|as|os|um|uma|em|no|na|por|para|com)$/i.test(a) ? 8 : 0);
    if (a.length > maxChars || b.length > maxChars) score += 1000;
    if (!best || score < best.score) best = { score, text: a + '\n' + b };
  }
  return best ? best.text : text;
}

function round(t) { return Math.round(t * 1000) / 1000; }

function srtTime(t) {
  t = Math.max(0, t);
  const ms = Math.round(t * 1000);
  const p = (n, k = 2) => String(n).padStart(k, '0');
  return `${p(Math.floor(ms / 3600000))}:${p(Math.floor(ms / 60000) % 60)}:${p(Math.floor(ms / 1000) % 60)},${p(ms % 1000, 3)}`;
}

/** Legendas { s, e, text } -> texto SRT. */
function toSRT(cues) {
  return cues.map((c, i) => `${i + 1}\n${srtTime(c.s)} --> ${srtTime(c.e)}\n${String(c.text).trim()}\n`).join('\n');
}

/** Texto SRT (ou WebVTT simples) -> legendas { s, e, text }. */
function parseSRT(txt) {
  const out = [];
  const t = (h, m, s, ms) => Number(h || 0) * 3600 + Number(m) * 60 + Number(s) + Number((ms || '0').padEnd(3, '0')) / 1000;
  const blocks = String(txt || '').replace(/^﻿/, '').replace(/\r/g, '').split(/\n\s*\n/);
  for (const b of blocks) {
    const lines = b.split('\n');
    const i = lines.findIndex((l) => l.includes('-->'));
    if (i < 0) continue;
    const m = /(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})\s*-->\s*(?:(\d+):)?(\d{1,2}):(\d{2})[,.](\d{1,3})/.exec(lines[i]);
    if (!m) continue;
    const text = lines.slice(i + 1).join('\n').replace(/<[^>]+>/g, '').trim();
    if (!text) continue;
    out.push({ s: round(t(m[1], m[2], m[3], m[4])), e: round(t(m[5], m[6], m[7], m[8])), text });
  }
  return out.sort((a, b) => a.s - b.s);
}

/**
 * Lista do concat demuxer do FFmpeg com as legendas de uma trilha: cada legenda é um PNG
 * do tamanho do quadro e os intervalos usam um PNG transparente. Assim a trilha inteira
 * entra na exportação como um único vídeo, em vez de um arquivo por legenda.
 * items: [{ file, start, length }] já em ordem; blank: PNG transparente; total: duração.
 */
function concatList(items, blank, total) {
  const q = (f) => "'" + String(f).replace(/\\/g, '/').replace(/'/g, "'\\''") + "'";
  const lines = ['ffconcat version 1.0'];
  let t = 0;
  const add = (file, d) => { if (d <= 0.0005) return; lines.push('file ' + q(file), 'duration ' + d.toFixed(3)); };
  for (const it of items) {
    const s = Math.max(t, it.start), e = Math.min(total, it.start + it.length);
    if (e <= s) continue;
    add(blank, s - t);
    add(it.file, e - s);
    t = e;
  }
  add(blank, Math.max(0.05, total - t + 0.5));
  lines.push('file ' + q(blank)); // o último arquivo precisa aparecer de novo para valer a duração
  return lines.join('\n') + '\n';
}

/** Estilo padrão das legendas (fica na trilha de legendas, vale para todas). */
function defaultStyle() {
  return {
    font: 'Montserrat', size: 58, color: '#ffffff', bold: true, italic: false,
    stroke: '#000000', strokeWidth: 4, shadow: true,
    bg: false, bgColor: '#000000', bgOpacity: 0.6,
    case: '', y: 0.86, maxChars: 38, lines: 2,
  };
}

const api = { buildCues, splitLines, toSRT, parseSRT, srtTime, concatList, defaultStyle };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCSubs = api;
})();
