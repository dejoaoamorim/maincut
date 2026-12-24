'use strict';
/**
 * Teste de mover do clipe em diante: botões ao lado do corte (setinha e mover), teclas V e B, arraste (clipe,
 * borda e área vazia), limite para trás, ímã, trilha bloqueada, marcas I/O, desfazer e sair da ferramenta.
 * Uso: npx electron test/ui-13-mover-tudo.js <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);

app.on('browser-window-created', (_e, win) => {
  const wc = win.webContents;
  wc.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  wc.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await wc.capturePage()).toPNG());
    const js = (code) => wc.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const key = async (keyCode, modifiers = []) => {
      wc.sendInputEvent({ type: 'keyDown', keyCode, modifiers });
      wc.sendInputEvent({ type: 'keyUp', keyCode, modifiers });
      await wait(120);
    };
    const mouse = async (type, x, y) => { wc.sendInputEvent({ type, x, y, button: 'left', clickCount: type === 'mouseMove' ? 0 : 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] }); await wait(40); };
    const drag = async (p, dx, during) => {
      wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      await mouse('mouseDown', p.x, p.y);
      for (const k of [0.3, 0.7, 1]) await mouse('mouseMove', Math.round(p.x + dx * k), p.y);
      if (during) await during();
      await mouse('mouseUp', Math.round(p.x + dx), p.y);
      await wait(80);
    };
    // ponto do clipe `name` (f = fração da largura) e ponto vazio (tempo t) da trilha dele
    const at = (name, f = 0.5) => js(`(() => { const r = document.querySelector('.clip[data-id="${name}"]').getBoundingClientRect(); return { x: Math.round(r.left + r.width * ${f}), y: Math.round(r.top + r.height / 2) }; })()`);
    const empty = async (name, t) => ({ x: await js(`Math.round(document.getElementById('lanes').getBoundingClientRect().left + ${t} * MC.state.zoom)`), y: (await at(name)).y });
    const starts = async () => (await js(`['t', 'v1', 'v2', 'v3', 'a1', 'a2'].map((id) => MC.clipById(id).start)`));
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.02);
    const show = (a) => a.map((v) => v.toFixed(2)).join(' ');
    const isOn = () => js(`document.querySelector('[data-action="moveAll"]').classList.contains('on') && document.getElementById('lanes').classList.contains('move-all')`);
    const range = () => js(`JSON.stringify(MC.state.project.range || null)`);
    try {
      win.setSize(1600, 950);
      win.focus();
      await wait(800);
      // vídeo 2–6, 8–12 e 14–16; texto 9–11; áudio 4–10 (começa antes do v2 e toca por baixo dele) e 13–15
      await js(`MC.edit((p) => {
        const id = (k) => p.tracks.find((t) => t.kind === k).id;
        const add = (cid, type, kind, start, length) => { const c = MC.makeClip(type, null, id(kind), start, { length }); c.id = cid; p.clips.push(c); };
        add('t', 'text', 'text', 9, 2); add('v1', 'video', 'video', 2, 4); add('v2', 'video', 'video', 8, 4); add('v3', 'video', 'video', 14, 2);
        add('a1', 'audio', 'audio', 4, 6); add('a2', 'audio', 'audio', 13, 2);
      }); MC.state.zoom = 50; MC.state.snap = false; MC.emit('change'); MC.seek(0)`);
      const base = [9, 2, 8, 14, 4, 13]; // t v1 v2 v3 a1 a2
      const fwd = (d) => [9 + d, 2, 8 + d, 14 + d, 4 + d, 13 + d]; // do v2 em diante
      const selected = () => js(`[...MC.state.selection].sort().join()`);
      const toast = () => js(`document.getElementById('toast').textContent`);

      // 1) botões
      const order = (await js(`[...document.querySelectorAll('#tlToolbar [data-action]')].map((b) => b.dataset.action)`)).join();
      ok('setinha e mover ao lado do corte', order.includes('split,pointer,moveAll'), order);
      ok('títulos mostram as teclas', (await js(`['pointer', 'moveAll'].map((a) => document.querySelector('[data-action="' + a + '"]').title.slice(-3)).join()`)) === '(V),(B)');
      const click = async (a) => {
        const b = await js(`(() => { const r = document.querySelector('[data-action="${a}"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
        await mouse('mouseDown', b.x, b.y); await mouse('mouseUp', b.x, b.y);
      };
      const arrowOn = () => js(`document.querySelector('[data-action="pointer"]').classList.contains('on')`);
      ok('começa na setinha', (await arrowOn()) && !(await isOn()));
      await click('moveAll');
      ok('botão de mover liga e a setinha apaga', (await isOn()) && !(await arrowOn()));
      await click('pointer');
      ok('setinha volta ao normal', (await arrowOn()) && !(await isOn()));
      await click('pointer');
      ok('setinha de novo continua na setinha', await arrowOn());
      await click('moveAll');

      // 2) clicar no clipe do meio seleciona dele em diante, em todas as trilhas; arrastar leva o conjunto
      let p = await at('v2');
      await mouse('mouseDown', p.x, p.y); await mouse('mouseUp', p.x, p.y);
      ok('clique seleciona dali para frente', (await selected()) === 'a1,a2,t,v2,v3' && (await js('MC.state.time')) === 0, await selected());
      await drag(await at('v2'), 150, () => shot('01-movendo.png'));
      ok('para frente: do clipe em diante anda 3 s', same(await starts(), fwd(3)), show(await starts()));
      await drag(await at('v2'), -50);
      ok('para trás: anda 1 s', same(await starts(), fwd(2)), show(await starts()));
      await key('Z', ['control']); await key('Z', ['control']);
      ok('um desfazer por arraste', same(await starts(), base), show(await starts()));
      await key('Y', ['control']);
      ok('refazer', same(await starts(), fwd(3)), show(await starts()));
      await key('Z', ['control']);
      await drag(await at('a2'), 50);
      ok('pelo áudio: leva também o vídeo dali em diante', same(await starts(), [9, 2, 8, 15, 4, 14]), show(await starts()));
      await key('Z', ['control']);
      await drag(await at('v1'), 50);
      ok('pelo primeiro clipe: tudo anda', same(await starts(), base.map((v) => v + 1)), show(await starts()));
      await key('Z', ['control']);

      await drag(await at('a1'), 50);
      ok('pelo áudio que começa no meio do vídeo: leva o vídeo que está tocando', same(await starts(), base.map((v) => v + 1)), show(await starts()));
      await key('Z', ['control']);
      await js(`MC.edit((p) => { const c = MC.makeClip('audio', null, MC.clipById('a1').trackId, 1, { length: 3 }); c.id = 'a0'; p.clips.push(c); })`);
      await drag(await at('v2'), -50);
      ok('música encostada na anterior: não volta e diz qual trilha segura', same(await starts(), base) && /trilha Áudio 1 já encosta/.test(await toast()), await toast());
      await drag(await at('v2'), 50);
      ok('para frente leva a música e deixa a que já acabou', same(await starts(), fwd(1)) && (await js(`MC.clipById('a0').start`)) === 1, show(await starts()));
      await key('Z', ['control']); await key('Z', ['control']);

      // 3) borda do clipe não apara; área vazia vale do instante clicado em diante
      const len = await js(`MC.clipById('v2').length`);
      await drag({ x: (await at('v2', 0)).x + 3, y: (await at('v2')).y }, 50);
      ok('pela borda: move em vez de aparar', same(await starts(), fwd(1)) && (await js(`MC.clipById('v2').length`)) === len, show(await starts()));
      await key('Z', ['control']);
      await drag(await empty('v1', 7), 50);
      ok('pela área vazia: move dali em diante', same(await starts(), fwd(1)), show(await starts()));
      await key('Z', ['control']);

      // 4) para trás: encosta no clipe parado (v1 acaba em 6) sem sobrepor nem mudar distâncias
      await drag(await at('v2'), -300);
      ok('para ao encostar no clipe de trás', same(await starts(), fwd(-2)), show(await starts()));
      await drag(await at('v2'), -100);
      ok('já encostado: avisa e não mexe', same(await starts(), fwd(-2)) && /encosta/.test(await toast()), await toast());
      await key('Z', ['control']);
      ok('arraste sem efeito não entra no desfazer', same(await starts(), base), show(await starts()));
      await drag(await at('a2'), -300);
      ok('o limite vale para a trilha mais apertada', same(await starts(), [9, 2, 8, 12, 4, 11]), show(await starts()));
      await key('Z', ['control']);
      await drag(await at('v1'), -300);
      ok('o primeiro clipe para no início', same(await starts(), base.map((v) => v - 2)), show(await starts()));
      await key('Z', ['control']);

      // 5) ímã: o começo do clipe agarrado encosta no cursor e no clipe parado
      await js(`MC.state.snap = true; MC.seek(9.1)`);
      await drag(await at('v2'), 50);
      ok('ímã no cursor', Math.abs((await starts())[2] - 9.1) < 1e-6, show(await starts()));
      await key('Z', ['control']);
      await drag(await at('v2'), -96);
      ok('ímã no clipe de trás', Math.abs((await starts())[2] - 6) < 1e-6, show(await starts()));
      await key('Z', ['control']);
      await js(`MC.state.snap = false`);

      // 6) marcas I/O: só as que estão dali para frente acompanham
      await js(`MC.edit((p) => { p.range = { in: 1, out: 12 }; })`);
      await drag(await at('v2'), 100);
      ok('marca de fim acompanha, a de início fica', (await range()) === '{"in":1,"out":14}', await range());
      await key('Z', ['control']);
      ok('desfazer volta clipes e marcas', (await range()) === '{"in":1,"out":12}' && same(await starts(), base), await range());
      await js(`MC.edit((p) => { p.range = { in: 2, out: 8 }; })`);
      await drag(await at('v2'), 100);
      ok('trecho que acaba antes do clipe não muda', (await range()) === '{"in":2,"out":8}', await range());
      await key('Z', ['control']);
      await js(`MC.clearMarks()`);

      // 7) trilha bloqueada fica parada
      await js(`MC.edit((p) => { p.tracks.find((t) => t.kind === 'audio').locked = true; })`);
      await drag(await at('v2'), 100);
      ok('trilha com cadeado não anda', same(await starts(), [11, 2, 10, 16, 4, 13]), show(await starts()));
      await key('Z', ['control']); await key('Z', ['control']);

      // 8) clique num ponto vazio leva o cursor
      p = await empty('v1', 7);
      await mouse('mouseDown', p.x, p.y); await mouse('mouseUp', p.x, p.y);
      ok('clique no vazio leva o cursor', Math.abs((await js(`MC.state.time`)) - 7) < 0.05 && same(await starts(), base));
      p = await empty('v1', 17);
      await drag(p, 50);
      ok('nada dali para frente: avisa', same(await starts(), base) && /dali para frente/.test(await toast()), await toast());

      // 9) V, B e Esc; na setinha, tudo como antes
      await key('V');
      ok('V volta à setinha', (await arrowOn()) && !(await isOn()));
      await drag(await at('v2'), 50);
      ok('setinha: só o clipe arrastado anda', same(await starts(), [9, 2, 9, 14, 4, 13]), show(await starts()));
      await key('Z', ['control']);
      await key('B');
      ok('B liga', await isOn());
      await key('B');
      ok('B desliga', (await arrowOn()) && !(await isOn()));
      await key('B'); await key('Escape');
      ok('Esc desliga', (await arrowOn()) && !(await isOn()));
      await js(`document.getElementById('projectName').focus()`);
      await key('b');
      await js(`document.getElementById('projectName').blur()`);
      ok('digitar b num campo não liga', !(await isOn()));

      // 10) timeline vazia não quebra
      await js(`MC.edit((p) => { p.clips = []; }); MC.setMoveAll(true)`);
      const lane = await js(`(() => { const r = document.querySelector('.video-lane').getBoundingClientRect(); return { x: Math.round(r.left + 200), y: Math.round(r.top + 20) }; })()`);
      await drag(lane, 60);
      ok('timeline vazia avisa', /vazia/.test(await js(`document.getElementById('toast').textContent`)));
    } catch (e) { errors.push(String(e && e.stack || e)); }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console');
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
