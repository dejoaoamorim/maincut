'use strict';
/**
 * Estabilização (engine/stabilize.js): num vídeo HEVC com quadros B, como os de celular, o resultado
 * precisa ser igual ao obtido de uma cópia sem perdas do mesmo vídeo, em que nenhum quadro depende de outro.
 * Uso: node test/stabilize.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const S = require('../engine/stabilize');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-estab-'));
const F = (n) => path.join(dir, n);
const run = (args) => execFileSync(ff.FFMPEG, args, { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 });
const sh = (args) => run(['-y', '-v', 'error', ...args]);

try {
  // Full HD: em tamanhos menores o defeito do quadro reaproveitado não aparece
  sh(['-f', 'lavfi', '-i', "testsrc2=s=1960x1120:r=30:d=1.6,crop=1920:1080:'20+15*sin(n/3)':'20+12*cos(n/4)'",
    '-c:v', 'libx265', '-preset', 'veryfast', '-x265-params', 'bframes=3:b-adapt=0:keyint=32:log-level=error', '-pix_fmt', 'yuv420p', F('celular.mp4')]);
  sh(['-i', F('celular.mp4'), '-c:v', 'libx264', '-qp', '0', '-g', '1', '-preset', 'ultrafast', F('semperdas.mkv')]);

  const o = { from: 0, dur: 1.6, level: 'media' };
  run(S.detectArgs({ ...o, file: F('celular.mp4') }, F('mov.trf')));
  // os quadros que saem dos filtros, antes de virar MP4
  const frames = (name) => {
    const args = S.transformArgs({ ...o, file: F(name) }, F('mov.trf'), F('saida.mp4'));
    const vf = args[args.indexOf('-vf') + 1];
    // um decodificador só (threads 1): com vários, o defeito depende da sorte
    return sh(['-threads', '1', '-i', F(name), '-vf', vf, '-an', '-f', 'framemd5', '-']).toString()
      .split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split(',').pop().trim());
  };
  const got = frames('celular.mp4'), want = frames('semperdas.mkv');
  assert.strictEqual(want.length, 48);
  assert.strictEqual(got.length, want.length);
  const bad = got.filter((h, i) => h !== want[i]).length;
  assert.strictEqual(bad, 0, `${bad} de ${want.length} quadros estabilizados saíram com a imagem estragada`);
  console.log('ok  vídeo de celular (HEVC com quadros B) estabilizado sem estragar a imagem');

  run(S.transformArgs({ ...o, file: F('celular.mp4') }, F('mov.trf'), F('saida.mp4')));
  const keys = execFileSync(ff.FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-skip_frame', 'nokey', '-show_entries', 'frame=pict_type', '-of', 'csv=p=0', F('saida.mp4')]).toString().trim().split('\n');
  assert.ok(keys.length >= 2, 'faltou o quadro-chave a cada segundo');
  console.log('ok  arquivo estabilizado com quadro-chave a cada segundo');
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
