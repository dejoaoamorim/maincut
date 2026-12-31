'use strict';
/** maincut — acesso ao FFmpeg/FFprobe embutidos (processo principal). */
const { spawn, execFile } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

function fixAsar(p) {
  // dentro do instalador os binários ficam em app.asar.unpacked
  return p ? p.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep) : p;
}

let FFMPEG = process.env.MAINCUT_FFMPEG;
let FFPROBE = process.env.MAINCUT_FFPROBE;
try { if (!FFMPEG) FFMPEG = fixAsar(require('ffmpeg-static')); } catch (_) { /* usa o do sistema */ }
try { if (!FFPROBE) FFPROBE = fixAsar(require('ffprobe-static').path); } catch (_) { /* usa o do sistema */ }
FFMPEG = FFMPEG || 'ffmpeg';
FFPROBE = FFPROBE || 'ffprobe';

/**
 * FFmpeg mínimo só com o gravador H.264 da NVIDIA, para drivers antigos (471.41 em diante). O FFmpeg
 * acima exige o driver 531.61, que não existe para placas Kepler (GT 740…). Ver native/nvenc-antigo.
 */
const NVENC_OLD = process.env.MAINCUT_NVENC_OLD || (process.platform === 'win32'
  && [process.resourcesPath && path.join(process.resourcesPath, 'nvenc-antigo'), path.join(__dirname, '..', 'bin', 'nvenc-antigo')]
    .filter(Boolean).map((d) => path.join(d, 'maincut-nvenc-antigo.exe')).find((f) => fs.existsSync(f))) || null;

const WORK_DIR = path.join(os.tmpdir(), 'maincut');
fs.mkdirSync(WORK_DIR, { recursive: true });

function run(bin, args, { timeout = 0 } = {}) {
  return new Promise((resolve, reject) => {
    execFile(bin, args, { maxBuffer: 64 * 1024 * 1024, timeout, windowsHide: true }, (err, stdout, stderr) => {
      if (err) { err.stderr = String(stderr || ''); return reject(err); }
      resolve({ stdout: String(stdout), stderr: String(stderr) });
    });
  });
}

const IMAGE_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.bmp', '.gif', '.tif', '.tiff']);

/** Lê duração, dimensões, rotação e presença de áudio de um arquivo. */
async function probe(file) {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', file]);
  const info = JSON.parse(stdout);
  const streams = info.streams || [];
  const v = streams.find((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic));
  const a = streams.find((s) => s.codec_type === 'audio');
  const ext = path.extname(file).toLowerCase();
  let type = v ? 'video' : a ? 'audio' : null;
  if (v && (IMAGE_EXT.has(ext) || (v.codec_name && /^(png|mjpeg|webp|bmp|tiff)$/.test(v.codec_name) && !(Number(info.format?.duration) > 0.5)))) type = 'image';
  if (!type) throw new Error('Formato de arquivo não reconhecido.');

  let width = v ? v.width : 0, height = v ? v.height : 0;
  let rotation = 0;
  if (v) {
    if (v.tags && v.tags.rotate) rotation = Number(v.tags.rotate);
    for (const sd of v.side_data_list || []) if (sd.rotation != null) rotation = Number(sd.rotation);
    if (Math.abs(rotation) % 180 === 90) [width, height] = [height, width];
  }
  let fps = 30;
  if (v && v.avg_frame_rate && v.avg_frame_rate !== '0/0') {
    const [n, d] = v.avg_frame_rate.split('/').map(Number);
    if (n && d) fps = n / d;
  }
  const duration = Number(info.format && info.format.duration) || Number(v && v.duration) || Number(a && a.duration) || 0;
  // dados para decidir se a prévia precisa de proxy (engine/proxy.js)
  let bitDepth = 8;
  if (v) {
    const raw = Number(v.bits_per_raw_sample);
    const m = /p0?(1[0-6])(?:le|be)?$/.exec(v.pix_fmt || ''); // yuv420p10le, p010le, gbrp12le
    if (raw > 8) bitDepth = raw; else if (m) bitDepth = Number(m[1]);
  }
  return {
    type,
    duration: type === 'image' ? 0 : duration,
    width, height, fps,
    hasAudio: !!a,
    codec: v ? v.codec_name || '' : '',
    bitDepth,
    color: v ? { space: v.color_space, primaries: v.color_primaries, transfer: v.color_transfer } : null,
    bitRate: Number(v && v.bit_rate) || Number(info.format && info.format.bit_rate) || 0,
  };
}

