'use strict';
/** Teste da pasta de modelos da equipe. Uso: npx electron test/ui-07-shared.js <pasta-de-saida> */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = process.argv[process.argv.length - 1];
fs.rmSync(outDir, { recursive: true, force: true });
const team = path.join(outDir, 'Modelos da Tribuna');
fs.mkdirSync(team, { recursive: true });
app.setPath('userData', path.join(outDir, 'dados'));
const errors = [];
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [team] });
    dialog.showMessageBox = async () => ({ response: 0 });
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`document.querySelector('[data-panel="templates"]').click()`);
      await wait(500);
      await js(`document.querySelector('[data-tact="sharedChoose"]').click()`);
      await wait(800);
      // um pacote .gcpack solto na pasta (como se um colega tivesse colocado lá)
      const tpl = await js(`(() => { const t = MC.allTemplates().find(x => x.id === 'mc-redes'); return { ...MC.clone(t), id: 'x1', name: 'Instagram da Tribuna', builtin: false, category: 'Redes sociais' }; })()`);
      fs.writeFileSync(path.join(team, 'pacote.gcpack'), JSON.stringify({ maincut: 'gcpack', version: 1, templates: [tpl] }));
      // cria um grupo e salva para a equipe
      await js(`(async () => { const t = MC.allTemplates().find(x => x.id === 'mc-nome-cargo'); await MC.insertTemplate(t, { fields: { Nome: 'Repórter', Cargo: 'Tribuna do Leste' }, start: 0 }); })()`);
      await wait(300);
      await js(`MC.saveGroupAsTemplate(MC.selectedClips()[0])`);
      await wait(300);
      await js(`document.querySelector('[data-s-name]').value = 'Tarja Tribuna'; document.querySelector('[data-s="where:team"]').click(); document.querySelector('[data-s="ok"]').click()`);
      await wait(1500);
      await js(`document.querySelector('[data-tact="sharedRefresh"]').click()`);
      await wait(800);
      await shot('01-modelos-equipe.png');
      const files = fs.readdirSync(team);
      console.log('pasta da equipe:', files.join(', '));
      const list = await js(`MC.allTemplates().filter(t => t.shared).map(t => ({ name: t.name, readOnly: !!t.readOnly, design: t.group.design }))`);
      console.log('modelos da equipe:', JSON.stringify(list));
      if (!list.some((t) => t.name === 'Tarja Tribuna') || !list.some((t) => t.name === 'Instagram da Tribuna' && t.readOnly)) errors.push('modelos da equipe não apareceram');
      if (fs.readdirSync(path.join(outDir, 'dados', 'modelos')).length) errors.push('modelo da equipe foi salvo na pasta pessoal');
      // apagar para todos
      await js(`document.querySelector('.tpl-card .rm').click()`);
      await wait(800);
      const left = fs.readdirSync(team).filter((f) => f.endsWith('.json'));
      console.log('depois de apagar:', left.length, 'modelo(s) .json na pasta');
      if (left.length) errors.push('não apagou da pasta da equipe');
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
