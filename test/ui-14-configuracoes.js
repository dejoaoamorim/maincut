'use strict';
/**
 * Janela Configurações: placa de vídeo só na exportação (ligar, desligar, placa que falhou) e pasta dos proxies.
 * Um FFmpeg de mentira finge ter uma placa AMD que passa no teste de detecção e falha ao exportar.
 * Uso: npx electron test/ui-14-configuracoes.js <video-4k.mp4> <pasta-de-saida>   (Linux/macOS: usa um script sh)
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const [uhd, outArg] = process.argv.slice(-2);
const outDir = path.resolve(outArg);
fs.mkdirSync(outDir, { recursive: true });
const real = process.env.MAINCUT_FFMPEG || require('ffmpeg-static');
const triesFile = path.join(outDir, 'tentativas.txt');
const fake = path.join(outDir, 'ffmpeg-falso.sh');
fs.writeFileSync(fake, `#!/bin/sh
case "$*" in
  *h264_amf*-progress*) echo amf >> "${triesFile}"; echo "placa falhou" >&2; exit 1 ;;
  *h264_amf*) exit 0 ;;
esac
exec "${real}" "$@"
`, { mode: 0o755 });
process.env.MAINCUT_FFMPEG = fake;
const userData = fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-'));
app.setPath('userData', userData);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
const tries = () => { try { return fs.readFileSync(triesFile, 'utf8').trim().split('\n').length; } catch (_) { return 0; } };

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = async (name) => { await wait(300); fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG()); };
    const until = async (code, ms = 30000) => { for (let t = 0; t < ms; t += 100) { if (await js(code)) return true; await wait(100); } return false; };
    const click = (sel) => js(`document.querySelector(${JSON.stringify(sel)}).click()`);
    const text = (sel) => js(`(document.querySelector(${JSON.stringify(sel)}) || {}).textContent || ''`);
    const setMode = (v) => js(`(() => { const s = document.getElementById('proxyFolder'); s.value = '${v}'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const open = async () => { await click('[data-action="settings"]'); await until(`!!document.getElementById('proxyFolder')`); };
    const exp = async (file, enc) => {
      await js(`window.__r = null; MC.exportTo(${JSON.stringify(file)}, { format: 'mp4', res: 480, quality: 'leve', fps: 30, encoder: '${enc}' }).then((r) => { window.__r = r; }); 0`);
      await until(`window.__r`, 60000);
      await js(`document.getElementById('modalRoot').innerHTML = ''`);
      return js(`window.__r`);
    };
    const state = `(Object.values(MC.proxies)[0] || {}).state`;
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`localStorage.clear()`);
      ok('Configurações fica à esquerda de Sobre', await js(`document.querySelector('[data-action="settings"]').nextElementSibling.dataset.action === 'about'`));

      // pasta padrão
      await open();
      ok('padrão é a pasta do maincut', (await text('#proxyFolderPath')) === path.join(userData, 'proxies'), await text('#proxyFolderPath'));
      ok('mostra a placa encontrada', await until(`/Pronta para usar: AMD/.test((document.getElementById('gpuInfo') || {}).textContent)`), await text('#gpuInfo'));
      await shot('01-configuracoes.png');

      // ao lado do projeto
      await setMode('project');
      ok('avisa que o projeto ainda não foi salvo', await until(`/ainda não foi salvo/.test(document.getElementById('settingsModal').textContent)`, 5000));
      const proj = path.join(outDir, 'Meu projeto.maincut');
      await js(`MC.saveProjectAs(${JSON.stringify(proj)})`);
      await open();
      const beside = path.join(outDir, 'Proxies - Meu projeto');
      ok('mostra a pasta ao lado do projeto', (await text('#proxyFolderPath')) === beside);
      await shot('02-ao-lado-do-projeto.png');
      await click('#settingsModal footer button');
      await js(`MC.importFiles(${JSON.stringify([uhd])}, true)`);
      await until(`${state} === 'ready'`, 120000);
      const file = await js(`Object.values(MC.proxies)[0].file`);
      ok('proxy gravado ao lado do projeto', path.dirname(file) === beside && fs.existsSync(file), file);

      // outra pasta: cancelar mantém a opção, escolher cria a subpasta
      dialog.showOpenDialog = async () => ({ canceled: true, filePaths: [] });
      await open();
      await setMode('custom');
      await wait(400);
      ok('cancelar a escolha mantém a opção anterior', (await js(`document.getElementById('proxyFolder').value`)) === 'project');
      const hd = path.join(outDir, 'HD externo');
      fs.mkdirSync(hd);
      dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [hd] });
      await setMode('custom');
      await until(`!!document.querySelector('[data-cf="choose"]')`, 5000);
      ok('usa a pasta escolhida', (await text('#proxyFolderPath')) === path.join(hd, 'Proxies maincut'));

      // apagar: pede confirmação, a prévia volta ao original
      ok('mostra o espaço ocupado', /MB|KB/.test(await text('#proxyUsage')), await text('#proxyUsage'));
      await click('[data-cf="clear"]');
      ok('pede confirmação antes de apagar', fs.existsSync(file) && /Apagar os proxies/.test(await text('#proxyUsage')));
      await click('[data-cf="clearYes"]');
      await until(`/Nenhum proxy/.test(document.getElementById('proxyUsage').textContent)`, 5000);
      ok('apagou só o proxy', !fs.existsSync(file) && fs.existsSync(uhd));
      ok('prévia volta ao original', await js(`MC.previewPath(MC.state.project.media[0]) === MC.state.project.media[0].path`));

      // placa desligada: nem tenta usar, e a janela Exportar mostra o mesmo
      await click('#gpuExport');
      ok('mostra que está desligada', /Desligada/.test(await text('#gpuInfo')));
      await click('#settingsModal footer button');
      const r1 = await exp(path.join(outDir, 'sem-placa.mp4'), 'h264_amf');
      ok('desligada: exporta pelo processador sem tocar na placa', !r1.error && tries() === 0, JSON.stringify(r1));
      await click('[data-action="export"]');
      await until(`!!document.querySelector('[data-o="format"]')`);
      ok('Exportar mostra só o processador', await js(`!!document.getElementById('encOff') && !document.querySelector('[data-o="encoder"]')`));
      await shot('03-exportar-placa-desligada.png');
      await click('[data-x="close"]');

      // ligada de novo: usa a placa; ela falha, termina pelo processador e Configurações conta
      await open();
      await click('#gpuExport');
      await until(`/Pronta para usar/.test(document.getElementById('gpuInfo').textContent)`);
      await click('#settingsModal footer button');
      const r2 = await exp(path.join(outDir, 'com-placa.mp4'), 'auto');
      ok('ligada: tenta a placa e termina pelo processador', !r2.error && tries() === 1, JSON.stringify(r2));
      await open();
      await until(`/Fora do Automático/.test(document.getElementById('gpuInfo').textContent)`, 5000);
      ok('Configurações avisa da placa que falhou', /Fora do Automático: AMD/.test(await text('#gpuInfo')), await text('#gpuInfo'));
      await shot('04-placa-falhou.png');
      await click('[data-cf="gpuRetry"]');
      ok('Usar de novo devolve a placa', await until(`/Pronta para usar: AMD/.test(document.getElementById('gpuInfo').textContent)`, 5000));
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + (err.stack || err));
    }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS NO CONSOLE:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});

require('../main.js');
