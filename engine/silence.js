'use strict';
/** maincut — acha trechos de silêncio num arquivo (filtro silencedetect do FFmpeg). */
const { spawn } = require('child_process');

/**
 * @returns {Promise<Array<{ start: number, end: number }>>} em segundos a partir de `from`
 */
function findSilences(ffmpeg, file, { from = 0, dur = 0, thresholdDb = -35, minDuration = 0.6 } = {}) {
  return new Promise((resolve, reject) => {
    const args = ['-hide_banner', '-nostdin', '-ss', String(Math.max(0, from))];
    if (dur > 0) args.push('-t', String(dur));
    args.push('-i', file, '-vn', '-af', `silencedetect=noise=${Number(thresholdDb)}dB:d=${Number(minDuration)}`, '-f', 'null', '-');
    const p = spawn(ffmpeg, args, { windowsHide: true });
    let err = '';
    p.stderr.on('data', (d) => { err += d.toString(); });
    p.on('error', reject);
    p.on('close', () => {
      const out = [];
      let cur = null;
      for (const line of err.split('\n')) {
        const s = /silence_start:\s*(-?[\d.]+)/.exec(line);
        const e = /silence_end:\s*(-?[\d.]+)/.exec(line);
        if (s) cur = { start: Math.max(0, Number(s[1])) };
        if (e && cur) { cur.end = Number(e[1]); out.push(cur); cur = null; }
      }
      if (cur) cur.end = dur > 0 ? dur : cur.start; // silêncio até o fim
      if (cur && cur.end > cur.start) out.push(cur);
      resolve(out.map((x) => ({ start: Math.round(x.start * 1000) / 1000, end: Math.round(x.end * 1000) / 1000 })));
    });
  });
}

module.exports = { findSilences };
