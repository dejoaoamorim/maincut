'use strict';
/**
 * Teste do trecho marcado com I e O: teclas, botões ao lado do corte, faixa na régua, desfazer,
 * marca por timeline, janela Exportar (trecho ou timeline inteira) e o arquivo exportado.
 * Uso: npx electron test/ui-12-trecho.js <pasta-de-saida>
 */
const { app, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

// 20 s: vermelho até 8 s, verde até 12 s, azul até o fim
const vid = path.join(outDir, 'entrevista.mp4');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=640x360:r=30:d=8', '-f', 'lavfi', '-i', 'color=c=lime:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=8',
  '-f', 'lavfi', '-i', 'sine=frequency=440:duration=20', '-filter_complex', '[0][1][2]concat=n=3[v]', '-map', '[v]', '-map', '3:a',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
/** Cor média [r, g, b] de uma região do quadro no tempo t. */
const color = (file, t, crop) => [...execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=${crop},scale=1:1:flags=area,format=rgb24`, '-f', 'rawvideo', '-'])];

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const key = async (keyCode, modifiers = []) => {
      win.webContents.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      win.webContents.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(120);
    };
    const click = async (sel) => {
      const p = await js(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      win.webContents.sendInputEvent({ type: 'mouseDown', button: 'left', clickCount: 1, ...p });
      win.webContents.sendInputEvent({ type: 'mouseUp', button: 'left', clickCount: 1, ...p });
      await wait(120);
    };
    const marks = async () => JSON.stringify((await js(`MC.state.project.range || null`)));
    const seek = (t) => js(`MC.seek(${t})`);
    try {
      win.setSize(1600, 950);
      win.focus();
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      for (let i = 0; i < 60 && (await js(`MC.state.project.clips.length`)) < 1; i++) await wait(250);
      await js(`MC.zoomFit()`);

      // 1) teclas I e O
      ok('sem marca, sem faixa nem botão de limpar', await js(`!document.querySelector('.range-band') && getComputedStyle(document.querySelector('[data-action="clearMarks"]')).display === 'none'`));
      await seek(7); await key('I');
      ok('I marca o início', (await marks()) === '{"in":7}', await marks());
      await seek(13); await key('O');
      ok('O marca o fim', (await marks()) === '{"in":7,"out":13}', await marks());
      const band = await js(`(() => { const b = document.querySelector('.range-band'); return [parseFloat(b.style.left) / MC.state.zoom, parseFloat(b.style.width) / MC.state.zoom]; })()`);
      ok('faixa na régua no lugar certo', Math.abs(band[0] - 7) < 0.01 && Math.abs(band[1] - 6) < 0.01, band.join(', '));
      const order = await js(`[...document.querySelectorAll('#tlToolbar [data-action]')].map((b) => b.dataset.action)`);
      ok('botões à esquerda do corte', order.join().includes('markIn,markOut,clearMarks,split'), order.join(' '));
      ok('título mostra a tecla', (await js(`document.querySelector('[data-action="markIn"]').title`)).endsWith('(I)'));
      await wait(600);
      await shot('01-trecho-marcado.png');

      // 2) desfazer, limpar e marcas invertidas
      await key('Z', ['control']);
      ok('desfazer tira a última marca', (await marks()) === '{"in":7}', await marks());
      await key('Y', ['control']);
      await seek(15); await key('I');
      ok('início depois do fim tira o fim antigo', (await marks()) === '{"in":15}', await marks());
      await key('X', ['control', 'shift']);
      ok('Ctrl+Shift+X limpa', (await marks()) === 'null' && await js(`!document.querySelector('.range-band')`), await marks());

      // 3) botões
      await seek(7); await click('[data-action="markIn"]');
      await seek(13); await click('[data-action="markOut"]');
      ok('botões marcam', (await marks()) === '{"in":7,"out":13}', await marks());

      // 4) digitando num campo, I e O são letras
      await seek(3);
      await js(`document.getElementById('projectName').focus()`);
      await key('i'); await key('o');
      await js(`document.getElementById('projectName').blur()`);
      ok('digitar num campo não marca', (await marks()) === '{"in":7,"out":13}', await marks());

      // 5) marcar enquanto toca não para a reprodução
      await seek(7); await js(`MC.togglePlay()`); await wait(500);
      await key('I');
      ok('marca durante a reprodução', (await js(`MC.state.playing`)) && JSON.parse(await marks()).in > 7, await marks());
      await js(`MC.pause()`);
      await seek(7); await key('I');

      // 6) cada timeline tem a sua marca, e ela vai no arquivo do projeto
      const first = await js(`MC.state.project.activeTimeline`);
      await js(`MC.newTimeline()`); await wait(200);
      ok('timeline nova sem marca', (await marks()) === 'null', await marks());
      await js(`MC.switchTimeline(${JSON.stringify(first)})`); await wait(200);
      ok('a marca volta com a timeline', (await marks()) === '{"in":7,"out":13}', await marks());
      await js(`MC.duplicateTimeline(${JSON.stringify(first)})`); await wait(200);
      await js(`MC.clearMarks()`);
      await js(`MC.switchTimeline(${JSON.stringify(first)})`); await wait(200);
      ok('limpar na cópia não mexe na original', (await marks()) === '{"in":7,"out":13}', await marks());

      // 7) texto animado que atravessa o começo do trecho: máquina de escrever de 5 s a partir de 5 s
      await js(`MC.edit((p) => {
        const t = p.tracks.find((x) => x.kind === 'text');
        const c = MC.makeClip('text', null, t.id, 5, { length: 12 });
        c.text.content = '████████████████'; c.text.size = 60; c.text.shadow = false;
        c.anim = { in: { type: 'typewriter', dur: 8 }, out: { type: 'none', dur: 0.5 } };
        p.clips.push(c);
      })`);

      // 8) janela Exportar
      await js(`localStorage.removeItem('mc.export')`);
      await key('E', ['control']);
      for (let i = 0; i < 80 && (await js(`document.querySelectorAll('[data-o="encoder"] option').length`)) < 2; i++) await wait(250);
      const text = () => js(`document.querySelector('#modalRoot .body').textContent`);
      ok('mostra o trecho e a duração dele', /Trecho marcado \(00:07\.00 a 00:13\.00\)/.test(await text()) && /Duração: 00:06\.00/.test(await text()));
      await shot('02-exportar-trecho.png');
      await js(`(() => { const s = document.querySelector('[data-part]'); s.value = 'whole'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      ok('dá para escolher a timeline inteira', /Duração: 00:20\.0/.test(await text()));
      await js(`(() => { const s = document.querySelector('[data-part]'); s.value = 'range'; s.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await js(`(() => { for (const [k, v] of [['res', 480], ['encoder', 'libx264']]) { const s = document.querySelector('[data-o="' + k + '"]'); s.value = v; s.dispatchEvent(new Event('change', { bubbles: true })); } })()`);

      // 9) exporta pelo botão e confere o arquivo
      const out = path.join(outDir, 'trecho.mp4');
      let suggested = '';
      dialog.showSaveDialog = async (_w, o) => { suggested = o.defaultPath; return { canceled: false, filePath: out }; };
      await js(`document.querySelector('#modalRoot [data-x="go"]').click()`);
      for (let i = 0; i < 240 && !/Pronto!|Não foi possível/.test(await js(`document.getElementById('modalRoot').textContent`)); i++) await wait(250);
      ok('nome sugerido diz o trecho', /trecho 00-07\.mp4$/.test(suggested), suggested);
      const info = await ff.probe(out);
      ok('arquivo com a duração do trecho', Math.abs(info.duration - 6) < 0.1 && info.hasAudio, `${info.duration} s`);
      const corner = '80:80:10:10';
      const cs = [0.1, 0.9, 1.2, 4.8, 5.2].map((t) => color(out, t, corner));
      const main = cs.map((c) => 'rgb'[c.indexOf(Math.max(...c))]).join('');
      ok('conteúdo certo: vermelho 1 s, verde 4 s, azul 1 s', main === 'rrggb', main);

      // o texto precisa estar no mesmo ponto da animação que na timeline inteira
      await js(`document.querySelector('#modalRoot [data-x="done"]').click()`);
      const all = path.join(outDir, 'inteira.mp4');
      const res = await js(`MC.exportTo(${JSON.stringify(all)}, { format: 'mp4', res: 480, fps: 30, encoder: 'libx264' }, true)`);
      ok('exportTo com a timeline inteira', !res.error && Math.abs((await ff.probe(all)).duration - 20) < 0.1, res.error);
      const width = '640:60:107:354';
      const same = [0, 2, 4].map((t) => [color(out, t + 0.01, width), color(all, 7 + t + 0.01, width)]);
      ok('texto animado igual ao da timeline inteira', same.every(([a, b]) => a.every((v, i) => Math.abs(v - b[i]) < 6)) , JSON.stringify(same));
      ok('o texto avança durante o trecho', JSON.stringify(same[1][0]) !== JSON.stringify(same[2][0]));

      // 10) sem marca exporta tudo
      await js(`document.getElementById('modalRoot').innerHTML = ''; MC.clearMarks(); MC.openExport()`);
      await wait(300);
      ok('sem marca, a janela é a de sempre', !(await js(`!!document.querySelector('[data-part]')`)) && /Duração: 00:20\.0/.test(await text()));
    } catch (e) { errors.push(String(e && e.stack || e)); }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console');
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