function hashName(file, suffix) {
  const crypto = require('crypto');
  let st = '';
  try { const s = fs.statSync(file); st = s.size + ':' + s.mtimeMs; } catch (_) {}
  return crypto.createHash('md5').update(file + st + suffix).digest('hex').slice(0, 16);
}

/**
 * Grade de miniaturas para a timeline: quadros tirados a intervalos iguais, no formato certo
 * do vídeo (sem esticar), em `cols` colunas. A timeline repete quadros lado a lado.
 */
function stripCount(duration) {
  // um quadro a cada ~2 s, entre 12 e 240 quadros
  return Math.max(12, Math.min(240, Math.ceil((duration || 0) / 2)));
}
async function thumbStrip(file, duration, count = stripCount(duration)) {
  const cols = Math.min(count, 12);
  const rows = Math.ceil(count / cols);
  const out = path.join(WORK_DIR, hashName(file, `gridk${count}x${cols}`) + '.jpg');
  if (!fs.existsSync(out)) {
    // só os quadros-chave são decodificados: num vídeo longo isso é 10 a 30 vezes mais rápido
    // que decodificar tudo, e para miniaturas a cada ~2 s a diferença não aparece. O tpad repete
    // o último quadro-chave até o fim, para a grade fechar mesmo com quadros-chave espaçados.
    const pad = `tpad=stop_mode=clone:stop_duration=${Math.max(1, Math.ceil(duration || 0))},`;
    const fpsExpr = duration > 0 ? `fps=${(count / duration).toFixed(6)},` : '';
    await run(FFMPEG, ['-hide_banner', '-y', '-skip_frame', 'nokey', '-i', file, '-an', '-sn', '-vf', `scale=-2:90,${pad}${fpsExpr}tile=${cols}x${rows}`, '-frames:v', '1', '-q:v', '5', out], { timeout: 300000 });
  }
  return { path: out, count, cols, rows };
}

/**
 * Picos do áudio para desenhar as barras: um valor 0..1 (amostra mais alta, sem ganho) para
 * cada 1/rate segundo. Fica em cache em disco (Float32).
 */
const PEAK_RATE = 50;
async function peaks(file) {
  const out = path.join(WORK_DIR, hashName(file, 'peaks' + PEAK_RATE) + '.f32');
  if (fs.existsSync(out)) {
    const b = fs.readFileSync(out);
    return { rate: PEAK_RATE, data: new Float32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength - (b.byteLength % 4))) };
  }
  const SR = 22050;
  const per = SR / PEAK_RATE; // amostras por pico
  const vals = [];
  await new Promise((resolve, reject) => {
    const child = spawn(FFMPEG, ['-hide_banner', '-v', 'error', '-i', file, '-vn', '-sn', '-ac', '1', '-ar', String(SR), '-f', 's16le', '-acodec', 'pcm_s16le', 'pipe:1'], { windowsHide: true });
    let n = 0, max = 0, carry = null;
    child.stdout.on('data', (chunk) => {
      let buf = chunk;
      if (carry) { buf = Buffer.concat([carry, chunk]); carry = null; }
      const len = buf.length - (buf.length % 2);
      if (len < buf.length) carry = buf.subarray(len);
      for (let i = 0; i < len; i += 2) {
        const v = Math.abs(buf.readInt16LE(i));
        if (v > max) max = v;
        if (++n >= per) { vals.push(max / 32767); n = 0; max = 0; }
      }
    });
    child.on('error', reject);
    child.on('close', (code) => {
      if (n > 0) vals.push(max / 32767);
      if (code === 0 || vals.length) resolve(); else reject(new Error('ffmpeg ' + code));
    });
  });
  const data = Float32Array.from(vals);
  try { fs.writeFileSync(out, Buffer.from(data.buffer)); } catch (_) { /* sem cache */ }
  return { rate: PEAK_RATE, data };
}

