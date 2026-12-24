'use strict';
/**
 * maincut — grava um pedaço de vídeo com a velocidade já mudada e o movimento suavizado.
 * Roda em processos à parte (vários ao mesmo tempo, um por pedaço; ver smooth.js). O FFmpeg abre e
 * grava o vídeo; aqui cada quadro novo é calculado a partir dos quadros do arquivo.
 *
 * Pedido (mensagem do processo pai):
 *   { ffmpeg, input: [args], filter, encode: [args], W, H, alpha, mode, first, x0, step, frames, total, slow, low }
 *   first: número, no arquivo, do primeiro quadro que chega; o quadro novo j fica na posição x0 + j * step (em quadros)
 * Mensagens: { type:'progress', n } · { type:'done', n } (n = quadros gravados) · { type:'error', message }
 */
const { spawn } = require('child_process');
const os = require('os');
const { createInterpolator } = require('./flow');

/**
 * Quadros que formam o quadro novo na posição x: [{ at, w }], com `at` em quadros do arquivo.
 * step: quadros do arquivo por quadro novo; slow: o clipe está em câmera lenta.
 */
function recipe(mode, x, step, slow) {
  const near = Math.round(x);
  if (Math.abs(x - near) < 0.02) x = near;
  if (mode === 'flow') {
    if (slow || step <= 1) return [{ at: x, w: 1 }];
    // acelerado: rastro de movimento como o de uma câmera (obturador aberto por meio quadro)
    const n = Math.max(4, Math.ceil(step));
    return Array.from({ length: n }, (_, k) => ({ at: x + (k * step) / 2 / n, w: 1 / n }));
  }
  const i = Math.floor(x);
  if (step <= 1) return x === i ? [{ at: i, w: 1 }] : [{ at: i, w: i + 1 - x }, { at: i + 1, w: x - i }];
  // mais quadros do que cabem: média de todos os que passam durante o quadro novo
  const out = [];
  for (let k = i; k < x + step - 1e-6; k++) {
    const w = (Math.min(k + 1, x + step) - Math.max(k, x)) / step;
    if (w > 0.01) out.push({ at: k, w });
  }
  return out;
}

/** Monta um quadro novo. get(i): quadro i do arquivo, ou undefined depois do fim. */
function compose(it, get, parts, mode) {
  let list = [];
  for (const { at, w } of parts) {
    const i = Math.floor(at), a = get(i);
    if (a) list.push({ i, t: at - i, w, a });
  }
  if (!list.length) return null;
  // corte de cena no meio: fica só com o lado que pesa mais, para não misturar duas cenas
  for (let k = 1; k < list.length; k++) {
    if (list[k].i === list[k - 1].i || !it.isCut(list[k - 1].a, list[k].a)) continue;
    const before = list.slice(0, k), after = list.slice(k), sum = (l) => l.reduce((s, p) => s + p.w, 0);
    if (sum(before) >= sum(after)) { list = before; break; }
    list = after; k = 0;
  }
  const total = list.reduce((s, p) => s + p.w, 0);
  const frames = list.map(({ i, t, a }) => {
    if (mode !== 'flow' || t < 0.02) return a;
    const b = get(i + 1);
    return !b || it.isCut(a, b) ? a : it.between(a, b, t);
  });
  return it.average(frames, list.map((p) => p.w / total));
}

