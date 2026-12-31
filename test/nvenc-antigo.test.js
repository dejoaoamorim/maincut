'use strict';
/**
 * Placa NVIDIA antiga: o FFmpeg do maincut desenha os quadros e um segundo programa grava. Sem placa
 * aqui, o segundo programa é o próprio FFmpeg com o x264 no lugar do NVENC. O arquivo precisa sair
 * igual ao do processador, e uma falha de qualquer um dos dois lados precisa virar erro.
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');

const OLD = path.join(os.tmpdir(), 'placa-antiga-de-mentira');
const real = path.join(__dirname, '..', 'bin', 'nvenc-antigo', 'maincut-nvenc-antigo.exe');
process.env.MAINCUT_NVENC_OLD = OLD;
let mode = 'ok';
let calls = 0;
// troca o NVENC pelo x264 e aponta para o FFmpeg de verdade
const swap = (args) => {
  const a = args.slice(), i = a.indexOf('-c:v'), end = a.indexOf('-pix_fmt', i);
  a.splice(i, end - i, '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20');
  return a;
};
const { spawn, execFile } = cp;
cp.spawn = (bin, args, o) => {
  if (bin === OLD) {
    calls++;
    if (mode === 'placa falha') return spawn(process.execPath, ['-e', 'setTimeout(() => { console.error("sem placa"); process.exit(1); }, 200)'], o);
    if (mode === 'placa trava') return spawn(process.execPath, ['-e', 'process.stdin.resume(); console.log("frame=1\\nout_time_us=1000000"); setInterval(() => {}, 1000)'], o);
    return spawn(ff.FFMPEG, swap(args), o);
  }
  if (mode === 'desenho falha' && args.includes('nut')) { 
    // entrega 20 quadros inteiros e sai com erro, como quando um arquivo fica ilegível no meio
    const a = args.slice();
    a[a.indexOf('-frames:v') + 1] = '20';
    const c = spawn(bin, a, o), on = c.on.bind(c);
    c.on = (ev, f) => on(ev, ev === 'close' ? () => f(1) : f);
    return c;
  }
  return spawn(bin, args, o);
};
cp.execFile = (bin, args, o, cb) => (bin === OLD ? execFile(ff.FFMPEG, swap(args), o, cb) : execFile(bin, args, o, cb));
const ff = require('../engine/ffmpeg');
const { exportProject } = require('../engine/chunks');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-nvenc-'));
const F = (n) => path.join(dir, n);
const sh = (args) => cp.execFileSync(ff.FFMPEG, ['-y', '-v', 'error', ...args], { maxBuffer: 1 << 30 });

(async () => {
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=30:d=5', '-f', 'lavfi', '-i', 'sine=f=440:d=5', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', F('a.mp4')]);
  const media = [{ id: 'm1', path: F('a.mp4'), type: 'video', width: 640, height: 360, duration: 5, hasAudio: true, fps: 30 }];
  const clip = (id, start, inPoint) => ({ id, mediaId: 'm1', trackId: 'v1', type: 'video', start, length: 2, inPoint, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1 }, audio: { volume: 1 } });
  const project = {
    canvas: { w: 1920, h: 1080, bg: '#102030' }, media, tracks: [{ id: 'v1', kind: 'video' }],
    clips: [clip('c1', 0, 0), clip('c2', 2, 2.5)],
  };
  const run = (name, o = {}, how) => {
    fs.mkdirSync(F(name));
    const output = F(`${name}.${o.format || 'mp4'}`);
    const job = exportProject(project, { W: 640, H: 360, fps: 30, format: 'mp4', quality: 'alta', output, ...o }, F(name), how);
    return { job, output };
  };
  const info = (f) => JSON.parse(cp.execFileSync(ff.FFPROBE, ['-v', 'error', '-count_frames', '-print_format', 'json', '-show_streams', f]));
  const luma = (f) => sh(['-i', f, '-f', 'rawvideo', '-pix_fmt', 'gray', '-s', '160x90', '-']);

  // a detecção acha a placa antiga e a deixa logo antes do processador
  const found = await ff.detectEncoders();
  if (!found.includes('h264_nvenc')) assert.deepStrictEqual(found.slice(-2), ['h264_nvenc_old', 'libx264']);

  for (const [format, fps] of [['mp4', 30], ['mov', 25]]) {
    const cpu = run(`cpu-${format}`, { encoder: 'libx264', format, fps });
    await cpu.job.done;
    const old = run(`placa-${format}`, { encoder: 'h264_nvenc_old', format, fps });
    calls = 0;
    await old.job.done.catch((e) => { console.error(e.details); throw e; });
    assert(calls > 0, 'não usou o programa da placa antiga');
    const [a, b] = [info(cpu.output), info(old.output)].map((i) => i.streams.find((s) => s.codec_type === 'video'));
    assert.strictEqual(Number(b.nb_read_frames), 4 * fps);
    for (const k of ['width', 'height', 'pix_fmt', 'r_frame_rate', 'sample_aspect_ratio', 'color_range', 'color_space', 'color_primaries', 'color_transfer', 'field_order']) assert.strictEqual(b[k], a[k], k);
    assert(info(old.output).streams.some((s) => s.codec_type === 'audio'), 'ficou sem som');
    const [x, y] = [luma(cpu.output), luma(old.output)];
    assert.strictEqual(x.length, y.length);
    let d = 0;
    for (let i = 0; i < x.length; i++) d += Math.abs(x[i] - y[i]);
    assert(d / x.length < 1.5, 'imagem diferente: ' + d / x.length);
  }

  // o MP3 e o WebM não passam pela placa
  calls = 0;
  await run('som', { encoder: 'h264_nvenc_old', format: 'mp3' }).job.done;
  await run('web', { encoder: 'h264_nvenc_old', format: 'webm' }).job.done;
  assert.strictEqual(calls, 0);

  // falhas: a placa, quem desenha os quadros (o vídeo sairia cortado) e o cancelamento
  const fail = (name, m, after) => { mode = m; const r = run(name, { encoder: 'h264_nvenc_old' }); if (after) after(r.job); return r.job.done.then(() => null, (e) => e); };
  let e = await fail('f1', 'placa falha');
  assert(e && !e.stalled && !e.cancelled && /sem placa/.test(e.details), 'falha da placa');
  e = await fail('f2', 'desenho falha');
  assert(e && !e.stalled && !e.cancelled, 'falha de quem desenha precisa virar erro');
  const t0 = Date.now();
  e = await fail('f3', 'placa trava', (job) => setTimeout(job.cancel, 1000));
  assert(e && e.cancelled && Date.now() - t0 < 5000, 'cancelar');

  // o programa de verdade (só existe depois de compilado, e só roda no Windows)
  if (process.platform === 'win32' && fs.existsSync(real)) {
    const sx = (args, input) => cp.execFileSync(real, ['-hide_banner', '-v', 'error', ...args], { input, maxBuffer: 1 << 30 });
    assert(/h264_nvenc/.test(sx(['-encoders'])), 'sem o gravador da NVIDIA');
    const nut = sh(['-f', 'lavfi', '-i', 'testsrc2=s=320x180:r=30:d=1', '-pix_fmt', 'yuv420p', '-c:v', 'rawvideo', '-f', 'nut', '-']);
    assert(sx(['-f', 'nut', '-i', 'pipe:0', '-c:v', 'copy', '-f', 'nut', 'pipe:1'], nut).length > 30 * 320 * 180, 'não recebeu os quadros');
    console.log('programa para placas antigas: abre e recebe os quadros');
  }
  fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  console.log('placa NVIDIA antiga: ok');
})().catch((e) => { console.error(e); process.exit(1); });
