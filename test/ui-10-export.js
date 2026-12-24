'use strict';
/**
 * Teste da janela Exportar: tamanho estimado ao lado da duração (muda com resolução, qualidade,
 * fps e formato), tamanho real e botão Fechar na caixa de sucesso, e a estimativa aprendendo
 * com a exportação feita.
 * Uso: npx electron test/ui-10-export.js <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

// 12 s (a estimativa só aprende com vídeos de 10 s ou mais)
const vid = path.join(outDir, 'entrada.mp4');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=12', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=12',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const est = () => js(`(document.getElementById('estLbl') || {}).textContent || null`);
    const toBytes = (s) => { const m = /([\d,]+)\s*(KB|MB|GB)/.exec(s || ''); return m ? Number(m[1].replace(',', '.')) * { KB: 1024, MB: 1048576, GB: 1073741824 }[m[2]] : NaN; };
    const setOpt = (k, v) => js(`(() => { const s = document.querySelector('[data-o="${k}"]'); s.value = ${JSON.stringify(String(v))}; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`localStorage.removeItem('mc.export'); localStorage.removeItem('mc.exportSizeFactor')`);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      for (let i = 0; i < 40 && (await js(`MC.state.project.clips.length`)) < 1; i++) await wait(250);

      // 1) janela Exportar com a estimativa
      await js(`MC.openExport()`);
      for (let i = 0; i < 40 && !(await est()); i++) await wait(250);
      const hint = await js(`document.getElementById('estLbl').closest('p').textContent`);
      ok('estimativa ao lado da duração', /Duração: .*Tamanho estimado: ≈ [\d,]+ (MB|GB)\..*Sem marca d'água/.test(hint), hint);
      await setOpt('encoder', 'libx264');
      await setOpt('res', 1080);
      const e1080 = toBytes(await est());
      await shot('01-exportar-estimativa.png');
      await setOpt('res', 480);
      const e480 = toBytes(await est());
      await setOpt('res', 2160);
      const e2160 = toBytes(await est());
      ok('muda com a resolução', e480 < e1080 && e1080 < e2160, `${e480} < ${e1080} < ${e2160}`);
      await setOpt('res', 1080);
      await setOpt('quality', 'leve');
      ok('muda com a qualidade', toBytes(await est()) < e1080);
      await setOpt('quality', 'alta');
      await setOpt('fps', 60);
      ok('muda com os quadros/s', toBytes(await est()) > e1080);
      await setOpt('fps', 30);
      await setOpt('format', 'mp3');
      const mp3 = await est();
      ok('só áudio também estima', toBytes(mp3) > 0 && toBytes(mp3) < e1080, mp3);
      await setOpt('format', 'mp4');
      await setOpt('res', 720);
      const before = toBytes(await est());
      await js(`document.querySelector('[data-x="close"]').click()`);

      // 2) exporta e confere a caixa de sucesso
      const out = path.join(outDir, 'saida.mp4');
      const res = await js(`MC.exportTo(${JSON.stringify(out)}, { format: 'mp4', res: 720, quality: 'alta', fps: 30, encoder: 'libx264' })`);
      ok('exportou', !res.error && fs.existsSync(out), res.error || '');
      const real = fs.statSync(out).size;
      ok('resultado traz o tamanho', res.bytes === real, `${res.bytes} / ${real}`);
      await wait(300);
      await shot('02-pronto-com-fechar.png');
      const btns = await js(`[...document.querySelectorAll('#modalRoot footer button')].map(b => b.textContent.trim())`);
      ok('botões Fechar, Mostrar na pasta e Abrir', JSON.stringify(btns) === JSON.stringify(['Fechar', 'Mostrar na pasta', 'Abrir']), btns.join(', '));
      const body = await js(`document.querySelector('#modalRoot .body').textContent`);
      ok('mostra o tamanho real', /ficou com [\d,]+ (KB|MB)/.test(body), body.trim().split('\n')[0]);
      await js(`document.querySelector('#modalRoot [data-x="done"]').click()`);
      await wait(200);
      ok('Fechar fecha a caixa', (await js(`document.getElementById('modalRoot').innerHTML`)) === '');

      // 3) a estimativa aprende com a exportação
      const factors = await js(`JSON.parse(localStorage.getItem('mc.exportSizeFactor') || '{}')`);
      ok('guardou a correção', factors['mp4|libx264'] > 0, JSON.stringify(factors));
      await js(`MC.openExport()`);
      await wait(400);
      const after = toBytes(await est());
      ok('estimativa corrigida chega perto do real', Math.abs(after - real) < Math.abs(before - real) && after / real > 0.7 && after / real < 1.4,
        `antes ${(before / 1048576).toFixed(1)} MB, depois ${(after / 1048576).toFixed(1)} MB, real ${(real / 1048576).toFixed(1)} MB`);
      await shot('03-estimativa-corrigida.png');
      await js(`document.querySelector('[data-x="close"]').click()`);

      // 4) timeline picotada em muitos clipes: sai em partes, com a mesma duração e o andamento só para a frente
      await js(`(() => {
        const p = MC.state.project, c = p.clips[0];
        p.clips = Array.from({ length: 24 }, (_, i) => ({ ...MC.clone(c), id: 'pic' + i, start: i * 0.5, inPoint: (i * 5 % 23) * 0.5, length: 0.5 }));
        window.__p = []; window.__off = window.mc.on('export:progress', (v) => window.__p.push(v));
      })()`);
      const many = path.join(outDir, 'picotado.mp4');
      const r2 = await js(`MC.exportTo(${JSON.stringify(many)}, { format: 'mp4', res: 480, quality: 'leve', fps: 30, encoder: 'libx264' })`);
      const info = r2.error ? {} : await ff.probe(many);
      ok('exporta muitos clipes em partes', !r2.error && Math.abs(info.duration - 12) < 0.1 && info.hasAudio, r2.error || String(info.duration));
      ok('o andamento não volta para trás', await js(`window.__off(), window.__p.length > 3 && window.__p.every((v, i, a) => !i || v >= a[i - 1])`));
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.message);
    }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS NO CONSOLE:\n' + errors.join('\n') : 'Sem erros no console.');
    const failed = errors.length || checks.some((c) => c.startsWith('FALHOU'));
    win.__allowClose = true;
    app.exit(failed ? 1 : 0);
  });
});

require('../main.js');
