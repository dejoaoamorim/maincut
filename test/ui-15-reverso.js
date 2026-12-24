'use strict';
/**
 * Teste do reverso: liga a opção na aba Velocidade, espera a cópia da prévia, confere que a imagem
 * anda para trás (parada, tocando, na transição e enquanto a cópia não existe), apara e divide o
 * clipe, desfaz e exporta. O vídeo de teste clareia com o tempo: o cinza diz o segundo do arquivo.
 * Uso: npx electron test/ui-15-reverso.js <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

const vid = path.join(outDir, 'rampa.mp4');
// 8 s: cinza de 20 a 220 (25 por segundo); o som também cresce
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', "color=c=black:s=640x360:r=30:d=8,format=yuv420p,geq=lum='16+(20+25*T)*219/255':cb=128:cr=128",
  '-f', 'lavfi', '-i', "aevalsrc='(0.02+0.1*t)*sin(2*PI*440*t)':d=8", '-c:v', 'libx264', '-crf', '8', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info != null ? ' — ' + info : ''}`);

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (code, ms = 20000) => { for (let i = 0; i < ms / 100; i++) { if (await js(code)) return true; await wait(100); } return false; };
    /** Segundo do arquivo que a prévia mostra, pelo cinza. */
    const shown = () => js(`(() => { const d = document.getElementById('preview'); const c = d.getContext('2d').getImageData(d.width / 2, d.height / 2, 1, 1).data; return (c[0] - 20) / 25; })()`);
    const at = async (t) => { await js(`MC.seek(${t})`); await wait(450); return shown(); };
    const near = (a, b, tol = 0.12) => Math.abs(a - b) <= tol;
    const clips = () => js(`MC.clone(MC.state.project.clips.filter(c => c.type === 'video').sort((a, b) => a.start - b.start))`);
    const ready = () => until(`MC.state.project.clips.filter(c => c.reverse).every(c => MC.reverseState(c).state === 'ready')`);
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      await until(`MC.state.project.clips.length === 1`);
      // usa o trecho de 1 a 7 s do arquivo
      await js(`MC.edit((p) => { const c = p.clips[0]; c.start = 0; c.inPoint = 1; c.length = 6; }); MC.state.selection = new Set([MC.state.project.clips[0].id]); MC.emit('selection')`);
      ok('normal: em 1 s mostra o segundo 2 do arquivo', near(await at(1), 2), (await shown()).toFixed(2));
      await until(`(MC.state.visuals[MC.state.project.media[0].id] || {}).peaks && !!document.querySelector('.clip .thumbs i')`);
      const pos = () => js(`[...document.querySelectorAll('.clip .thumbs i')].map(i => i.style.backgroundPosition)`);
      const rising = (list) => list.length > 3 && list.every((v, i) => !i || parseFloat(v) < parseFloat(list[i - 1])); // cada miniatura vem de um quadro mais adiante
      const before = await pos();

      // liga pela tela
      await js(`document.querySelector('#inspector [data-tab="velocidade"]').click()`);
      ok('a aba Velocidade tem a opção', await js(`!!document.querySelector('[data-sw="clipReverse"]')`));
      await js(`MC.seek(1)`);
      await js(`document.querySelector('[data-sw="clipReverse"]').click()`);
      const c0 = (await clips())[0];
      ok('liga o reverso, com o som junto e o mesmo trecho', c0.reverse === true && c0.audio.reverse === true && c0.inPoint === 1 && c0.length === 6);
      ok('a cópia da prévia fica pronta', await ready());
      await wait(500);
      ok('parado: em 1 s mostra o segundo 6', near(await shown(), 6), (await shown()).toFixed(2));
      for (const [t, want] of [[0, 7], [3, 4], [5.9, 1.1]]) { const v = await at(t); ok(`parado: em ${t} s mostra o segundo ${want}`, near(v, want), v.toFixed(2)); }
      ok('selo no clipe e aviso no painel', await js(`/reverso/.test(document.querySelector('.clip.video').textContent) && /pronta/.test(document.getElementById('revStatus').textContent)`));
      const after = await pos();
      ok('as miniaturas da timeline também se invertem', rising(before) && rising(after.slice().reverse()), `${before.join(' ')} x ${after.join(' ')}`);
      await at(1);
      await shot('01-reverso.png');

      // tocando
      await js(`MC.seek(0.5)`); await wait(500);
      await js(`MC.play()`);
      const seen = [];
      for (let i = 0; i < 8; i++) { await wait(220); seen.push(await js(`(() => { const d = document.getElementById('preview'); const c = d.getContext('2d').getImageData(d.width / 2, d.height / 2, 1, 1).data; return { t: MC.state.time, v: (c[0] - 20) / 25 }; })()`)); }
      await js(`MC.pause()`); await wait(400);
      ok('tocando: a imagem anda para trás', seen.every((s, i) => !i || s.v <= seen[i - 1].v + 0.05) && seen[0].v - seen[7].v > 0.8, seen.map((s) => s.v.toFixed(2)).join(' '));
      ok('tocando: no tempo certo', seen.slice(2).every((s) => near(s.v, 7 - s.t, 0.4)), seen.map((s) => (7 - s.t).toFixed(2)).join(' '));
      const pt = await js(`MC.state.time`);
      ok('ao pausar, o cursor e a imagem combinam', near(await shown(), 7 - pt), `${pt.toFixed(2)} s: ${(await shown()).toFixed(2)}`);

      // velocidade: continua começando no mesmo quadro
      await js(`document.querySelector('[data-act="speed:2"]').click()`);
      let c = (await clips())[0];
      ok('2x: usa o mesmo trecho em metade do tempo', near(c.length, 3, 0.01) && near(c.inPoint, 1, 0.01), JSON.stringify([c.inPoint, c.length]));
      ok('2x: em 1 s mostra o segundo 5', near(await at(1), 5), (await shown()).toFixed(2));
      await js(`MC.undo()`); await wait(200);

      // aparar a ponta esquerda (tira o fim do arquivo) e a direita (tira o começo)
      const trim = async (side, dx) => {
        const p = await js(`(() => { const r = document.querySelector('.clip.video .handle.${side}').getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
        const px = Math.round(dx * (await js(`MC.state.zoom`)));
        const send = (type, x) => win.webContents.sendInputEvent({ type, x, y: p.y, button: 'left', clickCount: 1 });
        send('mouseMove', p.x); await wait(60); send('mouseDown', p.x); await wait(60);
        for (let i = 1; i <= 5; i++) { send('mouseMove', p.x + Math.round((px * i) / 5)); await wait(40); }
        send('mouseUp', p.x + px); await wait(200);
      };
      await js(`MC.state.snap = false; MC.seek(3)`);
      await trim('l', 1);
      c = (await clips())[0];
      ok('aparar o começo tira o fim do trecho', near(c.start, 1, 0.05) && near(c.length, 5, 0.05) && near(c.inPoint, 1, 0.001), JSON.stringify([c.start, c.length, c.inPoint]));
      ok('aparado: o quadro no cursor não muda', near(await at(3), 4), (await shown()).toFixed(2));
      await trim('r', -1);
      c = (await clips())[0];
      ok('aparar o fim tira o começo do trecho', near(c.length, 4, 0.05) && near(c.inPoint, 2, 0.05), JSON.stringify([c.start, c.length, c.inPoint]));
      ok('aparado: o quadro no cursor continua o mesmo', near(await at(3), 4), (await shown()).toFixed(2));
      await trim('r', 5);
      c = (await clips())[0];
      ok('puxar o fim para no começo do arquivo', near(c.inPoint, 0, 0.001) && near(c.length, 6, 0.06), JSON.stringify([c.start, c.length, c.inPoint]));
      await js(`MC.undo(); MC.undo(); MC.undo()`); await wait(200);

      // dividir
      await js(`MC.seek(2)`); await js(`MC.split()`); await wait(200);
      let two = await clips();
      ok('dividir: cada parte fica com o seu trecho', two.length === 2 && near(two[0].inPoint, 5, 0.01) && near(two[1].inPoint, 1, 0.01), JSON.stringify(two.map((x) => [x.start, x.inPoint, x.length])));
      await ready();
      const v1 = await at(1), v3 = await at(3);
      ok('dividir: a imagem continua igual', near(v1, 6) && near(v3, 4), `${v1.toFixed(2)} ${v3.toFixed(2)}`);
      await js(`MC.undo()`); await wait(200);

      // sem a cópia, a prévia busca os quadros no arquivo
      await js(`void (window.__solta = MC.dropReverse())`);
      const slow = await at(2);
      ok('sem a cópia: os quadros vêm do arquivo', near(slow, 5), slow.toFixed(2));
      await js(`__solta()`);
      ok('a cópia volta do cache', await ready());

      // exportação
      const out = path.join(outDir, 'exportado.mp4');
      const r = await js(`MC.exportTo(${JSON.stringify(out)}, { format: 'mp4', res: 480, fps: 30, encoder: 'libx264' })`);
      ok('exportação terminou', r && !r.error && fs.existsSync(out), JSON.stringify(r).slice(0, 300));
      const buf = execFileSync(ff.FFMPEG, ['-v', 'error', '-i', out, '-vf', 'scale=2:2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      const g = (t) => (buf[Math.round(t * 30) * 12] - 20) / 25;
      ok('exportado de trás para frente', near(g(0), 7, 0.15) && near(g(3), 4, 0.15) && near(g(5.9), 1.1, 0.15), [0, 3, 5.9].map((t) => g(t).toFixed(2)).join(' '));
      await wait(500);
      ok('nada ficou para trás na pasta temporária', !fs.readdirSync(ff.WORK_DIR).some((d) => d.startsWith('export-') && fs.existsSync(path.join(ff.WORK_DIR, d, 'reverso-0.mp4'))));
      await js(`document.querySelector('[data-x="done"]').click()`);

      // desligar volta ao normal
      await js(`MC.state.selection = new Set([MC.state.project.clips.find(c => c.type === 'video').id]); MC.emit('selection')`);
      await js(`document.querySelector('[data-sw="clipReverse"]').click()`); await wait(300);
      c = (await clips())[0];
      ok('desligar volta ao normal', !c.reverse && !c.audio.reverse && near(await at(1), 2), (await shown()).toFixed(2));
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
