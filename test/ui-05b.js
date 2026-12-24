'use strict';
/**
 * Teste dos ajustes da 0.5.1: borda azul ao redimensionar a timeline, projeto novo com uma trilha
 * de vídeo, barras do áudio acompanhando volume e fades.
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
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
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
      // volume e fades nas barras do áudio (desde a 0.7.1 a onda virou barras por nível, num <canvas>)
      for (let i = 0; i < 40 && (await js(`document.querySelectorAll('.clip canvas.bars').length`)) < 2; i++) await wait(250);
      const info = async () => js(`[...document.querySelectorAll('.clip canvas.bars')].map(cv => {
        const d = cv.width && cv.height ? cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data : [];
        let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++;
        return { px: n, key: cv.dataset.key };
      })`);
      const before = await info();
      console.log('barras 100%:', JSON.stringify(before));
      await shot('02-volume-100.png');
      await js(`MC.edit(p => { const [v, a] = p.clips; v.audio.volume = 0.3; a.audio.volume = 2; a.audio.fadeIn = 1.5; a.audio.fadeOut = 2; a.start = 1; })`);
      await wait(400);
      const after = await info();
      console.log('barras 30% / 200% com fades:', JSON.stringify(after));
      if (before.length !== 2 || after.length !== 2) errors.push('barras do áudio não apareceram nos 2 clipes');
      else if (!(after[0].px < before[0].px) || !(after[1].px > before[1].px) || !/:2:1\.5:2$/.test(after[1].key)) errors.push('barras não acompanharam volume/fades');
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
