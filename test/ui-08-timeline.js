'use strict';
/**
 * Teste da 0.8: miniaturas sem esticar, barras do áudio por nível, zoom até caber tudo e J/L.
 * Uso: npx electron test/ui-08-timeline.js <video-vertical.mp4> <video-horizontal.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [vert, horiz, outDir] = process.argv.slice(-3);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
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
      await js(`MC.importFiles(${JSON.stringify([vert])}, true)`);
      for (let i = 0; i < 60 && !(await js(`Object.values(MC.state.visuals).some(v => v.peaks)`)); i++) await wait(500);
      await js(`MC.importFiles(${JSON.stringify([horiz])}, false)`);
      for (let i = 0; i < 60 && (await js(`Object.keys(MC.state.visuals).length`)) < 2; i++) await wait(500);
      await wait(800);
      // o horizontal numa trilha nova, com volume alto (barras vermelhas)
      await js(`(() => { const m = MC.state.project.media.find(x => x.path.includes(${JSON.stringify(path.basename(horiz))}));
        const c = MC.addMediaToTimeline(m, 30); })()`);
      await wait(300);
      // seletor do clipe vertical (começa em 0)
      await js(`window.vSel = '.clip[data-id="' + MC.state.project.clips.find(c => c.type === 'video' && c.start === 0).id + '"]'`);
      await js(`MC.zoomFit()`);
      await wait(700);
      await shot('01-tudo-na-tela.png');
      const fit = await js(`({ zoom: MC.state.zoom, dur: MC.duration(), w: document.getElementById('tlScroll').clientWidth })`);
      ok('zoom ajustado cabe a timeline inteira', fit.zoom * fit.dur <= fit.w, JSON.stringify(fit));
      // diminuir mais ainda
      for (let i = 0; i < 6; i++) await js(`MC.zoomOut()`);
      await wait(300);
      const z = await js(`({ zoom: MC.state.zoom, slider: document.getElementById('zoom').value })`);
      ok('zoom out passa do antigo limite de 10 px/s', z.zoom < 10, JSON.stringify(z));
      await shot('02-zoom-minimo.png');
      // zoom de perto no trecho com som alto
      await js(`(() => { MC.seek(85); document.querySelector('[data-action="zoomFit"]'); })()`);
      await js(`(() => { for (let i = 0; i < 14; i++) MC.zoomIn(); })()`);
      await wait(600);
      await shot('03-zoom-perto.png');
      const tiles = await js(`(() => { const t = document.querySelector(vSel + ' .thumbs i'); if (!t) return null; const r = t.getBoundingClientRect(); return { w: r.width, h: r.height, n: document.querySelectorAll(vSel + ' .thumbs i').length }; })()`);
      ok('miniaturas do vídeo vertical em 9:16', tiles && Math.abs(tiles.w / tiles.h - 9 / 16) < 0.03, JSON.stringify(tiles));
      // volume alto: aparece vermelho
      await js(`(() => { const c = MC.state.project.clips.find(c => c.type === 'video' && c.start === 0); MC.edit(() => { c.audio.volume = 1.9; }); })()`);
      await wait(500);
      await shot('04-volume-alto.png');
      const red = await js(`(() => { const cv = document.querySelector(vSel + ' canvas.bars'); const x = cv.getContext('2d'); const d = x.getImageData(0, 0, cv.width, cv.height).data; let r = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] < 100) r++; return r; })()`);
      ok('barras vermelhas com volume alto', red > 0, red + ' px');
      await js(`(() => { const c = MC.state.project.clips.find(c => c.type === 'video' && c.start === 0); MC.edit(() => { c.audio.volume = 1; }); })()`);
      // painel Mídia
      const card = await js(`(() => { const f = document.querySelector('.media-card .thumb .frame'); if (!f) return null; const r = f.getBoundingClientRect(); return { w: r.width, h: r.height }; })()`);
      ok('miniatura do painel Mídia em 9:16', card && Math.abs(card.w / card.h - 9 / 16) < 0.03, JSON.stringify(card));
      // J / L
      const key = (k) => { win.webContents.sendInputEvent({ type: 'keyDown', keyCode: k }); win.webContents.sendInputEvent({ type: 'keyUp', keyCode: k }); };
      await js(`MC.seek(20)`);
      key('L'); await wait(200);
      const r1 = await js(`[MC.state.playing, MC.state.rate]`);
      key('L'); await wait(100); key('L'); await wait(100);
      const r2 = await js(`MC.state.rate`);
      const t0 = await js(`MC.state.time`); await wait(1000); const t1 = await js(`MC.state.time`);
      await shot('05-acelerado-3x.png');
      ok('L começa em 1x e sobe até 3x', r1[0] && r1[1] === 1 && r2 === 3, `${r1} -> ${r2}`);
      ok('3x anda ~3 s por segundo', t1 - t0 > 2.4 && t1 - t0 < 3.6, (t1 - t0).toFixed(2));
      for (let i = 0; i < 5; i++) { key('J'); await wait(80); }
      const r3 = await js(`MC.state.rate`);
      const u0 = await js(`MC.state.time`); await wait(1000); const u1 = await js(`MC.state.time`);
      await shot('06-retrocedendo.png');
      ok('J desce até tocar para trás', r3 === -1 && u1 < u0, `rate ${r3}, ${u0.toFixed(2)} -> ${u1.toFixed(2)}`);
      key('K'); await wait(100);
      ok('K pausa', !(await js(`MC.state.playing`)));
      await js(`document.querySelector('[data-action="shuttleFwd"]').click()`); await wait(100);
      ok('botão de acelerar toca em 1x', (await js(`[MC.state.playing, MC.state.rate]`)).join() === 'true,1');
      await js(`MC.pause()`);
      await js(`MC.zoomFit()`); await wait(400);
      await shot('07-final.png');
    } catch (e) {
      errors.push('teste: ' + (e.stack || e));
    }
    fs.writeFileSync(path.join(outDir, 'resultado.txt'), checks.join('\n') + '\n\nErros:\n' + (errors.join('\n') || 'nenhum') + '\n');
    console.log(checks.join('\n'));
    console.log('erros:', errors.length ? errors : 'nenhum');
    win.__allowClose = true;
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
