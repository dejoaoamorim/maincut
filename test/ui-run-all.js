'use strict';
/**
 * Roda todos os testes de interface (test/ui-*.js) em sequência, com mídias geradas pelo FFmpeg.
 * Uso: npm run test:ui            (no Linux sem tela: xvfb-run -a npm run test:ui)
 *      npm run test:ui -- ui-08   (só os testes cujo nome contém "ui-08")
 * Saída (capturas, exportações, logs) em test-output/ui/<teste>/.
 * O teste de legendas (ui-05) só roda com MAINCUT_ASR_MODEL e MAINCUT_SPEECH_VIDEO definidos,
 * porque precisa do modelo de fala e de um vídeo com fala real.
 */
const fs = require('fs');
const path = require('path');
const { execFileSync, spawn } = require('child_process');
const ff = require('../engine/ffmpeg');

const root = path.join(__dirname, '..');
const outRoot = path.join(root, 'test-output', 'ui');
const media = path.join(outRoot, 'midias');
const M = (n) => path.join(media, n);
const electron = require('electron'); // no Node, devolve o caminho do executável
const TIMEOUT_MS = 5 * 60 * 1000;

function makeMedia() {
  fs.mkdirSync(media, { recursive: true });
  const sh = (args) => execFileSync(ff.FFMPEG, ['-y', '-loglevel', 'error', ...args], { stdio: 'pipe' });
  const h264 = ['-c:v', 'libx264', '-pix_fmt', 'yuv420p'];
  console.log('Gerando mídias de teste em', media);
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-shortest', ...h264, '-c:a', 'aac', M('a.mp4')]);
  sh(['-f', 'lavfi', '-i', 'smptebars=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=660:d=6', '-shortest', ...h264, '-c:a', 'aac', M('b.mp4')]);
  sh(['-f', 'lavfi', '-i', 'testsrc=s=720x1280:r=25:d=5', ...h264, M('vertical.mp4')]);
  sh(['-f', 'lavfi', '-i', 'anoisesrc=d=8:a=0.1', '-f', 'lavfi', '-i', 'sine=f=220:d=8', '-filter_complex', 'amix=inputs=2', M('music.mp3')]);
  sh(['-f', 'lavfi', '-i', 'color=c=orange:s=600x400', '-frames:v', '1', M('img.png')]);
  sh(['-f', 'lavfi', '-i', 'color=c=white:s=400x200,drawbox=x=40:y=40:w=320:h=120:color=navy:t=fill', '-frames:v', '1', M('logo.png')]);
  // objeto texturizado (o seguidor precisa de detalhe) de 120x120 em x=100+800*t/6, y=250+120*sin(2t) num vídeo 1280x720 (o que o ui-07-track espera)
  sh(['-f', 'lavfi', '-i', 'color=c=0x303030:s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'testsrc=s=120x120:r=30:d=6',
    '-filter_complex', "[0][1]overlay=x='100+800*t/6':y='250+120*sin(2*t)':eval=frame", ...h264, '-crf', '12', M('track.mp4')]);
  // 30 s com 2 s de silêncio no começo (find_silences, remove_range e split em 20 s no ui-06-automation)
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=30', '-f', 'lavfi', '-i', "aevalsrc='if(lt(t,2),0,0.5*sin(2*PI*440*t))':d=30",
    '-shortest', ...h264, '-preset', 'ultrafast', '-c:a', 'aac', M('fala-30s.mp4')]);
  // timeline longa (ui-08): vertical de 100 s com som e horizontal de 60 s com som alto
  sh(['-f', 'lavfi', '-i', 'testsrc=s=720x1280:r=25:d=100', '-f', 'lavfi', '-i', "aevalsrc='0.6*sin(2*PI*330*t)':d=100", '-shortest', ...h264, '-preset', 'ultrafast', '-c:a', 'aac', M('vertical-100s.mp4')]);
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=60', '-f', 'lavfi', '-i', "aevalsrc='0.95*sin(2*PI*550*t)':d=60", '-shortest', ...h264, '-preset', 'ultrafast', '-c:a', 'aac', M('horizontal-60s.mp4')]);
  // 4K curto para os proxies (ui-09-proxy)
  sh(['-f', 'lavfi', '-i', 'testsrc2=s=3840x2160:r=30:d=4', '-f', 'lavfi', '-i', 'sine=f=440:d=4', '-shortest', ...h264, '-preset', 'ultrafast', '-c:a', 'aac', M('4k.mp4')]);
  // LUT .cube 2x2x2 que esquenta a imagem
  const lut = ['TITLE "teste"', 'LUT_3D_SIZE 2'];
  for (let b = 0; b < 2; b++) for (let g = 0; g < 2; g++) for (let r = 0; r < 2; r++) lut.push(`${Math.min(1, r * 1.0 + 0.1)} ${g * 0.9} ${b * 0.7}`);
  fs.writeFileSync(M('warm.cube'), lut.join('\n') + '\n');
}

