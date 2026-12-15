'use strict';
/**
 * Teste da importação: o clipe entra na timeline na hora, o cartão e o clipe mostram
 * "Carregando…" enquanto as miniaturas são geradas, e depois aparecem miniaturas e barras.
 * Também confere o selo "Original" (vídeo leve, sem proxy) e a opção Proxy: Todos os vídeos.
 * Uso: npx electron test/ui-09-import.js <video-leve.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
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
      // sem cache de miniaturas de execuções anteriores
      const t0 = Date.now();
      await js(`MC.importFiles(${JSON.stringify([video])}, true).then(() => { window.__imported = Date.now(); })`);
      const tImport = Date.now() - t0;
      const now = await js(`(() => {
        const m = MC.state.project.media[0];
        const v = MC.state.visuals[m.id] || {};
        return { clips: MC.state.project.clips.length, loading: !!v.loading, strip: !!v.strip,
          card: !!document.querySelector('.media-card .thumb.loading-vis'),
          clip: !!document.querySelector('.clip.video.loading-vis') };
      })()`);
      ok('clipe entra na timeline logo após ler o arquivo', now.clips === 1, `${tImport} ms`);
      ok('cartão e clipe mostram "Carregando…" enquanto as miniaturas não chegam',
        (now.loading && now.card && now.clip) || now.strip, JSON.stringify(now));
      if (now.card) { await wait(60); await shot('01-carregando.png'); }
      // miniaturas e barras chegam
      let done = null;
      for (let i = 0; i < 120; i++) {
        done = await js(`(() => { const m = MC.state.project.media[0]; const v = MC.state.visuals[m.id] || {}; return { loading: !!v.loading, strip: !!v.strip, grid: !!v.grid, peaks: !!v.peaks }; })()`);
        if (!done.loading) break;
        await wait(250);
      }
      const tVis = Date.now() - t0;
      ok('miniaturas e barras prontas', done.strip && done.grid && done.peaks && !done.loading, `${JSON.stringify(done)} em ${tVis} ms`);
      await wait(400);
      const dom = await js(`({ thumbs: !!document.querySelector('.clip.video .thumbs'), bars: !!document.querySelector('.clip.video canvas.bars'),
        loadingLeft: !!document.querySelector('.loading-vis'), cardFrame: !!document.querySelector('.media-card .thumb .frame') })`);
      ok('timeline desenha miniaturas e barras, sem "Carregando…"', dom.thumbs && dom.bars && !dom.loadingLeft && dom.cardFrame, JSON.stringify(dom));
      // proxy automático: vídeo leve fica no original e o cartão diz isso
      for (let i = 0; i < 40 && (await js(`(Object.values(MC.proxies)[0] || {}).state`)) === 'checking'; i++) await wait(100);
      const auto = await js(`({ state: (Object.values(MC.proxies)[0] || {}).state, tag: (document.querySelector('.media-card .proxy-tag') || {}).textContent || null, mode: document.getElementById('proxyMode').value })`);
      ok('vídeo leve no automático: sem proxy, selo "Original"', auto.state === 'skip' && auto.tag === 'Original' && auto.mode === 'auto', JSON.stringify(auto));
      await shot('02-original.png');
      // Proxy: Todos os vídeos
      await js(`(() => { const s = document.getElementById('proxyMode'); s.value = 'all'; s.dispatchEvent(new Event('change')); })()`);
      let st = null;
      for (let i = 0; i < 240; i++) { st = await js(`Object.values(MC.proxies)[0] || null`); if (st && st.state === 'ready') break; await wait(500); }
      const pv = await js(`(() => { const m = MC.state.project.media[0]; return { preview: MC.previewPath(m), orig: m.path, saved: localStorage.getItem('mc.proxyMode') }; })()`);
      ok('Todos os vídeos gera o proxy do vídeo leve', st && st.state === 'ready' && /proxies/.test(st.file), JSON.stringify(st));
      ok('prévia passa a tocar o proxy e a escolha fica salva', pv.preview === st.file && pv.preview !== pv.orig && pv.saved === 'all', JSON.stringify(pv));
      await wait(600);
      await shot('03-todos-os-videos.png');
      // voltar para Só pesados: o proxy pronto continua valendo
      await js(`(() => { const s = document.getElementById('proxyMode'); s.value = 'auto'; s.dispatchEvent(new Event('change')); })()`);
      await wait(300);
      const back = await js(`({ state: (Object.values(MC.proxies)[0] || {}).state, saved: localStorage.getItem('mc.proxyMode') })`);
      ok('voltar para Só pesados mantém o proxy pronto', back.state === 'ready' && back.saved === 'auto', JSON.stringify(back));
      if (st && st.file) fs.rmSync(st.file, { force: true });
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
