'use strict';
/**
 * Teste dos proxies na interface: importa um vídeo 4K, espera a cópia leve, confere que a
 * prévia toca a cópia, que desligar "Proxy" volta para o original e que a exportação sai do original.
 * Uso: npx electron test/ui-09-proxy.js <video-4k.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [uhd, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');
const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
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
      await js(`MC.importFiles(${JSON.stringify([uhd])}, true)`);
      // enquanto gera: selo com a porcentagem
      let busy = null;
      for (let i = 0; i < 40 && !busy; i++) { busy = await js(`(document.querySelector('.media-card .proxy-tag.busy') || {}).textContent || null`); if (!busy) await wait(100); }
      if (busy) await shot('01-gerando-proxy.png');
      ok('painel mostra o progresso do proxy (ou ele ficou pronto antes)', !!busy || (await js(`!!document.querySelector('.media-card .proxy-tag')`)), busy || 'rápido demais');
      for (let i = 0; i < 240 && (await js(`(Object.values(MC.proxies)[0] || {}).state`)) !== 'ready'; i++) await wait(500);
      const st = await js(`Object.values(MC.proxies)[0]`);
      ok('proxy pronto', st && st.state === 'ready' && /proxies/.test(st.file), JSON.stringify(st));
      await js(`MC.seek(1.5)`); await wait(1500);
      const pv = await js(`(() => { const m = MC.state.project.media[0]; return { preview: MC.previewPath(m), orig: m.path }; })()`);
      ok('prévia toca a cópia leve', pv.preview !== pv.orig && pv.preview === st.file, JSON.stringify(pv));
      ok('projeto continua guardando o original', JSON.parse(await js(`JSON.stringify(MC.state.project.media[0].path)`)) === uhd);
      const px = await js(`(() => { const d = document.getElementById('preview'); const c = d.getContext('2d').getImageData(d.width / 2, d.height / 2, 1, 1).data; return [...c]; })()`);
      ok('prévia desenha o quadro', px.slice(0, 3).some((v) => v > 10), px.join(','));
      await shot('02-proxy-pronto.png');
      // tocar 1 s
      await js(`MC.togglePlay ? MC.togglePlay() : document.querySelector('[data-action="play"]').click()`); await wait(1200);
      await js(`MC.pause()`);
      const t = await js(`MC.state.time`);
      ok('reprodução anda com o proxy', t > 2, t.toFixed(2));
      // desligar Proxy: volta para o original
      await js(`(() => { const b = document.getElementById('useProxies'); b.checked = false; b.dispatchEvent(new Event('change')); })()`);
      await wait(800);
      const off = await js(`(() => { const m = MC.state.project.media[0]; return MC.previewPath(m) === m.path && !!document.querySelector('.media-card .proxy-tag.off'); })()`);
      ok('desligar Proxy volta ao original', off);
      await shot('03-proxy-desligado.png');
      await js(`(() => { const b = document.getElementById('useProxies'); b.checked = true; b.dispatchEvent(new Event('change')); })()`);
      // exportação: sai do original, em 4K
      const out = path.join(outDir, 'exportado.mp4');
      const r = await js(`(async () => {
        const p = MC.clone(MC.state.project);
        p.canvas = Object.assign({}, p.canvas, { w: 3840, h: 2160 });
        return window.mc.runExport({ project: p, opts: { W: 3840, H: 2160, fps: 30, format: 'mp4', quality: 'high', encoder: 'libx264', output: ${JSON.stringify(out)} }, textImages: {} });
      })()`);
      ok('exportação terminou', r && !r.error && fs.existsSync(out), JSON.stringify(r).slice(0, 300));
    } catch (e) {
      errors.push('teste: ' + (e.stack || e));
    }
    fs.writeFileSync(path.join(outDir, 'resultado.txt'), checks.join('\n') + '\n\nErros:\n' + (errors.join('\n') || 'nenhum') + '\n');
    console.log(checks.join('\n'));
    console.log('erros:', errors.length ? errors : 'nenhum');
    win.__allowClose = true;
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
