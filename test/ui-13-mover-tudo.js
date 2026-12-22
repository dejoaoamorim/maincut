'use strict';
/**
 * Teste de mover a timeline inteira: botão ao lado do corte, tecla B, arraste (clipe, borda e área vazia),
 * limite no início, ímã, trilha bloqueada, marcas I/O, desfazer e sair da ferramenta.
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
    const starts = async () => (await js(`['t', 'v1', 'v2', 'a'].map((id) => MC.clipById(id).start)`));
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 0.02);
    const show = (a) => a.map((v) => v.toFixed(2)).join(' ');
    const isOn = () => js(`document.querySelector('[data-action="moveAll"]').classList.contains('on') && document.getElementById('lanes').classList.contains('move-all')`);
    const range = () => js(`JSON.stringify(MC.state.project.range || null)`);
    try {
      win.setSize(1600, 950);
      win.focus();
      await wait(800);
      // texto 3–5, vídeo 2–6 e 8–12, áudio 4–10 (formas e imagens sem arquivo bastam para a timeline)
      await js(`MC.edit((p) => {
        const id = (k) => p.tracks.find((t) => t.kind === k).id;
        const add = (cid, type, kind, start, length) => { const c = MC.makeClip(type, null, id(kind), start, { length }); c.id = cid; p.clips.push(c); };
        add('t', 'text', 'text', 3, 2); add('v1', 'video', 'video', 2, 4); add('v2', 'video', 'video', 8, 4); add('a', 'audio', 'audio', 4, 6);
      }); MC.state.zoom = 50; MC.state.snap = false; MC.emit('change'); MC.seek(0)`);
      const base = [3, 2, 8, 4];

      // 1) botão
      const order = (await js(`[...document.querySelectorAll('#tlToolbar [data-action]')].map((b) => b.dataset.action)`)).join();
      ok('botão ao lado do corte e das marcas', order.includes('markIn,markOut,clearMarks,split,moveAll'), order);
      ok('título mostra a tecla', (await js(`document.querySelector('[data-action="moveAll"]').title`)).endsWith('(B)'));
      const b = await js(`(() => { const r = document.querySelector('[data-action="moveAll"]').getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; })()`);
      await mouse('mouseDown', b.x, b.y); await mouse('mouseUp', b.x, b.y);
      ok('clique no botão liga', await isOn());

      // 2) arrastar um clipe leva todos; para trás também
      await js(`MC.state.selection = new Set(['v2']); MC.emit('selection')`);
      await drag(await at('v1'), 150, () => shot('01-movendo.png'));
      ok('para frente: todos andam 3 s', same(await starts(), base.map((v) => v + 3)), show(await starts()));
      ok('a seleção não muda', await js(`[...MC.state.selection].join() === 'v2'`));
      await drag(await at('a'), -200);
      ok('para trás: todos andam 4 s', same(await starts(), base.map((v) => v - 1)), show(await starts()));
      await key('Z', ['control']); await key('Z', ['control']);
      ok('um desfazer por arraste', same(await starts(), base), show(await starts()));
      await key('Y', ['control']);
      ok('refazer', same(await starts(), base.map((v) => v + 3)), show(await starts()));
      await key('Z', ['control']);

      // 3) borda do clipe não apara, área vazia também arrasta
      const len = await js(`MC.clipById('v1').length`);
      await drag({ x: (await at('v1', 0)).x + 3, y: (await at('v1')).y }, 50);
      ok('pela borda: move em vez de aparar', same(await starts(), base.map((v) => v + 1)) && (await js(`MC.clipById('v1').length`)) === len, show(await starts()));
      await key('Z', ['control']);
      await drag(await empty('v1', 7), 50);
      ok('pela área vazia: move sem retângulo', same(await starts(), base.map((v) => v + 1)), show(await starts()));
      await key('Z', ['control']);

      // 4) limite no início
      await drag(await at('v2'), -400);
      ok('para no início sem perder as distâncias', same(await starts(), base.map((v) => v - 2)), show(await starts()));
      await drag(await at('v2'), -100);
      ok('já no início: avisa e não mexe', same(await starts(), base.map((v) => v - 2)) && /já começa no início/.test(await js(`document.getElementById('toast').textContent`)));
      await key('Z', ['control']);
      ok('arraste sem efeito não entra no desfazer', same(await starts(), base), show(await starts()));

      // 5) ímã: o começo do clipe agarrado encosta no cursor
      await js(`MC.state.snap = true; MC.seek(9.1)`);
      await drag(await at('v2'), 50);
      ok('ímã no cursor', Math.abs((await starts())[2] - 9.1) < 1e-6, show(await starts()));
      await key('Z', ['control']);
      await js(`MC.state.snap = false`);

      // 6) marcas I/O acompanham
      await js(`MC.edit((p) => { p.range = { in: 1, out: 9 }; })`);
      await drag(await at('v1'), 100);
      ok('marcas I/O acompanham', (await range()) === '{"in":3,"out":11}', await range());
      await key('Z', ['control']);
      ok('desfazer volta clipes e marcas', (await range()) === '{"in":1,"out":9}' && same(await starts(), base), await range());
      await drag(await at('v1'), -100);
      ok('marca não passa do início', (await range()) === '{"in":0,"out":7}', await range());
      await key('Z', ['control']);
      await js(`MC.clearMarks()`);

      // 7) trilha bloqueada fica parada
      await js(`MC.edit((p) => { p.tracks.find((t) => t.kind === 'audio').locked = true; })`);
      await drag(await at('v1'), 100);
      ok('trilha com cadeado não anda', same(await starts(), [5, 4, 10, 4]), show(await starts()));
      await key('Z', ['control']); await key('Z', ['control']);

      // 8) clique sem arrastar só leva o cursor
      const p = await empty('v1', 5);
      await mouse('mouseDown', p.x, p.y); await mouse('mouseUp', p.x, p.y);
      ok('clique leva o cursor', Math.abs((await js(`MC.state.time`)) - 5) < 0.05 && same(await starts(), base));

      // 9) B e Esc; desligada, tudo como antes
      await key('B');
      ok('B desliga', !(await isOn()));
      await drag(await at('v2'), 50);
      ok('desligada: só o clipe arrastado anda', same(await starts(), [3, 2, 9, 4]), show(await starts()));
      await key('Z', ['control']);
      await key('B');
      ok('B liga', await isOn());
      await key('Escape');
      ok('Esc desliga', !(await isOn()));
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
