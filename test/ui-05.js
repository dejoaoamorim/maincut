'use strict';
/**
 * Teste da interface da 0.5: legendas automáticas (gerar, estilo global, editar, exportar).
 * Uso: MAINCUT_ASR_MODEL=<pasta-do-modelo> npx electron test/ui-05.js <video-com-fala.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, outDir] = process.argv.slice(-2);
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
    // os diálogos de confirmação respondem "sim" sozinhos no teste
    const { dialog } = require('electron');
    dialog.showMessageBox = async () => ({ response: 0 });
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([video])}, true)`);
      await wait(2000);
      // um título comum não pode ir para a trilha de legendas
      await js(`document.querySelector('[data-panel="subtitles"]').click()`);
      await wait(800);
      await shot('01-legendas-painel.png');
      const t0 = Date.now();
      await js(`document.querySelector('[data-sub="generate"]').click()`);
      await wait(1500);
      await shot('02-gerando.png');
      for (let i = 0; i < 240; i++) {
        await wait(500);
        if (await js(`MC.state.project.clips.some(c => c.subtitle)`)) break;
      }
      const subs = await js(`MC.state.project.clips.filter(c => c.subtitle).sort((a,b)=>a.start-b.start).map(c => ({ s: c.start, l: c.length, t: c.text.content }))`);
      console.log(`${subs.length} legendas em ${((Date.now() - t0) / 1000).toFixed(1)} s`);
      subs.slice(0, 4).forEach((s) => console.log(' ', s.s.toFixed(2), JSON.stringify(s.t)));
      if (subs.length < 5) errors.push('poucas legendas: ' + subs.length);
      if (!subs.some((s) => /prefeitura/i.test(s.t))) errors.push('texto esperado não apareceu');
      // estilo global: amarelo, tarja, em cima
      await js(`(() => { const i = document.querySelector('[data-sstyle="color"]'); i.value = '#ffd400'; i.dispatchEvent(new Event('input', { bubbles: true })); i.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await js(`document.querySelector('[data-sflag-cb="bg"]').click()`);
      await wait(200);
      await js(`document.querySelector('[data-spos="0.14"]').click()`);
      await wait(200);
      const st = await js(`(() => { const c = MC.state.project.clips.filter(c => c.subtitle); return { colors: [...new Set(c.map(x => x.text.color))], bg: c.every(x => x.text.bg), ys: [...new Set(c.map(x => x.transform.y))] }; })()`);
      console.log('estilo:', JSON.stringify(st));
      if (st.colors.length !== 1 || st.colors[0] !== '#ffd400' || !st.bg || st.ys.length !== 1 || st.ys[0] !== 0.14) errors.push('estilo global não aplicou: ' + JSON.stringify(st));
      // voltar para baixo e editar o texto da segunda legenda pela lista
      await js(`document.querySelector('[data-spos="0.86"]').click()`);
      await wait(200);
      await js(`(() => { const ta = document.querySelectorAll('[data-subtext]')[1]; ta.focus(); ta.value = 'A Prefeitura de Manhuaçu anunciou'; ta.dispatchEvent(new Event('input', { bubbles: true })); ta.dispatchEvent(new Event('change', { bubbles: true })); ta.blur(); })()`);
      await wait(400);
      await shot('03-legendas-estilo.png');
      // desfazer volta o texto
      const edited = await js(`MC.state.project.clips.filter(c => c.subtitle).sort((a,b)=>a.start-b.start)[1].text.content`);
      if (!/Manhuaçu/.test(edited)) errors.push('edição pela lista não gravou: ' + edited);
      // título novo vai para outra trilha de texto
      const sameTrack = await js(`(() => { document.querySelector('[data-panel="text"]').click(); document.querySelector('[data-preset="0"]').click();
        const t = MC.selectedClips()[0]; const sub = MC.subTrack(); return t.trackId === sub.id; })()`);
      if (sameTrack) errors.push('título entrou na trilha de legendas');
      // inspetor de uma legenda mostra o aviso
      await js(`(() => { const c = MC.state.project.clips.filter(c => c.subtitle)[2]; MC.state.selection = new Set([c.id]); MC.emit('selection'); MC.seek(c.start + 0.2); })()`);
      await wait(800);
      await shot('04-inspetor-legenda.png');
      const note = await js(`!!document.querySelector('#inspector [data-act="openSubtitles"]')`);
      if (!note) errors.push('inspetor sem aviso de legenda');
      await js(`document.querySelector('#inspector [data-act="openSubtitles"]').click()`);
      await wait(300);
      // dividir de novo em 1 linha
      await js(`document.querySelector('[data-subopt="lines:1"]').click()`);
      await wait(200);
      await js(`document.querySelector('[data-sub="resplit"]').click()`);
      await wait(800);
      const one = await js(`MC.state.project.clips.filter(c => c.subtitle).map(c => c.text.content)`);
      console.log('1 linha:', one.length, 'legendas;', JSON.stringify(one.slice(0, 3)));
      if (one.some((t) => t.includes('\n')) || one.length <= subs.length) errors.push('redividir em 1 linha falhou');
      const stillYellow = await js(`MC.state.project.clips.filter(c => c.subtitle).every(c => c.text.color === '#ffd400' && c.text.bg)`);
      if (!stillYellow) errors.push('redividir perdeu o estilo');
      await js(`MC.seek(5.5)`);
      await wait(800);
      await shot('05-uma-linha.png');
      const prev = await js(`document.getElementById('preview').toDataURL('image/png')`);
      fs.writeFileSync(path.join(outDir, 'prev-5.5.png'), Buffer.from(prev.split(',')[1], 'base64'));
      // exportação (a trilha de legendas entra como lista do concat)
      const out = path.join(outDir, 'export.mp4');
      const res = await js(`(async () => {
        const p = MC.state.project; const { W, H } = MCEngine.outputSize(p.canvas, 720);
        const textImages = await MC.prepareGraphics(p, W, H, 30);
        return window.mc.runExport({ project: MC.clone(p), opts: { W, H, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', output: ${JSON.stringify(out)} }, textImages });
      })()`);
      console.log('exportação:', JSON.stringify(res).slice(0, 200));
      if (res.error) errors.push('exportação falhou: ' + res.details.slice(-800));
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
