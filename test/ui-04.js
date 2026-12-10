'use strict';
/**
 * Teste da interface da 0.4: transições, animação de imagem, fontes, tarja, maiúsculas,
 * Sobre, Atalhos, copiar e colar, medidor de áudio e prévia x exportação na transição.
 * Uso: npx electron test/ui-04.js <pasta-com-a.mp4-b.mp4-logo.png> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [mediaDir, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
const errors = [];
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const savePreview = async (name) => { const d = await js(`document.getElementById('preview').toDataURL('image/png')`); fs.writeFileSync(path.join(outDir, name), Buffer.from(d.split(',')[1], 'base64')); };
    try {
      win.setSize(1600, 950);
      await wait(800);
      await shot('01-inicio.png');
      const files = ['a.mp4', 'b.mp4', 'logo.png'].map((f) => path.join(mediaDir, f));
      await js(`MC.importFiles(${JSON.stringify(files.slice(0, 2))}, true)`);
      await js(`MC.importFiles(${JSON.stringify(files.slice(2))}, false)`);
      await wait(2500);
      // transição "empurrar" no segundo vídeo
      await js(`(() => { const b = MC.state.project.clips.filter(c => c.type === 'video').sort((x, y) => x.start - y.start)[1];
        MC.state.selection = new Set([b.id]); MC.emit('selection'); document.querySelector('[data-panel="transitions"]').click(); })()`);
      await wait(300);
      await js(`document.querySelector('[data-tr="push"]').click()`);
      // imagem com animação de entrada
      await js(`(() => { const img = MC.state.project.media.find(m => m.type === 'image'); const c = MC.addMediaToTimeline(img, 4.5);
        MC.edit(() => { c.transform.scale = 0.3; c.transform.x = 0.8; c.transform.y = 0.2; c.anim = { in: { type: 'slideLeft', dur: 1 }, out: { type: 'none', dur: 0.5 } }; }); })()`);
      // texto com fonte embutida, maiúsculas e tarja
      await js(`(() => { MC.seek(5); document.querySelector('[data-panel="text"]').click(); })()`);
      await wait(200);
      await js(`document.querySelector('[data-preset="3"]').click()`);
      await js(`(() => { const c = MC.selectedClips()[0]; MC.edit(() => { c.text.content = 'joão amorim - chefe de cartório'; c.text.font = 'Montserrat'; c.text.case = 'title'; c.text.bgRadius = 40; c.text.bgPadX = 60; c.text.bgPadY = 10; }); })()`);
      await wait(600);
      await js(`MC.zoomFit()`);
      await wait(800);
      await shot('02-texto-tarja.png');
      const txt = await js(`(() => { const c = MC.selectedClips()[0]; return MC.applyCase(c.text.content, c.text.case); })()`);
      console.log('maiúsculas:', txt);
      if (txt !== 'João Amorim - Chefe De Cartório') errors.push('iniciais maiúsculas: ' + txt);
      // copiar e colar
      const nBefore = await js(`MC.state.project.clips.length`);
      await js(`MC.copySelected(); MC.seek(1); MC.pasteClips();`);
      const nAfter = await js(`MC.state.project.clips.length`);
      console.log('colar:', nBefore, '->', nAfter);
      if (nAfter !== nBefore + 1) errors.push('Ctrl+V não colou');
      await js(`MC.undo()`);
      // atalho C divide
      await js(`MC.state.selection.clear(); MC.emit('selection'); MC.seek(2)`);
      const n0 = await js(`MC.state.project.clips.length`);
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'c', bubbles: true }))`);
      const n1 = await js(`MC.state.project.clips.length`);
      console.log('tecla C dividiu:', n0, '->', n1);
      if (n1 !== n0 + 1) errors.push('tecla C não dividiu');
      await js(`MC.undo()`);
      const z0 = await js(`MC.state.zoom`);
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: '+', shiftKey: true, bubbles: true }))`);
      const z1 = await js(`MC.state.zoom`);
      console.log('zoom com +:', z0, '->', z1);
      if (!(z1 > z0)) errors.push('tecla + não aumentou o zoom');
      // prévia no meio da transição
      const T = await js(`MC.state.project.clips.find(c => c.transition).start`);
      await js(`MC.state.selection.clear(); MC.emit('selection'); document.querySelector('[data-panel="transitions"]').click(); MC.seek(${T} - 0.15)`);
      await wait(1500);
      await shot('03-transicao.png');
      await savePreview('prev-transicao.png');
      await js(`MC.seek(5.2)`);
      await wait(1200);
      await savePreview('prev-imagem.png');
      // medidor de áudio tocando
      await js(`MC.seek(0.5); MC.play()`);
      await wait(1500);
      const lv = await js(`MC.audioLevels()`);
      await shot('04-medidor.png');
      await js(`MC.pause()`);
      console.log('níveis do áudio:', JSON.stringify(lv));
      if (!lv || lv[0] < -40) errors.push('medidor sem sinal: ' + JSON.stringify(lv));
      // sobre e atalhos
      await js(`MC.openAbout()`);
      await wait(400);
      await shot('05-sobre.png');
      // o Sobre mostra a versão do package.json (a mesma que a busca de atualização compara)
      const pkgVersion = require('../package.json').version;
      const aboutText = await js(`document.getElementById('modalRoot').innerText`);
      if (!aboutText.includes('Versão ' + pkgVersion)) errors.push(`Sobre não mostra "Versão ${pkgVersion}": ${aboutText.slice(0, 120)}`);
      // licença: o Sobre cita a GPLv3 e tem os três links (licença, avisos de terceiros, código-fonte)
      if (!/GNU GPL versão 3/.test(aboutText)) errors.push('Sobre não cita a licença GPLv3');
      const legal = await js(`[...document.querySelectorAll('#aboutModal [data-ab="legal"]')].map((b) => b.dataset.kind).join(',')`);
      if (legal !== 'license,notices,source') errors.push('links da licença no Sobre: ' + legal);
      if (await js(`window.mc.openLegal('nada')`) !== false) errors.push('app:legal aceitou um tipo desconhecido');
      await js(`MC.openShortcuts()`);
      await wait(200);
      await js(`document.querySelector('[data-key="selectAll"]').click()`);
      await wait(200);
      await shot('06-atalhos.png');
      await js(`document.getElementById('modalRoot').innerHTML = ''`);
      // inspetor do texto (tarja) e painel Tela (botões liga/desliga)
      await js(`(() => { const t = MC.state.project.clips.find(c => c.type === 'text'); MC.state.selection = new Set([t.id]); MC.emit('selection'); document.querySelector('[data-panel="canvas"]').click(); })()`);
      await wait(300);
      await js(`document.getElementById('inspector').scrollTop = 99999`);
      await js(`document.body.style.setProperty('--tl-h', '420px')`);
      await wait(500);
      await shot('07-tela-texto.png');
      // exportação
      const out = path.join(outDir, 'export.mp4');
      const res = await js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 720);
        const textImages = await MC.prepareGraphics(p, W, H, 30);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(out)} }, textImages });
      })()`);
      console.log('exportação:', JSON.stringify(res).slice(0, 300));
      if (res.error) errors.push('exportação falhou: ' + res.details.slice(-600));
      fs.writeFileSync(path.join(outDir, 'T.txt'), String(T));
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.message);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
