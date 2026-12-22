'use strict';
/**
 * Exportação que para de avançar: o vigia encerra um FFmpeg travado no fim (placa de vídeo que
 * não devolve os últimos quadros), não confunde com a finalização do MP4 nem com um cancelamento.
 */
process.env.MAINCUT_STALL_S = '2';
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const ff = require('../engine/ffmpeg');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-stall-'));
const fake = path.join(dir, 'ffmpeg-falso.js');
fs.writeFileSync(fake, `
const mode = process.argv[2];
const p = (us, frame) => console.log('frame=' + frame + '\\nout_time_us=' + us + '\\nprogress=continue');
p(5000000, 150); p(9900000, 297);
if (mode === 'trava') setInterval(() => p(9900000, 297), 300); // repete a mesma posição para sempre
if (mode === 'finaliza') { console.error('[mp4 @ 0] Starting second pass: moving the moov atom to the beginning of the file'); setTimeout(() => process.exit(0), 4000); }
if (mode === 'lento') { let n = 297; const t = setInterval(() => { p(9900000, ++n); if (n > 300) { clearInterval(t); } }, 1200); }
if (mode === 'quebra') process.exit(3);
`);
const run = async (mode, opts, after) => {
  let last = 0;
  const job = ff.runWithProgress([fake, mode], 10, (p) => { last = p; }, { bin: process.execPath, ...opts });
  if (after) after(job);
  const t0 = Date.now();
  const err = await job.done.then(() => null, (e) => e);
  return { err, last, secs: (Date.now() - t0) / 1000 };
};

(async () => {
  let finalizing = 0;
  const [stall, fin, slow, broke, cancel] = await Promise.all([
    run('trava', { watchdog: true }),
    run('finaliza', { watchdog: true, onFinalizing: () => { finalizing++; } }),
    run('lento', { watchdog: true }),
    run('quebra', { watchdog: true }),
    run('trava', {}, (job) => setTimeout(job.cancel, 3500)),
  ]);
  assert(stall.err && stall.err.stalled && !stall.err.cancelled, 'travado em 99% precisa ser encerrado');
  assert.strictEqual(stall.last, 0.99);
  assert(stall.secs < 8, 'demorou para perceber: ' + stall.secs);
  assert.strictEqual(fin.err, null, 'reorganizar o MP4 não é travamento');
  assert.strictEqual(finalizing, 1);
  assert.strictEqual(slow.err, null, 'devagar, mas avançando, não é travamento');
  assert(broke.err && !broke.err.stalled && !broke.err.cancelled, 'erro comum continua sendo erro');
  assert(cancel.err && cancel.err.cancelled && !cancel.err.stalled, 'sem vigia só para no cancelamento');
  assert(cancel.secs > 3, 'sem vigia não deveria encerrar sozinho');
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('exportação travada: ok');
})().catch((e) => { console.error(e); process.exit(1); });
