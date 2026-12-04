'use strict';
/**
 * Teste do desfoque que segue o objeto: cria a área sobre o objeto no meio do clipe, segue,
 * confere a posição na prévia e exporta.
 * Uso: npx electron test/ui-07-track.js <video-com-objeto-andando.mp4> <pasta-de-saida>
 * (objeto de 120x120 em x=100+800*t/6, y=250+120*sin(2t), vídeo 1280x720)
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
const errors = [];
const truth = (t) => ({ x: (100 + 800 * t / 6) / 1280, y: (250 + 120 * Math.sin(2 * t)) / 720 });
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
      await js(`MC.importFiles(${JSON.stringify([video])}, true)`);
      await wait(2000);
      const g3 = truth(3);
      await js(`(() => { const c = MC.state.project.clips[0]; MC.state.selection = new Set([c.id]); MC.emit('selection'); MC.seek(3); })()`);
      await wait(400);
      await js(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent.trim() === 'Áreas').click()`);
      await wait(300);
      await js(`document.querySelector('[data-act="areaAdd:blur"]').click()`);
      await wait(300);
      await js(`(() => { const c = MC.state.project.clips[0]; MC.edit(() => Object.assign(c.areas[0], { x: ${g3.x}, y: ${g3.y}, w: ${120 / 1280}, h: ${120 / 720}, strength: 80 })); })()`);
      await wait(300);
      const t0 = Date.now();
      await js(`document.querySelector('[data-act^="trackRun:"]').click()`);
      for (let i = 0; i < 60; i++) { await wait(500); if (await js(`!!MC.state.project.clips[0].areas[0].track`)) break; }
      const kf = await js(`MC.state.project.clips[0].areas[0].track.kf`);
      console.log('seguiu em', ((Date.now() - t0) / 1000).toFixed(1), 's com', kf.length, 'pontos');
      for (const t of [0.5, 1.5, 4.5, 5.5]) {
        await js(`MC.seek(${t})`);
        const p = await js(`MC.areaNow(MC.state.project.clips[0], MC.state.project.clips[0].areas[0])`);
        const g = truth(t);
        const err = Math.max(Math.abs(p.x - g.x) * 1280, Math.abs(p.y - g.y) * 720);
        console.log(`  t=${t}: erro ${err.toFixed(1)} px`);
        if (err > 12) errors.push(`área longe do objeto em t=${t}: ${err.toFixed(1)} px`);
      }
      await js(`MC.seek(1.5)`);
      await wait(800);
      await shot('01-segue-objeto.png');
      const out = path.join(outDir, 'export.mp4');
      const res = await js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 720);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(out)} }, textImages: {} });
      })()`);
      if (res.error) errors.push('exportação falhou: ' + String(res.details).slice(-800));
      else console.log('exportado em', res.seconds.toFixed(1), 's');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
