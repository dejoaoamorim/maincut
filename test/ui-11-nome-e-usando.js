'use strict';
/**
 * Teste do nome do projeto (salvar, abrir, salvar como, desfazer) e do selo "Usando" no painel Mídia.
 * Uso: npx electron test/ui-11-nome-e-usando.js <a.mp4> <b.mp4> <img.png> <pasta-de-saida>
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [a, b, img, outDir] = process.argv.slice(-4);
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-'));
app.setPath('userData', tmp);
let savePath = null;
let openPath = null;
dialog.showSaveDialog = async () => ({ canceled: !savePath, filePath: savePath });
dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [openPath] });
dialog.showMessageBox = async () => ({ response: 1 }); // "Não salvar"
const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const click = async (action) => { await js(`document.querySelector('[data-action="${action}"]').click()`); await wait(500); };
    const type = (v) => js(`(() => { const i = document.getElementById('projectName'); i.value = ${JSON.stringify(v)}; i.dispatchEvent(new Event('change')); })()`);
    const nameIs = async (label, want, dirty = false) => {
      const st = await js(`({ field: document.getElementById('projectName').value, title: document.title, name: MC.state.project.name })`);
      ok(label, st.field === want && st.name === want && st.title === (dirty ? '● ' : '') + want + ' — maincut', JSON.stringify(st));
    };
    // cartões com o selo visível, na ordem do painel
    const used = () => js(`[...document.querySelectorAll('.media-card')].map((c) => getComputedStyle(c.querySelector('.used-tag')).display !== 'none')`);
    const usedIs = async (label, want) => { const u = await used(); ok(label, JSON.stringify(u) === JSON.stringify(want), JSON.stringify(u)); };
    try {
      win.setSize(1600, 950);
      await wait(1000);

      // ---------- selo "Usando" ----------
      await js(`MC.importFiles(${JSON.stringify([a, b, img])}, false)`);
      await wait(1500);
      await usedIs('mídia só importada não mostra o selo', [false, false, false]);
      await js(`MC.addMediaToTimeline(MC.state.project.media[0], 0)`);
      await usedIs('adicionar à timeline mostra "Usando" só nesse arquivo', [true, false, false]);
      await shot('01-usando.png');
      await js(`MC.deleteSelected()`);
      await usedIs('excluir o clipe tira o selo', [false, false, false]);
      await js(`MC.undo()`);
      await usedIs('desfazer devolve o selo', [true, false, false]);
      await js(`MC.newTimeline()`); await wait(200);
      await usedIs('uso em outra timeline também conta', [true, false, false]);
      await js(`MC.edit((p) => { const g = MC.makeClip('group', null, p.tracks.find((t) => t.kind === 'text').id, 0); g.layers = [{ id: 'l1', type: 'image', mediaId: p.media[2].id, start: 0, length: 5, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0 }, opacity: 1 }]; p.clips.push(g); })`);
      await usedIs('imagem dentro de um grupo conta', [true, false, true]);

      // ---------- nome do projeto ----------
      const doc = path.join(tmp, 'DOC VEN JULIO MARIA.maincut');
      const copy = path.join(tmp, 'Versão 2.maincut');
      savePath = null;
      await click('save');
      await nameIs('cancelar o salvamento não muda o nome', 'Projeto sem título', true);
      savePath = doc;
      await click('save');
      await nameIs('salvar projeto novo mostra o nome do arquivo', 'DOC VEN JULIO MARIA');
      await shot('02-salvo.png');
      await js(`MC.undo()`);
      await nameIs('desfazer depois de salvar mantém o nome', 'DOC VEN JULIO MARIA', true);
      await js(`MC.redo()`);
      await click('save');
      savePath = copy;
      await click('saveAs');
      await nameIs('"Salvar como" passa para o nome do novo arquivo', 'Versão 2');
      await click('new');
      await nameIs('projeto novo volta para "Projeto sem título"', 'Projeto sem título');
      // projetos salvos em versões anteriores guardam "Projeto sem título" por dentro
      const old = JSON.parse(fs.readFileSync(doc, 'utf8'));
      old.name = 'Projeto sem título';
      fs.writeFileSync(doc, JSON.stringify(old));
      openPath = doc;
      await click('open');
      await nameIs('abrir projeto antigo mostra o nome do arquivo', 'DOC VEN JULIO MARIA');
      await usedIs('projeto aberto mostra o selo certo', [true, false, true]);
      await shot('03-aberto.png');
      // nome digitado à mão
      await type('Documentário do padre');
      await nameIs('nome digitado aparece e marca como não salvo', 'Documentário do padre', true);
      await click('save'); await click('new'); await click('open');
      await nameIs('nome digitado continua ao reabrir', 'Documentário do padre');
      savePath = copy;
      await click('saveAs'); await click('new');
      openPath = copy;
      await click('open');
      await nameIs('depois de "Salvar como", reabrir mostra o novo arquivo', 'Versão 2');
      await type('');
      await nameIs('apagar o nome volta para o do arquivo', 'Versão 2', true);
    } catch (e) {
      errors.push('teste: ' + (e.stack || e));
    }
    fs.writeFileSync(path.join(outDir, 'resultado.txt'), checks.join('\n') + '\n\nErros:\n' + (errors.join('\n') || 'nenhum') + '\n');
    console.log(checks.join('\n'));
    console.log('erros:', errors.length ? errors : 'nenhum');
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
