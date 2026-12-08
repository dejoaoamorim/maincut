'use strict';
/**
 * Teste do salvamento automático e da recuperação após travamento.
 * Uso: npx electron test/ui-09-autosave.js <recuperar|descartar|travar> <pasta-de-saida>
 * travar: edita, derruba a tela de propósito e confere o aviso ao recarregar.
 * Simula uma sessão que caiu deixando a cópia de segurança e responde ao aviso.
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [mode, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
const userData = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-'));
app.setPath('userData', userData);
const recFile = path.join(userData, 'autosave', 'recuperacao.json');
const readRec = () => { try { return JSON.parse(fs.readFileSync(recFile, 'utf8')); } catch (_) { return null; } };

// sessão anterior que caiu: deixou a cópia de segurança
const crashed = {
  version: 1, timelines: [{ id: 'tl1', name: 'Timeline 1' }], activeTimeline: 'tl1', name: 'Jornal da tarde',
  canvas: { w: 1920, h: 1080, preset: '16:9', bg: '#000000', bgBlur: false, fps: 30, auto: true },
  media: [], tracks: [{ id: 'tx', kind: 'text', name: 'Texto 1' }, { id: 'v1', kind: 'video', name: 'Vídeo 1' }], clips: [],
};
fs.mkdirSync(path.dirname(recFile), { recursive: true });
fs.writeFileSync(recFile, JSON.stringify({ version: 1, savedAt: Date.now() - 120000, path: null, name: crashed.name, data: JSON.stringify(crashed) }));

// respostas automáticas para as caixas de diálogo
const asked = [];
dialog.showMessageBox = async (_w, opts) => {
  asked.push(opts.message + ' | ' + (opts.detail || '').replace(/\n/g, ' '));
  if (/fechado de forma inesperada/.test(opts.message)) return { response: mode === 'descartar' ? 1 : 0 };
  return { response: 1 }; // "Não salvar" ao fechar
};
const savedPath = path.join(userData, 'salvo.maincut');
dialog.showSaveDialog = async () => ({ canceled: false, filePath: savedPath });

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
function finish() {
  fs.writeFileSync(path.join(outDir, `resultado-${mode}.txt`), checks.join('\n') + '\n\nErros:\n' + (errors.join('\n') || 'nenhum') + '\n');
  console.log(checks.join('\n'));
  console.log('erros:', errors.length ? errors : 'nenhum');
  app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
}
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      await wait(1500);
      ok('aviso de recuperação aparece ao abrir', asked.length === 1 && /fechado de forma inesperada/.test(asked[0]) && /Jornal da tarde/.test(asked[0]), asked[0]);
      const st = await js(`({ name: MC.state.project.name, dirty: MC.state.dirty, path: MC.state.path, title: document.title })`);
      if (mode === 'travar') {
        await js(`MC.edit(p => { p.name = 'Antes de travar'; })`);
        await js(`MC.autosave.now()`); await wait(300);
        asked.length = 0;
        const tCrash = Date.now();
        win.webContents.once('render-process-gone', (_e, d) => console.log(`tela caiu (${d.reason}) em ${Date.now() - tCrash} ms`));
        win.webContents.once('did-finish-load', async () => {
          console.log(`tela recarregou em ${Date.now() - tCrash} ms`);
          await wait(1500);
          ok('após a tela cair, recarrega e avisa', asked.length === 1 && /fechado de forma inesperada/.test(asked[0]), asked[0]);
          const name = await js(`MC.state.project.name`);
          ok('trabalho de antes da queda recuperado', name === 'Antes de travar', name);
          finish();
        });
        // derruba o processo da tela como um travamento real (falta de memória, driver…).
        // forcefullyCrashRenderer() não derruba nada no runner do GitHub (Ubuntu): a tela fica de pé
        // e nem 'render-process-gone' chega; matar o processo funciona igual no Linux e no Windows.
        process.kill(win.webContents.getOSProcessId(), 'SIGKILL');
        // numa máquina lenta (o CI) a tela nova pode levar bem mais que alguns segundos para subir
        setTimeout(() => { ok('tela recarregou em até 45 s', false); finish(); }, 45000);
        return;
      }
      if (mode === 'descartar') {
        ok('descartar abre projeto novo', st.name !== 'Jornal da tarde' && !st.dirty, JSON.stringify(st));
        ok('descartar apaga a cópia', !readRec());
        const kept = fs.readdirSync(path.dirname(recFile)).filter((f) => /^descartado-.*\.maincut$/.test(f));
        ok('descartar guarda uma cópia .maincut', kept.length === 1 && JSON.parse(fs.readFileSync(path.join(path.dirname(recFile), kept[0]), 'utf8')).name === 'Jornal da tarde', kept.join());
        // projeto novo sem alterações: nada é gravado
        await js(`MC.autosave.now()`); await wait(300);
        ok('sem alterações, nada é gravado', !readRec());
        // com alterações, grava
        await js(`MC.edit(p => { p.name = 'Novo editado'; })`);
        await js(`MC.autosave.now()`); await wait(300);
        ok('com alterações, grava a cópia', readRec() && JSON.parse(readRec().data).name === 'Novo editado');
        await shot(win, 'descartar.png');
        return finish();
      }
      ok('projeto recuperado e marcado como não salvo', st.name === 'Jornal da tarde' && st.dirty && st.title.startsWith('●'), JSON.stringify(st));
      ok('cópia continua até salvar', readRec() && JSON.parse(readRec().data).name === 'Jornal da tarde');
      await shot(win, 'recuperado.png');
      // edição nova: a próxima gravação automática traz a mudança
      await js(`MC.edit(p => { p.name = 'Jornal da tarde v2'; })`);
      await js(`MC.autosave.now()`); await wait(300);
      ok('gravação automática traz a última edição', JSON.parse(readRec().data).name === 'Jornal da tarde v2');
      const tip = await js(`document.getElementById('dirtyDot').title`);
      ok('bolinha mostra a hora da cópia', /cópia de segurança às \d\d:\d\d/.test(tip), tip);
      ok('intervalo automático de 30 s', (await js(`MC.autosave.interval`)) === 30000);
      // salvar apaga a cópia
      await js(`MC.saveProject(false)`); await wait(400);
      ok('salvar apaga a cópia', !readRec() && fs.existsSync(savedPath));
      // nova alteração: cópia guarda o caminho do arquivo salvo
      await js(`MC.edit(p => { p.name = 'Depois de salvar'; })`);
      await js(`MC.autosave.now()`); await wait(300);
      ok('cópia guarda o caminho do projeto', readRec() && readRec().path === savedPath, readRec() && readRec().path);
      // fechar normalmente (Não salvar): a cópia some
      win.on('closed', () => {
        ok('fechar normalmente apaga a cópia', !readRec());
        ok('perguntou se queria salvar ao fechar', asked.some((a) => /Salvar as alterações/.test(a)));
        finish();
      });
      win.close();
      setTimeout(() => { ok('janela fechou', false); finish(); }, 5000);
    } catch (e) {
      errors.push('teste: ' + (e.stack || e));
      finish();
    }
  });
});
async function shot(win, name) { fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG()); }
require('../main.js');
