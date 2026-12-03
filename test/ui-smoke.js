'use strict';
/**
 * Teste rápido da interface: abre o maincut, importa as mídias de teste,
 * monta uma timeline, exporta e salva capturas de tela.
 * Uso: npx electron test/ui-smoke.js <pasta-com-midias> <pasta-de-saida>
 */
const { app, BrowserWindow } = require('electron');
const path = require('path');
const fs = require('fs');

const [mediaDir, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
const errors = [];

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => {
      const img = await win.webContents.capturePage();
      fs.writeFileSync(path.join(outDir, name), img.toPNG());
    };
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      win.setSize(1600, 950);
      await wait(800);
      await shot('01-vazio.png');
      const files = ['a.mp4', 'vertical.mp4', 'music.mp3', 'img.png'].map((f) => path.join(mediaDir, f));
      await js(`MC.importFiles(${JSON.stringify(files.slice(0, 2))}, true)`);
      await js(`MC.importFiles(${JSON.stringify(files.slice(2))}, false)`);
      await wait(2500);
      await js(`(() => {
        const music = MC.state.project.media.find(m => m.type === 'audio');
        MC.addMediaToTimeline(music, 0);
        const img = MC.state.project.media.find(m => m.type === 'image');
        const c = MC.addMediaToTimeline(img, 1);
        MC.edit(() => { c.transform.scale = 0.35; c.transform.x = 0.8; c.transform.y = 0.25; c.transform.rotation = 12; c.opacity = 0.8; });
        document.querySelector('[data-panel="text"]').click();
      })()`);
      await wait(300);
      await js(`document.querySelector('[data-preset="3"]').click()`);
      await wait(300);
      await js(`MC.seek(2); MC.zoomFit();`);
      await wait(1500);
      await shot('02-timeline.png');
      // seleciona o primeiro vídeo e abre a aba Ajustes
      await js(`(() => { const v = MC.state.project.clips.find(c => c.type === 'video'); MC.state.selection = new Set([v.id]); MC.emit('selection');
        MC.edit(() => { v.adjust.saturation = 60; v.audio.noise = 'moderado'; }); document.querySelector('[data-tab="ajustes"]').click(); })()`);
      await wait(800);
      await shot('03-ajustes.png');
      await js(`document.querySelector('[data-tab="audio"]').click()`);
      await wait(2500);
      await shot('05-ruido.png');
      const nr = await js(`(() => { const v = MC.state.project.clips.find(c => c.type === 'video'); return MC.audioFxState(v); })()`);
      console.log('prévia sem ruído:', nr);
      if (nr !== 'ready') errors.push('áudio limpo da prévia não ficou pronto: ' + nr);
      await js(`MC.split()`);
      await js(`(() => { MC.undo(); MC.redo(); })()`);
      const state = await js(`({ clips: MC.state.project.clips.length, dur: MC.duration(), canvas: MC.state.project.canvas })`);
      console.log('estado:', JSON.stringify(state));
      // exportação pelo mesmo caminho da interface
      const res = await js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 720);
        const textImages = {}; for (const c of p.clips) if (c.type === 'text') textImages[c.id] = MC.renderTextPNG(c, W, H);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(path.join(outDir, 'export.mp4'))} }, textImages });
      })()`);
      console.log('exportação:', JSON.stringify(res));
      // efeitos da fase 2 pela interface
      await js(`(() => { const v = MC.state.project.clips.find(c => c.type === 'video'); MC.state.selection = new Set([v.id]); MC.emit('selection');
        document.querySelector('[data-tab="ajustes"]').click(); })()`);
      await wait(300);
      await js(`document.querySelector('[data-act="filter:vintage"]').click()`);
      await js(`(() => { const v = MC.selectedClips()[0]; MC.edit(() => { v.adjust.exposure = 20; v.adjust.temperature = 40; v.adjust.vignette = 50; v.adjust.sharpen = 30; v.adjust.blacks = 10; }); })()`);
      await js(`MC.seek(1.5)`);
      await wait(900);
      await shot('08-efeitos.png');
      await js(`document.querySelector('[data-tab="areas"]').click()`);
      await wait(200);
      await js(`document.querySelector('[data-act="areaAdd:blur"]').click()`);
      await js(`document.querySelector('[data-act="areaAdd:logo"]').click()`);
      await wait(600);
      await shot('09-areas.png');
      await js(`document.querySelector('[data-tab="audio"]').click()`);
      await wait(200);
      await js(`document.querySelector('[data-act="eqPreset:voz"]').click()`);
      await js(`(() => { const v = MC.selectedClips()[0]; MC.edit(() => { v.audio.pitch = 3; }); })()`);
      await wait(3500);
      await shot('10-audio.png');
      const fxState = await js(`MC.audioFxState(MC.selectedClips()[0])`);
      console.log('prévia com efeitos de som:', fxState);
      if (fxState !== 'ready') errors.push('efeitos de som da prévia não ficaram prontos: ' + fxState);
      const glOk = await js(`MCFX.available()`);
      console.log('WebGL para efeitos:', glOk);
      const res2 = await js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 720);
        const textImages = {}; for (const c of p.clips) if (c.type === 'text') textImages[c.id] = MC.renderTextPNG(c, W, H);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(path.join(outDir, 'export-fx.mp4'))} }, textImages });
      })()`);
      console.log('exportação com efeitos:', JSON.stringify(res2));
      if (res2.error) errors.push('exportação com efeitos falhou: ' + res2.details);
      await js(`MC.state.selection.clear(); MC.emit('selection'); MC.seek(1.5)`);
      await wait(900);
      const prev = await js(`document.getElementById('preview').toDataURL('image/png')`);
      fs.writeFileSync(path.join(outDir, '11-previa-1.5s.png'), Buffer.from(prev.split(',')[1], 'base64'));

      // várias timelines: duplicar, criar vazia, trocar, renomear, excluir
      const tl = await js(`(async () => {
        const p = () => MC.state.project;
        const first = p().activeTimeline; const n0 = p().clips.length;
        MC.duplicateTimeline(first);
        const copyId = p().activeTimeline; const nCopy = p().clips.length;
        MC.edit(() => { p().clips.pop(); }); // muda só a cópia
        MC.newTimeline(); const nEmpty = p().clips.length;
        MC.switchTimeline(first); const nBack = p().clips.length;
        MC.renameTimeline(first, 'Versão longa');
        MC.switchTimeline(copyId); const nCopyAfter = p().clips.length;
        const json = JSON.parse(JSON.stringify(p()));
        MC.switchTimeline(first);
        return { n0, nCopy, nEmpty, nBack, nCopyAfter, abas: p().timelines.map(t => t.name), salvo: json.timelines.length };
      })()`);
      console.log('timelines:', JSON.stringify(tl));
      if (!(tl.n0 === tl.nCopy && tl.nEmpty === 0 && tl.nBack === tl.n0 && tl.nCopyAfter === tl.n0 - 1 && tl.abas.length === 3)) errors.push('timelines com resultado inesperado');
      // pausa: tempo alinhado ao quadro do vídeo e sem quadro preto
      await js(`MC.seek(0.5); MC.play()`);
      await wait(1200);
      await js(`MC.pause()`);
      await wait(60);
      await shot('06-pausa.png');
      await js(`MC.setPreviewQuality(0.25)`);
      await wait(400);
      await shot('07-um-quarto.png');
      await js(`MC.setPreviewQuality(1)`);
      await js(`MC.openExport()`);
      await wait(1200);
      await shot('04-exportar.png');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.message);
    }
    console.log(errors.length ? 'ERROS NO CONSOLE:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});

require('../main.js');
