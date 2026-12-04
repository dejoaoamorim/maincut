'use strict';
/**
 * Teste da interface da 0.5 (efeitos): LUT .cube, granulação e estabilização; prévia x exportação.
 * Uso: npx electron test/ui-05-fx.js <video.mp4> <lut.cube> <pasta-de-saida>
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, lut, outDir] = process.argv.slice(-3);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
app.setPath('videos', outDir);
const errors = [];
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [lut] });
    const savePreview = async (name) => { const d = await js(`document.getElementById('preview').toDataURL('image/png')`); fs.writeFileSync(path.join(outDir, name), Buffer.from(d.split(',')[1], 'base64')); };
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([video])}, true)`);
      await wait(2000);
      await js(`(() => { const c = MC.state.project.clips[0]; MC.state.selection = new Set([c.id]); MC.emit('selection'); })()`);
      await wait(300);
      await js(`[...document.querySelectorAll('#inspector button')].find(b => b.textContent.trim() === 'Efeitos').click()`);
      await wait(300);
      // referência: sem efeito nenhum
      await js(`(() => { const c = MC.state.project.clips[0]; MC.edit(() => { c.transform.fit = 'fit'; }); MC.seek(1.0); })()`);
      await wait(1500);
      await savePreview('prev-plain.png');
      await js(`document.querySelector('[data-act="lutImport"]').click()`);
      await wait(1200);
      const lutOk = await js(`!!MC.state.project.clips[0].adjust.lut`);
      if (!lutOk) errors.push('LUT não entrou no clipe');
      await js(`(() => { const c = MC.state.project.clips[0]; MC.edit(() => { c.adjust.lut.amount = 60; }); MC.seek(1.0); })()`);
      await wait(1500);
      await savePreview('prev-lut.png');
      await js(`document.getElementById('inspector').scrollTop = 99999`);
      await wait(300);
      await shot('01-efeitos-lut-estab.png');
      // exportação só com a LUT (a granulação é aleatória, conferida à parte)
      const exp = async (name) => js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 360);
        const textImages = await MC.prepareGraphics(p, W, H, 30);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(outDir)} + '/' + ${JSON.stringify(name)} }, textImages });
      })()`);
      const exp0 = async (name) => js(`(async () => {
        const p = MC.clone(MC.state.project); p.clips[0].adjust.lut = null; const { W, H } = MCEngine.outputSize(p.canvas, 360);
        return window.mc.runExport({ project: p, opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(outDir)} + '/' + ${JSON.stringify(name)} }, textImages: {} });
      })()`);
      await exp0('export-plain.mp4');
      let res = await exp('export-lut.mp4');
      if (res.error) errors.push('exportação com LUT falhou: ' + res.details.slice(-600));
      // granulação
      await js(`(() => { const c = MC.state.project.clips[0]; MC.edit(() => { c.adjust.lut = null; c.adjust.grain = 70; }); MC.seek(1.0); })()`);
      await wait(1200);
      await savePreview('prev-grain.png');
      res = await exp('export-grain.mp4');
      if (res.error) errors.push('exportação com granulação falhou: ' + res.details.slice(-600));
      await js(`(() => { const c = MC.state.project.clips[0]; MC.edit(() => { c.adjust.grain = 0; }); })()`);
      // estabilizar
      const t0 = Date.now();
      await js(`document.querySelector('[data-act="stabLevel:forte"]').click()`);
      await js(`document.querySelector('[data-act="stabRun"]').click()`);
      await wait(1500);
      await shot('02-estabilizando.png');
      for (let i = 0; i < 300; i++) { await wait(500); if (await js(`!!MC.state.project.clips[0].stabilized`)) break; }
      const st = await js(`(() => { const c = MC.state.project.clips[0]; const m = MC.mediaById(c.mediaId); return { st: c.stabilized, name: m.name, dur: m.duration, len: c.length }; })()`);
      console.log('estabilizado em', ((Date.now() - t0) / 1000).toFixed(1), 's:', JSON.stringify(st));
      if (!st.st || !/estabilizado/.test(st.name)) errors.push('estabilização não trocou o clipe');
      await wait(800);
      await shot('03-estabilizado.png');
      await js(`MC.undo()`);
      const back = await js(`!MC.state.project.clips[0].stabilized`);
      if (!back) errors.push('Ctrl+Z não voltou ao original');
      // procurar atualização (versão atual >= publicada)
      const up = await js(`window.mc.updateCheck()`);
      console.log('atualização:', JSON.stringify(up).slice(0, 200));
      if (up.error && !up.offline) errors.push('procurar atualização falhou: ' + up.error);
      await js(`MC.openAbout()`);
      await wait(200);
      await js(`document.querySelector('[data-ab="update"]').click()`);
      await wait(2500);
      await shot('04-sobre-atualizacao.png');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
