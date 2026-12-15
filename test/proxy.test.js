'use strict';
/**
 * Teste dos proxies da prévia: decide quem precisa de cópia leve, gera a cópia com o mesmo
 * formato e duração do original e confere que a exportação continua lendo o original.
 * Uso: node test/proxy.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const proxy = require('../engine/proxy');
const { buildExport } = require('../engine/exportBuilder');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-proxy-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, ['-hide_banner', '-v', 'error', '-y', ...args], { stdio: 'pipe' });

async function main() {
  // regras (sem arquivos)
  const base = { type: 'video', width: 1920, height: 1080, fps: 30, codec: 'h264', bitDepth: 8, bitRate: 12e6 };
  assert.strictEqual(proxy.proxyReason(base), null, 'Full HD H.264 comum não precisa de proxy');
  assert.ok(proxy.proxyReason({ ...base, width: 3840, height: 2160 }), '4K precisa');
  assert.ok(proxy.proxyReason({ ...base, width: 2160, height: 3840 }), '4K em pé precisa');
  assert.ok(proxy.proxyReason({ ...base, codec: 'hevc' }), 'HEVC precisa');
  assert.ok(proxy.proxyReason({ ...base, bitDepth: 10 }), '10 bits precisa');
  assert.ok(proxy.proxyReason({ ...base, width: 1280, height: 720, fps: 120 }), 'câmera lenta 120 fps precisa');
  assert.ok(proxy.proxyReason({ ...base, bitRate: 45e6 }), 'Full HD com taxa alta precisa');
  assert.strictEqual(proxy.proxyReason({ ...base, type: 'audio' }), null);
  assert.strictEqual(proxy.proxyReason({ ...base, codec: 'hevc', alpha: true }), null, 'GIF convertido não');

  console.log('Gerando mídias de teste em', dir);
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=30:d=3', '-f', 'lavfi', '-i', 'sine=f=440:d=3', '-shortest',
    '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', F('uhd.mp4')]);
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=120:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', F('slowmo.mp4')]);
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', F('leve.mp4')]);
  // celular em pé: gravado deitado com a marca de rotação de 90°
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=2560x1440:r=30:d=2', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', F('deitado.mp4')]);
  sh(['-display_rotation', '90', '-i', F('deitado.mp4'), '-c', 'copy', F('celular.mp4')]);

  // leve: não gera nada
  const skip = await proxy.request(F('leve.mp4'));
  assert.deepStrictEqual(skip, { skip: true });
  // opção "Todos os vídeos": o leve também ganha cópia
  const forced = await proxy.request(F('leve.mp4'), null, { all: true });
  assert.ok(forced.path && fs.existsSync(forced.path), 'proxy do vídeo leve com a opção Todos');
  assert.strictEqual(forced.reason, proxy.ALL_REASON);
  const fp = await ff.probe(forced.path);
  assert.deepStrictEqual([fp.width, fp.height], [1280, 720], 'vídeo já em 720p não aumenta');
  fs.rmSync(forced.path, { force: true });
  // imagem nunca ganha proxy, nem com a opção
  sh(['-f', 'lavfi', '-i', 'color=c=red:s=320x240', '-frames:v', '1', F('img.png')]);
  assert.deepStrictEqual(await proxy.request(F('img.png'), null, { all: true }), { skip: true });

  // miniaturas da timeline (só quadros-chave): grade completa no formato do vídeo
  const strip = await ff.thumbStrip(F('leve.mp4'), 2, 12);
  assert.ok(fs.existsSync(strip.path), 'grade de miniaturas criada');
  const sp0 = await ff.probe(strip.path);
  assert.strictEqual(sp0.height, 90, 'uma linha de 90 px');
  assert.strictEqual(sp0.width, 160 * 12, '12 quadros 16:9');

  // 4K: cópia 1280x720, mesma duração, com áudio; pedido repetido usa o mesmo trabalho
  let last = 0;
  const [a, b] = await Promise.all([proxy.request(F('uhd.mp4'), (p) => { last = p; }), proxy.request(F('uhd.mp4'))]);
  assert.ok(a.path && fs.existsSync(a.path), 'proxy 4K criado');
  assert.strictEqual(a.path, b.path);
  assert.strictEqual(last, 1, 'progresso chega a 100%');
  const orig = await ff.probe(F('uhd.mp4'));
  const px = await ff.probe(a.path);
  assert.deepStrictEqual([px.width, px.height], [1280, 720]);
  assert.strictEqual(px.codec, 'h264');
  assert.ok(px.hasAudio, 'proxy mantém o áudio');
  assert.ok(Math.abs(px.duration - orig.duration) < 0.1, `duração igual (${px.duration} x ${orig.duration})`);
  // segunda vez: vem do cache na hora
  const t0 = Date.now();
  assert.deepStrictEqual(await proxy.request(F('uhd.mp4')), { path: a.path });
  assert.ok(Date.now() - t0 < 2000);

  // câmera lenta: limitado a 60 fps, mesma duração
  const s = await proxy.request(F('slowmo.mp4'));
  const sp = await ff.probe(s.path);
  assert.ok(sp.fps <= 60.5, `até 60 fps (${sp.fps})`);
  assert.ok(Math.abs(sp.duration - 2) < 0.1);

  // celular em pé: a cópia já vem girada e no mesmo formato que o app vê no original
  const c = await proxy.request(F('celular.mp4'));
  const co = await ff.probe(F('celular.mp4'));
  const cp = await ff.probe(c.path);
  assert.deepStrictEqual([co.width, co.height], [1440, 2560]);
  assert.deepStrictEqual([cp.width, cp.height], [720, 1280]);

  // cancelar: o pedido termina com erro de cancelamento e não deixa arquivo
  fs.rmSync(proxy.proxyPath(F('slowmo.mp4')), { force: true });
  const pending = proxy.request(F('slowmo.mp4'));
  setTimeout(() => proxy.cancel(F('slowmo.mp4')), 50);
  await assert.rejects(pending, (e) => e.cancelled === true);
  assert.ok(!fs.existsSync(proxy.proxyPath(F('slowmo.mp4'))));

  // exportação: o projeto guarda o caminho original e o FFmpeg lê o original, nunca o proxy
  const media = [{ id: 'm1', path: F('uhd.mp4'), name: 'uhd.mp4', ...orig }];
  const project = {
    canvas: { w: 1920, h: 1080, fps: 30, bg: '#000000' },
    media,
    tracks: [{ id: 't1', kind: 'video', name: 'Vídeo 1' }],
    clips: [{ id: 'c1', type: 'video', mediaId: 'm1', trackId: 't1', start: 0, length: 2, inPoint: 0, speed: 1 }],
  };
  const built = buildExport(project, { output: F('out.mp4'), format: 'mp4', quality: 'high', encoder: 'libx264', filterFile: F('f.txt') });
  assert.ok(built.args.includes(F('uhd.mp4')), 'exportação lê o original');
  assert.ok(!built.args.some((x) => String(x).includes(proxy.PROXY_DIR)), 'exportação não lê o proxy');

  for (const f of [a.path, s.path, c.path]) fs.rmSync(f, { force: true });
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('OK — proxies');
}

main().catch((err) => { console.error(err); process.exit(1); });
