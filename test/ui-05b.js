'use strict';
/**
 * Teste dos ajustes da 0.5.1: borda azul ao redimensionar a timeline, projeto novo com uma trilha
 * de vídeo, onda do áudio acompanhando volume e fades.
 * Uso: npx electron test/ui-05b.js <video-com-som.mp4> <musica.mp3> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, music, outDir] = process.argv.slice(-3);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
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
      const tracks = await js(`MC.state.project.tracks.map(t => t.kind + ':' + t.name)`);
      console.log('trilhas do projeto novo:', tracks.join(', '));
      if (tracks.filter((t) => t.startsWith('video')).length !== 1) errors.push('projeto novo deveria ter 1 trilha de vídeo');
      await js(`MC.importFiles(${JSON.stringify([video, music])}, true)`);
      await wait(3000);
      // arrastar a borda de cima da timeline (com o mouse "de verdade")
      const r = await js(`(() => { const b = document.getElementById('resizeTimeline').getBoundingClientRect(); return { x: Math.round(b.left + 300), y: Math.round(b.top + 4), h: document.getElementById('timelineArea').getBoundingClientRect().height }; })()`);
      const wc = win.webContents;
      wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y });
      await wait(200);
      wc.sendInputEvent({ type: 'mouseDown', x: r.x, y: r.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 6; i++) { wc.sendInputEvent({ type: 'mouseMove', x: r.x, y: r.y - i * 20, button: 'left' }); await wait(30); }
      await shot('01-arrastando-borda.png');
      const drag = await js(`document.getElementById('resizeTimeline').classList.contains('drag')`);
      wc.sendInputEvent({ type: 'mouseUp', x: r.x, y: r.y - 120, button: 'left', clickCount: 1 });
      await wait(200);
      const h2 = await js(`document.getElementById('timelineArea').getBoundingClientRect().height`);
      console.log('altura da timeline:', Math.round(r.h), '->', Math.round(h2), drag ? '(borda azul durante o arraste)' : '');
      if (!drag || h2 < r.h + 80) errors.push('redimensionar a timeline falhou');
      // volume e fades na onda
      const info = async () => js(`[...document.querySelectorAll('.clip .wave-img')].map(w => ({ size: w.style.backgroundSize, mask: w.style.webkitMaskImage || '' }))`);
      console.log('onda 100%:', JSON.stringify(await info()));
      await shot('02-volume-100.png');
      await js(`MC.edit(p => { const [v, a] = p.clips; v.audio.volume = 0.3; a.audio.volume = 2; a.audio.fadeIn = 1.5; a.audio.fadeOut = 2; a.start = 1; })`);
      await wait(400);
      const after = await info();
      console.log('onda 30% / 200% com fades:', JSON.stringify(after));
      if (!/54\.\d%/.test(after[0].size) || !/141\.\d%/.test(after[1].size) || !/transparent/.test(after[1].mask)) errors.push('onda não acompanhou volume/fades');
      await shot('03-volume-30-200-fades.png');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
