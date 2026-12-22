'use strict';
/**
 * Teste do botão direito no painel Mídia: localizar arquivos movidos de pasta e apagar mídia do projeto.
 * Uso: npx electron test/ui-11-midia-faltando.js <a.mp4> <b.mp4> <img.png> <music.mp3> <pasta-de-saida>
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [a, b, img, music, outDir] = process.argv.slice(-5);
fs.mkdirSync(outDir, { recursive: true });
const tmp = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-'));
app.setPath('userData', path.join(tmp, 'dados'));
// cópias próprias, para mover de pasta sem mexer nas mídias dos outros testes
const antes = path.join(tmp, 'antes');
const depois = path.join(tmp, 'depois');
fs.mkdirSync(antes); fs.mkdirSync(depois);
const files = [a, b, img].map((f) => { const to = path.join(antes, path.basename(f)); fs.copyFileSync(f, to); return to; });
const moved = files.map((f) => path.join(depois, path.basename(f)));
const doc = path.join(tmp, 'Reportagem.maincut');
let pick = null; // arquivo escolhido na janela de localizar/abrir
let answer = 0;
const asked = [];
dialog.showSaveDialog = async () => ({ canceled: false, filePath: doc });
dialog.showOpenDialog = async () => ({ canceled: !pick, filePaths: [pick] });
dialog.showMessageBox = async (_w, o) => { asked.push(o.message + ' | ' + (o.detail || '')); return { response: answer }; };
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
    // botão direito no cartão i; devolve os itens do menu
    const menu = async (i) => {
      await js(`(() => { const c = document.querySelectorAll('.media-card')[${i}]; const r = c.getBoundingClientRect(); c.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: r.left + 60, clientY: r.top + 40 })); })()`);
      await wait(300);
      return js(`[...document.querySelectorAll('.ctx-menu button')].map((b) => ({ label: b.textContent, disabled: b.disabled }))`);
    };
    const choose = async (label) => { await js(`[...document.querySelectorAll('.ctx-menu button')].find((b) => b.textContent.startsWith(${JSON.stringify(label)})).click()`); await wait(1500); };
    const state = () => js(`({ paths: MC.state.project.media.map((m) => m.path), missing: MC.state.project.media.filter((m) => MC.state.missing.has(m.id)).length, cards: document.querySelectorAll('.media-card .missing').length, clips: MC.state.project.clips.length, dirty: MC.state.dirty, toast: document.getElementById('toast').textContent })`);
    // cor média do centro da prévia (preto = o vídeo não está aparecendo)
    const lit = () => js(`(() => { const c = document.querySelector('canvas#preview') || [...document.querySelectorAll('canvas')].sort((x, y) => y.width * y.height - x.width * x.height)[0]; const d = c.getContext('2d').getImageData(c.width / 2 - 20, c.height / 2 - 20, 40, 40).data; let s = 0; for (let i = 0; i < d.length; i += 4) s += d[i] + d[i + 1] + d[i + 2]; return s / (d.length / 4); })()`);
    try {
      win.setSize(1600, 950);
      await wait(1000);
      await js(`MC.importFiles(${JSON.stringify(files)}, false)`);
      await wait(1500);
      await js(`MC.addMediaToTimeline(MC.state.project.media[0], 0); MC.addMediaToTimeline(MC.state.project.media[1], 6); MC.seek(1)`);
      let items = await menu(0);
      ok('menu do botão direito: localizar (desligado, o arquivo existe) e apagar', items.length === 2 && items[0].label === 'Localizar arquivo…' && items[0].disabled && items[1].label === 'Apagar do projeto' && !items[1].disabled, JSON.stringify(items));
      await js(`MC.saveProject(false)`); await wait(300);

      // ---------- colega move os arquivos e reabre o projeto ----------
      files.forEach((f, i) => fs.renameSync(f, moved[i]));
      await js(`MC.openProjectPath(${JSON.stringify(doc)})`); await wait(1200);
      let st = await state();
      ok('arquivos movidos aparecem como faltando ao reabrir', st.missing === 3 && st.cards === 3, JSON.stringify(st));
      await js(`MC.edit((p) => { p.clips[1].start = 8; })`); // edição antes de localizar
      items = await menu(0);
      await shot('01-menu-faltando.png');
      ok('com o arquivo faltando, "Localizar arquivo…" fica ligado', !items[0].disabled, JSON.stringify(items));
      pick = music;
      await choose('Localizar');
      st = await state();
      ok('arquivo de outro tipo é recusado', st.missing === 3 && /outro tipo/.test(st.toast), st.toast);
      pick = moved[0];
      await menu(0);
      await choose('Localizar');
      st = await state();
      ok('localizar um acha os outros na mesma pasta', st.missing === 0 && st.cards === 0 && JSON.stringify(st.paths) === JSON.stringify(moved) && st.dirty && st.clips === 2, JSON.stringify(st));
      await js(`MC.seek(1)`); await wait(1200);
      const l = await lit();
      ok('a prévia volta a mostrar o vídeo', l > 30, 'brilho ' + Math.round(l));
      await shot('02-localizado.png');
      await js(`MC.undo()`); await wait(200);
      st = await state();
      const start = await js(`MC.state.project.clips[1].start`);
      ok('desfazer uma edição não perde o novo local', JSON.stringify(st.paths) === JSON.stringify(moved) && start === 6, JSON.stringify({ start, paths: st.paths }));
      await js(`MC.saveProject(false)`); await wait(300);
      await js(`MC.openProjectPath(${JSON.stringify(doc)})`); await wait(800);
      st = await state();
      ok('salvo e reaberto, nada mais falta', st.missing === 0, JSON.stringify(st));

      // ---------- movido com o projeto aberto ----------
      fs.renameSync(moved[1], files[1]);
      items = await menu(1);
      ok('arquivo movido com o projeto aberto já pode ser localizado', !items[0].disabled);
      fs.renameSync(files[1], moved[1]);
      items = await menu(1);
      st = await state();
      ok('arquivo devolvido ao lugar deixa de faltar', items[0].disabled && st.missing === 0);

      // ---------- apagar ----------
      asked.length = 0;
      await menu(2);
      await choose('Apagar');
      st = await state();
      ok('apagar mídia sem uso não pergunta nada', st.paths.length === 2 && !asked.length, JSON.stringify(st.paths));
      fs.renameSync(moved[0], files[0]); // agora a 1ª falta e está em uso
      answer = 1;
      await menu(0);
      await choose('Apagar');
      st = await state();
      ok('apagar mídia em uso pergunta antes; cancelar mantém', asked.length === 1 && /1 clipe/.test(asked[0]) && st.paths.length === 2 && st.clips === 2, asked[0]);
      answer = 0;
      await menu(0);
      await choose('Apagar');
      st = await state();
      ok('confirmar apaga a mídia faltando e os clipes dela', st.paths.length === 1 && st.clips === 1 && st.missing === 0, JSON.stringify(st));
      ok('o arquivo no computador continua lá', fs.existsSync(files[0]) && fs.existsSync(moved[2]));
      await js(`MC.undo()`); await wait(200);
      st = await state();
      ok('desfazer devolve a mídia, ainda marcada como faltando', st.paths.length === 2 && st.clips === 2 && st.missing === 1 && st.cards === 1, JSON.stringify(st));
      // imagem dentro de um grupo
      const left = await js(`(() => { const p = { activeTimeline: 'x', timelines: [], clips: [
        { id: '1', layers: [{ mediaId: 'm' }, { type: 'text' }] }, { id: '2', layers: [{ mediaId: 'm' }] }, { id: '3', mediaId: 'n', stabilized: { mediaId: 'm' } }] };
        MC.removeMediaEverywhere(p, 'm'); return p.clips; })()`);
      ok('apagar tira a imagem de dentro dos grupos', JSON.stringify(left) === JSON.stringify([{ id: '1', layers: [{ type: 'text' }] }, { id: '3', mediaId: 'n' }]), JSON.stringify(left));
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