/** Imagem da forma de onda de um áudio. */
async function waveform(file) {
  const out = path.join(WORK_DIR, hashName(file, 'wave') + '.png');
  if (fs.existsSync(out)) return out;
  await run(FFMPEG, ['-hide_banner', '-y', '-i', file, '-filter_complex', 'aformat=channel_layouts=mono,showwavespic=s=1600x80:colors=0x5B9BFF:scale=sqrt', '-frames:v', '1', out], { timeout: 120000 });
  return out;
}

/** Descobre quais codificadores de placa de vídeo funcionam neste computador (2 s em Full HD, com as opções da exportação). */
let encoderCache = null;
async function detectEncoders() {
  if (encoderCache) return encoderCache;
  const { videoEncoderArgs } = require('./exportBuilder');
  const found = ['libx264'];
  const works = (bin, enc) => run(bin, ['-hide_banner', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1920x1080:r=30:d=2', ...videoEncoderArgs(enc, 'alta'), '-pix_fmt', 'yuv420p', '-f', 'null', '-'], { timeout: 15000 });
  for (const enc of ['h264_nvenc', 'h264_qsv', 'h264_amf']) {
    try {
      await works(FFMPEG, enc);
      found.unshift(enc);
    } catch (_) { /* não disponível */ }
  }
  // NVIDIA que o FFmpeg recusou: tenta pelo programa para drivers antigos (as outras placas têm preferência)
  if (NVENC_OLD && !found.includes('h264_nvenc')) {
    try {
      await works(NVENC_OLD, 'h264_nvenc_old');
      found.splice(found.length - 1, 0, 'h264_nvenc_old');
    } catch (_) { /* não disponível */ }
  }
  encoderCache = found;
  return found;
}

/**
 * Executa o FFmpeg informando o progresso (0..1). Retorna um objeto com cancel().
 *
 * opts.watchdog: encerra se o FFmpeg parar de avançar. Alguns drivers de placa de vídeo nunca
 * devolvem os últimos quadros, e o FFmpeg espera por eles para sempre (a barra fica em 99%).
 * O erro sai com `stalled: true`, para quem chamou tentar de novo pelo processador.
 * opts.onFinalizing: chamado quando os quadros acabaram e o MP4 está só sendo reorganizado
 * (faststart); num disco lento isso demora, mas não é travamento.
 * opts.feed: argumentos de um FFmpeg que desenha os quadros e os entrega na entrada deste. Se ele
 * falhar no meio, o vídeo sairia cortado sem erro nenhum, então a falha dele também conta.
 */
const STALL_END_S = Number(process.env.MAINCUT_STALL_S) || 30; // parado já no fim do vídeo
const STALL_MID_S = Math.max(180, STALL_END_S); // no meio, um efeito pesado pode demorar de verdade
function runWithProgress(args, total, onProgress, { watchdog = false, onFinalizing, bin = FFMPEG, feed = null } = {}) {
  const child = spawn(bin, args, { windowsHide: true });
  const feeder = feed && spawn(FFMPEG, feed, { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
  let feedErr = '';
  const fed = !feeder ? Promise.resolve(0) : new Promise((resolve) => {
    feeder.stderr.on('data', (d) => { feedErr = (feedErr + d).slice(-100000); });
    feeder.on('error', (err) => { feedErr += err.message; child.stdin.end(); resolve(-1); });
    feeder.on('close', resolve);
    child.stdin.on('error', () => {}); // quem grava parou antes: o erro dele é o que interessa
    feeder.stdout.pipe(child.stdin);
  });
  let stderr = '';
  let buf = '';
  let stopped = null; // 'cancelled' | 'stalled'
  let finalizing = false;
  let pos = 0; // segundos já exportados
  let idle = 0; // segundos sem avançar
  const last = {};
  child.stdout.on('data', (d) => {
    buf += d.toString();
    const lines = buf.split(/\r?\n/);
    buf = lines.pop();
    for (const line of lines) {
      const kv = /^(frame|total_size|out_time_us|out_time_ms)=\s*(\d+)/.exec(line);
      if (!kv) continue;
      if (last[kv[1]] !== kv[2]) { last[kv[1]] = kv[2]; idle = 0; }
      if (kv[1].startsWith('out_time') && total > 0) {
        pos = Number(kv[2]) / 1e6;
        onProgress(Math.min(1, pos / total));
      }
    }
  });
  child.stderr.on('data', (d) => {
    stderr += d.toString();
    if (stderr.length > 200000) stderr = stderr.slice(-100000);
    if (!finalizing && /Starting second pass/.test(stderr)) {
      finalizing = true;
      if (onFinalizing) onFinalizing();
    }
  });
  let stop;
  const done = new Promise((resolve, reject) => {
    // conta os segundos em vez de comparar horários: se o computador dormir, não parece travamento
    const timer = watchdog && setInterval(() => {
      if (finalizing || stopped) return;
      const nearEnd = total > 0 && (pos / total >= 0.97 || (pos > 0 && total - pos < 3));
      if (++idle >= (nearEnd ? STALL_END_S : STALL_MID_S)) stop('stalled');
    }, 1000);
    let killTimer = null;
    const finish = (code, err) => {
      clearInterval(timer);
      clearTimeout(killTimer);
      if (feeder && (code !== 0 || stopped)) { try { feeder.kill('SIGKILL'); } catch (_) { /* já terminou */ } }
      if (code === 0 && !stopped) return resolve();
      const e = err || new Error(stopped === 'cancelled' ? 'Exportação cancelada.'
        : stopped === 'stalled' ? 'A exportação parou de avançar.' : 'O FFmpeg encontrou um erro.');
      e.details = stderr.split('\n').slice(-25).join('\n');
      e.cancelled = stopped === 'cancelled';
      e.stalled = stopped === 'stalled';
      reject(e);
    };
    stop = (why) => {
      if (stopped) return;
      stopped = why;
      try { child.kill('SIGKILL'); } catch (_) { /* já terminou */ }
      // preso dentro do driver, o processo pode demorar a morrer: não deixa a tela esperando
      killTimer = setTimeout(() => finish(null), 5000);
    };
    child.on('error', (err) => finish(null, err));
    child.on('close', async (code) => {
      if (code !== 0 || stopped) return finish(code);
      const c = await fed;
      if (c !== 0) stderr = feedErr;
      finish(c);
    });
  });
  return { done, cancel: () => stop('cancelled') };
}

/**
 * Áudio processado para a prévia: o arquivo inteiro com os efeitos de som do clipe
 * (redução de ruído, equalizador, tom, inverter), com os mesmos filtros da exportação.
 * Fica em cache; pedidos iguais aguardam o mesmo processo.
 */
const audioJobs = new Map();
async function processedAudio(file, settings, duration, onProgress) {
  const { noiseFilters, noiseLevel } = require('./exportBuilder');
  const { audioFilters } = require('./effects');
  const level = noiseLevel(settings);
  const filters = audioFilters(settings, level ? noiseFilters(level) : []);
  const voice = settings.voice === 'remove' || settings.voice === 'isolate' ? settings.voice : '';
  if (!filters.length && !voice) throw new Error('sem efeitos');
  if (voice) {
    const st = await separate(file, duration, onProgress);
    file = voice === 'remove' ? st.music : st.voice;
    if (!filters.length) return file; // só a separação
  }
  const out = path.join(WORK_DIR, hashName(file, 'fx-' + filters.join(',') + '-v3') + '.m4a');
  if (fs.existsSync(out)) return Promise.resolve(out);
  if (audioJobs.has(out)) return audioJobs.get(out);
  const tmp = out + '.part.m4a';
  const job = run(FFMPEG, ['-hide_banner', '-y', '-i', file, '-vn', '-af', ['aformat=sample_rates=48000:channel_layouts=stereo', ...filters].join(','), '-c:a', 'aac', '-b:a', '192k', tmp])
    .then(() => { fs.renameSync(tmp, out); return out; })
    .finally(() => audioJobs.delete(out));
  audioJobs.set(out, job);
  return job;
}
/** Compatível com a versão 0.1: só redução de ruído. */
const denoisePreview = (file, level) => processedAudio(file, { noise: level });

/**
 * GIF animado -> WebM (VP9) com transparência, para tocar na prévia e entrar na exportação.
 * Retorna null se o GIF tiver um quadro só (fica como imagem).
 */
async function gifToVideo(file) {
  const { stdout } = await run(FFPROBE, ['-v', 'error', '-count_packets', '-select_streams', 'v:0', '-show_entries', 'stream=nb_read_packets', '-of', 'csv=p=0', file]);
  if ((parseInt(stdout, 10) || 0) < 2) return null;
  const out = path.join(WORK_DIR, hashName(file, 'gif-v1') + '.webm');
  if (fs.existsSync(out)) return out;
  const tmp = out + '.part.webm';
  await run(FFMPEG, ['-hide_banner', '-y', '-i', file, '-c:v', 'libvpx-vp9', '-pix_fmt', 'yuva420p', '-auto-alt-ref', '0', '-b:v', '0', '-crf', '30', '-deadline', 'good', '-cpu-used', '4', '-an', tmp], { timeout: 300000 });
  fs.renameSync(tmp, out);
  return out;
}

// ---------- separação de voz e música (IA) ----------
function modelDir() {
  const cands = [
    process.env.MAINCUT_MODELS,
    process.resourcesPath && path.join(process.resourcesPath, 'models', 'spleeter'),
    path.join(__dirname, '..', 'models', 'spleeter'),
  ].filter(Boolean);
  return cands.find((d) => fs.existsSync(path.join(d, 'vocals.fp16.onnx'))) || null;
}
const sepJobs = new Map();
/**
 * Separa voz e música do arquivo (uma vez; fica em cache).
 * Resolve { voice, music } com os caminhos dos dois áudios.
 */
function separate(file, duration, onProgress) {
  const base = path.join(WORK_DIR, hashName(file, 'sep-v1'));
  const voice = base + '-voz.m4a', music = base + '-musica.m4a';
  if (fs.existsSync(voice) && fs.existsSync(music)) return Promise.resolve({ voice, music });
  if (sepJobs.has(base)) {
    const j = sepJobs.get(base);
    if (onProgress) j.listeners.push(onProgress);
    return j.promise;
  }
  const dir = modelDir();
  if (!dir) return Promise.reject(new Error('Modelo de separação de voz não encontrado na instalação.'));
  const listeners = onProgress ? [onProgress] : [];
  const { fork } = require('child_process');
  const promise = new Promise((resolve, reject) => {
    const child = fork(path.join(__dirname, 'separate-worker.js'), [file, voice, music, dir, FFMPEG], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', MAINCUT_DURATION: String(duration || 0) },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      windowsHide: true,
    });
    let err = '';
    child.stderr.on('data', (d) => { err += d.toString(); });
    child.on('message', (m) => {
      if (m.type === 'progress') listeners.forEach((f) => f(m.p));
      if (m.type === 'error') err += m.message;
    });
    child.on('exit', (code) => {
      sepJobs.delete(base);
      if (code === 0 && fs.existsSync(voice)) { listeners.forEach((f) => f(1)); resolve({ voice, music }); }
      else reject(new Error('A separação de voz falhou. ' + err.split('\n').slice(-3).join(' ')));
    });
  });
  sepJobs.set(base, { promise, listeners });
  return promise;
}
const separationReady = (file) => {
  const base = path.join(WORK_DIR, hashName(file, 'sep-v1'));
  return fs.existsSync(base + '-voz.m4a') && fs.existsSync(base + '-musica.m4a');
};

/** Salva só o áudio de um trecho de arquivo (MP3 ou WAV). */
async function extractAudio(file, inPoint, length, out, format) {
  const codec = format === 'wav' ? ['-c:a', 'pcm_s16le'] : ['-c:a', 'libmp3lame', '-q:a', '2'];
  await run(FFMPEG, ['-hide_banner', '-y', '-ss', String(inPoint || 0), '-t', String(length), '-i', file, '-vn', ...codec, out]);
  return out;
}

module.exports = { FFMPEG, FFPROBE, NVENC_OLD, WORK_DIR, hashName, probe, thumbStrip, waveform, peaks, detectEncoders, runWithProgress, extractAudio, denoisePreview, processedAudio, gifToVideo, separate, separationReady, modelDir };
