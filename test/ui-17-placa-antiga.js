'use strict';
/**
 * Placa NVIDIA antiga (GT 740…): o FFmpeg do maincut recusa e o programa para drivers antigos aceita.
 * Aqui esse programa é um script que troca o NVENC pelo x264. O app precisa achar a placa, exportar
 * por ela no Automático e, se ela falhar, terminar pelo processador.
 * Uso: npx electron test/ui-17-placa-antiga.js <pasta-de-saida>   (Linux/macOS)
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
const real = process.env.MAINCUT_FFMPEG || require('ffmpeg-static');
const triesFile = path.join(outDir, 'tentativas.txt');
const broken = path.join(outDir, 'placa-com-defeito');
const fake = path.join(outDir, 'nvenc-antigo-falso.js');
fs.writeFileSync(fake, `#!/usr/bin/env node
const fs = require('fs');
const a = process.argv.slice(2), i = a.indexOf('-c:v');
if (a.includes('-progress')) {
  fs.appendFileSync(${JSON.stringify(triesFile)}, 'antiga\\n');
  if (fs.existsSync(${JSON.stringify(broken)})) { console.error('placa falhou'); process.exit(1); }
}
a.splice(i, a.indexOf('-pix_fmt', i) - i, '-c:v', 'libx264', '-preset', 'ultrafast');
require('child_process').spawn(${JSON.stringify(real)}, a, { stdio: 'inherit' }).on('close', (c) => process.exit(c));
`, { mode: 0o755 });
process.env.MAINCUT_NVENC_OLD = fake;
const ff = require('../engine/ffmpeg');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

const vid = path.join(outDir, 'entrada.mp4');
execFileSync(real, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
const tries = () => { try { return fs.readFileSync(triesFile, 'utf8').trim().split('\n').length; } catch (_) { return 0; } };

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG()); };
    const until = async (code, ms = 30000) => { for (let t = 0; t < ms; t += 100) { if (await js(code)) return true; await wait(100); } return false; };
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const info = () => js(`(document.getElementById('gpuInfo') || {}).textContent || ''`);
    const exp = async (file) => {
      await js(`window.__r = null; MC.exportTo(${JSON.stringify(file)}, { format: 'mp4', res: 480, quality: 'leve', fps: 30, encoder: 'auto' }).then((r) => { window.__r = r; }); 0`);
      await until(`window.__r`, 60000);
      const r = await js(`window.__r`);
      await js(`document.getElementById('modalRoot').innerHTML = ''`);
      const p = r.error ? {} : await ff.probe(file);
      return { ...r, good: !r.error && Math.abs(p.duration - 4) < 0.15 && p.hasAudio };
    };
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`localStorage.clear()`);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      await until(`MC.state.project.clips.length > 0`);

      await click('[data-action="settings"]');
      await until(`/Pronta para usar/.test((document.getElementById('gpuInfo') || {}).textContent)`);
      ok('Configurações mostra a placa antiga', /Pronta para usar: NVIDIA \(modelo antigo\)/.test(await info()), await info());
      await shot('01-configuracoes.png');
      await click('#settingsModal footer button');

      await click('[data-action="export"]');
      await until(`!!document.querySelector('[data-o="encoder"]')`);
      ok('Exportar oferece a placa antiga', await js(`[...document.querySelector('[data-o="encoder"]').options].some((o) => o.value === 'h264_nvenc_old' && /NVIDIA/.test(o.textContent))`));
      await shot('02-exportar.png');
      await click('[data-x="close"]');

      const a = await exp(path.join(outDir, 'placa.mp4'));
      ok('Automático exporta pela placa antiga', a.good && tries() === 1, JSON.stringify(a));

      fs.writeFileSync(broken, '');
      const b = await exp(path.join(outDir, 'falhou.mp4'));
      ok('a placa falha e termina pelo processador', b.good && tries() === 2, JSON.stringify(b));
      const c = await exp(path.join(outDir, 'depois.mp4'));
      ok('a próxima já vai direto pelo processador', c.good && tries() === 2, JSON.stringify(c));
      await click('[data-action="settings"]');
      await until(`/Fora do Automático/.test((document.getElementById('gpuInfo') || {}).textContent)`, 5000);
      ok('Configurações avisa da placa que falhou', /Fora do Automático: NVIDIA \(modelo antigo\)/.test(await info()), await info());
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + (err.stack || err));
    }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS NO CONSOLE:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});

require('../main.js');
