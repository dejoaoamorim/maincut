'use strict';
/**
 * Teste do painel Gravar: tela + câmera + microfone (câmera e microfone simulados pelo Chromium).
 * Uso: npx electron test/ui-06-record.js <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = process.argv[process.argv.length - 1];
fs.mkdirSync(outDir, { recursive: true });
app.commandLine.appendSwitch('use-fake-device-for-media-stream');
app.commandLine.appendSwitch('use-fake-ui-for-media-stream');
app.setPath('videos', outDir);
app.setPath('userData', path.join(outDir, 'dados'));
const errors = [];
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`document.querySelector('[data-panel="record"]').click()`);
      await wait(1500);
      await js(`document.querySelector('[data-recopt="camera"]').click()`);
      await wait(2500);
      await shot('01-painel-gravar.png');
      const info = await js(`({ sources: document.querySelectorAll('.rec-src').length, cam: !!document.getElementById('recCamVideo') && document.getElementById('recCamVideo').videoWidth })`);
      console.log('telas/janelas:', info.sources, '· prévia da câmera:', info.cam, 'px');
      await js(`document.querySelector('[data-rec="start"]').click()`);
      await wait(1500);
      await shot('02-contagem.png');
      await wait(6500);
      await shot('03-gravando.png');
      await js(`document.querySelector('[data-rec="stop"]').click()`);
      for (let i = 0; i < 40; i++) { await wait(500); if (await js(`MC.state.project.clips.length >= 2`)) break; }
      await wait(1500);
      await shot('04-na-timeline.png');
      const r = await js(`MC.state.project.clips.map(c => ({ track: MC.trackById(c.trackId).name, len: Math.round(c.length * 10) / 10, scale: c.transform.scale, media: MC.mediaById(c.mediaId).name, audio: MC.mediaById(c.mediaId).hasAudio, w: MC.mediaById(c.mediaId).width }))`);
      console.log('clipes:', JSON.stringify(r));
      if (r.length !== 2 || !r.some((c) => c.scale < 0.5) || !r.some((c) => c.audio)) errors.push('gravação não entrou certa na timeline');
      if (r.some((c) => c.len < 4 || c.len > 7)) errors.push('duração estranha');
      const files = fs.readdirSync(path.join(outDir, 'maincut', 'Gravações'));
      console.log('arquivos:', files.join(' | '));
      if (files.some((f) => f.startsWith('.gravando'))) errors.push('sobrou arquivo temporário');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