// [nome (arquivo + variação), argumentos (a pasta de saída vai no fim), motivo para pular]
function suite() {
  const speech = process.env.MAINCUT_SPEECH_VIDEO;
  return [
    ['ui-smoke', [media]],
    ['ui-04', [media]],
    ['ui-05', [speech], process.env.MAINCUT_ASR_MODEL && speech ? null : 'precisa de MAINCUT_ASR_MODEL e MAINCUT_SPEECH_VIDEO'],
    ['ui-05-fx', [M('a.mp4'), M('warm.cube')]],
    ['ui-05b', [M('a.mp4'), M('music.mp3')]],
    ['ui-06-automation', [M('fala-30s.mp4')]],
    ['ui-06-record', []],
    ['ui-07-fit', []],
    ['ui-07-shared', []],
    ['ui-07-track', [M('track.mp4')]],
    ['ui-08-timeline', [M('vertical-100s.mp4'), M('horizontal-60s.mp4')]],
    ['ui-09-autosave recuperar', ['recuperar']],
    ['ui-09-autosave descartar', ['descartar']],
    ['ui-09-autosave travar', ['travar']],
    ['ui-09-proxy', [M('4k.mp4')]],
    ['ui-09-import', [M('vertical-100s.mp4')]],
    ['ui-09-keyframes', []],
    ['ui-09-tracks', []],
    ['ui-09-textbox', []],
    ['ui-10-export', []],
    ['ui-10-ripple', []],
    ['ui-12-trecho', []],
    ['ui-13-mover-tudo', []],
    ['ui-15-encolher-trilha', [M('a.mp4'), M('img.png'), M('music.mp3')]],
    ['ui-14-timeline-grande', [M('fala-30s.mp4')]],
    ['ui-13-exportacao-travada', [], process.platform === 'win32' ? 'usa um script sh no lugar do FFmpeg' : null],
    ['ui-14-configuracoes', [M('4k.mp4')], process.platform === 'win32' ? 'usa um script sh no lugar do FFmpeg' : null],
    ['ui-17-placa-antiga', [], process.platform === 'win32' ? 'usa um script no lugar do programa da placa' : null],
    ['ui-15-reverso', []],
    ['ui-16-suave', []],
    ['ui-11-midia-faltando', [M('a.mp4'), M('b.mp4'), M('img.png'), M('music.mp3')]],
    ['ui-11-nome-e-usando', [M('a.mp4'), M('b.mp4'), M('img.png')]],
  ];
}

function runOne(name, args) {
  const out = path.join(outRoot, name.replace(/ /g, '-'));
  const file = name.split(' ')[0];
  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  const extra = process.platform === 'linux' ? ['--no-sandbox'] : [];
  return new Promise((resolve) => {
    const t0 = Date.now();
    const log = fs.createWriteStream(path.join(out, 'log.txt'));
    const child = spawn(electron, [...extra, path.join(__dirname, file + '.js'), ...args, out], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
    child.stdout.pipe(log); child.stderr.pipe(log);
    child.stdout.on('data', (d) => process.stdout.write(d));
    const timer = setTimeout(() => { console.log(`  ${name}: passou de ${TIMEOUT_MS / 1000} s, encerrando`); child.kill('SIGKILL'); }, TIMEOUT_MS);
    child.on('exit', (code) => {
      clearTimeout(timer);
      // no CI só o stdout aparece no log: numa falha, mostra também o fim do stderr (sem o ruído do som)
      if (code !== 0) {
        log.end(() => {
          const tail = fs.readFileSync(path.join(out, 'log.txt'), 'utf8').split('\n').filter((l) => l.trim() && !/ALSA lib|alsa_util/.test(l)).slice(-25);
          console.log(`  --- fim do log de ${name} ---\n  ` + tail.join('\n  '));
          resolve({ name, ok: false, secs: ((Date.now() - t0) / 1000).toFixed(1), code });
        });
        return;
      }
      resolve({ name, ok: code === 0, secs: ((Date.now() - t0) / 1000).toFixed(1), code });
    });
  });
}

async function main() {
  const filter = process.argv.slice(2);
  // todo teste novo de interface precisa entrar na lista acima (com as mídias de que precisa)
  const listed = new Set(suite().map(([n]) => n.split(' ')[0]));
  const missing = fs.readdirSync(__dirname).filter((f) => /^ui-.*\.js$/.test(f) && f !== path.basename(__filename) && !listed.has(f.slice(0, -3)));
  if (missing.length && !filter.length) { console.log('Testes de interface fora da lista em test/ui-run-all.js:', missing.join(', ')); process.exit(1); }
  makeMedia();
  const results = [];
  for (const [name, args, skip] of suite()) {
    if (filter.length && !filter.some((f) => name.includes(f))) continue;
    if (skip) { console.log(`\n— ${name}: pulado (${skip})`); results.push({ name, skipped: true }); continue; }
    console.log(`\n▶ ${name}`);
    const r = await runOne(name, args);
    console.log(`${r.ok ? '✔' : '✘'} ${name} (${r.secs} s${r.ok ? '' : ', saída ' + r.code})`);
    results.push(r);
  }
  console.log('\nResumo:');
  for (const r of results) console.log(`  ${r.skipped ? '—' : r.ok ? '✔' : '✘'} ${r.name}`);
  const failed = results.filter((r) => !r.skipped && !r.ok);
  if (failed.length) { console.log(`\n${failed.length} teste(s) de interface falharam. Detalhes em ${outRoot}`); process.exit(1); }
}

main().catch((e) => { console.error(e); process.exit(1); });