async function run(job, onProgress, children) {
  const { W, H, alpha } = job;
  const ySize = W * H, cSize = ((W + 1) >> 1) * ((H + 1) >> 1), size = ySize + 2 * cSize + (alpha ? ySize : 0);
  const pix = alpha ? 'yuva420p' : 'yuv420p';
  const start = (args, stdio) => {
    const p = spawn(job.ffmpeg, ['-hide_banner', '-v', 'error', '-nostdin', '-y', ...args], { windowsHide: true, stdio });
    p.log = '';
    p.stderr.on('data', (d) => { p.log = (p.log + d).slice(-4000); });
    p.ended = new Promise((resolve) => { p.on('error', (e) => { p.log += e.message; resolve(-1); }); p.on('close', resolve); });
    children.push(p);
    return p;
  };
  const dec = start([...job.input, '-map', '0:v:0', '-an', '-sn', '-dn', '-vf', job.filter, '-pix_fmt', pix, '-f', 'rawvideo', '-'], ['ignore', 'pipe', 'pipe']);
  let enc = null;

  // leitura quadro a quadro, só quando é preciso
  const chunks = dec.stdout[Symbol.asyncIterator]();
  let rest = null, ended = false;
  async function readFrame() {
    if (ended) return null;
    const buf = Buffer.allocUnsafeSlow(size);
    let n = 0;
    while (n < size) {
      if (!rest || !rest.length) {
        const { value, done } = await chunks.next();
        if (done) { ended = true; return null; }
        rest = value;
      }
      const k = Math.min(size - n, rest.length);
      rest.copy(buf, n, 0, k);
      rest = rest.subarray(k);
      n += k;
    }
    const y = buf.subarray(0, ySize), u = buf.subarray(ySize, ySize + cSize), v = buf.subarray(ySize + cSize, ySize + 2 * cSize);
    return { y, u, v, a: alpha ? buf.subarray(ySize + 2 * cSize) : null };
  }

  const it = createInterpolator(W, H);
  const kept = new Map();
  let next = job.first, written = 0;
  const write = async (b) => {
    if (enc.stdin.write(b)) return;
    await new Promise((resolve, reject) => {
      enc.stdin.once('drain', resolve);
      enc.ended.then(() => reject(new Error('não foi possível gravar o vídeo: ' + enc.log.trim().split('\n').pop())));
    });
  };
  for (let j = 0; j < job.frames; j++) {
    const parts = recipe(job.mode, job.x0 + j * job.step, job.step, job.slow);
    const lo = Math.floor(parts[0].at), hi = Math.floor(parts[parts.length - 1].at) + 1;
    while (next <= hi && !ended) {
      const f = await readFrame();
      if (!f) break;
      if (next >= lo) kept.set(next, f);
      next++;
    }
    for (const i of kept.keys()) if (i < lo) kept.delete(i);
    const out = compose(it, (i) => kept.get(i), parts, job.mode);
    if (!out) break; // o vídeo acabou
    if (!enc) {
      enc = start(['-f', 'rawvideo', '-pix_fmt', pix, '-s', `${W}x${H}`, '-framerate', job.rate, '-i', '-', ...job.encode], ['pipe', 'ignore', 'pipe']);
      enc.stdin.on('error', () => {}); // o motivo sai no log do FFmpeg
    }
    for (const p of [out.y, out.u, out.v, out.a]) if (p) await write(p);
    onProgress(++written);
  }
  if (!ended) dec.kill('SIGKILL'); // sobrou vídeo que não interessa
  else if ((await dec.ended) !== 0 && !written) throw new Error('não foi possível ler o vídeo: ' + dec.log.trim().split('\n').pop());
  if (enc) {
    enc.stdin.end();
    if ((await enc.ended) !== 0) throw new Error('não foi possível gravar o vídeo: ' + enc.log.trim().split('\n').pop());
  }
  return written;
}

if (require.main === module) {
  const children = [];
  const quit = (code) => {
    for (const c of children) { try { c.kill('SIGKILL'); } catch (_) { /* já terminou */ } }
    // espera o FFmpeg soltar os arquivos antes de sair (no Windows, arquivo aberto não pode ser apagado)
    Promise.race([Promise.all(children.map((c) => c.ended)), new Promise((r) => setTimeout(r, 2000))]).then(() => process.exit(code));
  };
  process.on('disconnect', () => quit(1)); // o app fechou
  process.on('message', (job) => {
    if (job === 'cancel') return quit(1);
    // a prévia trabalha por baixo dos panos: não disputa o processador com a edição
    if (job.low) try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch (_) { /* sem permissão */ }
    run(job, (n) => process.send({ type: 'progress', n }), children)
      .then((n) => process.send({ type: 'done', n }, () => process.exit(0)))
      .catch((err) => process.send({ type: 'error', message: err.message }, () => quit(1)));
  });
}
module.exports = { recipe, compose };
