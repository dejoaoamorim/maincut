'use strict';
/**
 * Teste das trilhas: arrastar um clipe para além da última trilha cria uma nova
 * (vídeo e texto para cima, áudio para baixo) e o cadeado bloqueia a trilha.
 * Uso: npx electron test/ui-09-tracks.js <pasta-de-saida>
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

// mídias do teste: vídeo azul de 4 s com som e uma música de 4 s
const vid = path.join(outDir, 'azul.mp4'), mus = path.join(outDir, 'musica.mp3');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=4', mus]);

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
    const wc = win.webContents;
    const tracks = () => js(`MC.state.project.tracks.map(t => t.name)`);
    const trackOf = (id) => js(`MC.trackById(MC.clipById(${JSON.stringify(id)}).trackId).name`);
    const center = (sel) => js(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const laneBox = (name) => js(`(() => { const t = MC.state.project.tracks.find(t => t.name === ${JSON.stringify(name)}); const r = document.querySelector('.lane[data-track="' + t.id + '"]').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom) }; })()`);
    // arrasta com o mouse "de verdade", passando pelos pontos dados (só o y muda) e solta no último
    const drag = async (id, ys, beforeUp) => {
      const p = await center(`.clip[data-id="${id}"]`);
      wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      await wait(80);
      wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await wait(50);
      let y = p.y;
      for (let ty of ys) {
        if (typeof ty === 'function') ty = await ty();
        const steps = 6;
        for (let i = 1; i <= steps; i++) { wc.sendInputEvent({ type: 'mouseMove', x: p.x + 2, y: Math.round(y + ((ty - y) * i) / steps), button: 'left' }); await wait(30); }
        y = ty;
        await wait(80);
      }
      if (beforeUp) await beforeUp();
      wc.sendInputEvent({ type: 'mouseUp', x: p.x + 2, y, button: 'left', clickCount: 1 });
      await wait(250);
    };
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([vid, mus])}, true)`);
      for (let i = 0; i < 40 && (await js(`MC.state.project.clips.length`)) < 2; i++) await wait(250);
            await js(`MC.edit((p) => { const t = p.tracks.find(t => t.kind === 'text'); const c = MC.makeClip('text', null, t.id, 0); c.text.content = 'Título'; p.clips.push(c); })`);
      await wait(400);
      const ids = await js(`(() => { const c = MC.state.project.clips; return { v: c.find(x => x.type === 'video').id, a: c.find(x => x.type === 'audio').id, t: c.find(x => x.type === 'text').id }; })()`);
      const t0 = await tracks();
      console.log('trilhas no começo:', t0.join(', '));
      await shot('01-inicio.png');

      // ---------- vídeo: arrastar acima da trilha de vídeo mais alta cria o Vídeo 2 ----------
      const v1 = await laneBox('Vídeo 1');
      await drag(ids.v, [v1.top - 20], () => shot('02-arrastando-video-para-cima.png'));
      const t1 = await tracks();
      ok('vídeo para cima cria "Vídeo 2" acima do Vídeo 1', t1.includes('Vídeo 2') && t1.indexOf('Vídeo 2') === t1.indexOf('Vídeo 1') - 1, t1.join(', '));
      ok('o clipe foi para o Vídeo 2', (await trackOf(ids.v)) === 'Vídeo 2');
      await shot('03-video-2.png');
      await js(`MC.undo()`);
      await wait(200);
      ok('desfazer tira a trilha criada', (await tracks()).join() === t0.join() && (await trackOf(ids.v)) === 'Vídeo 1', (await tracks()).join(', '));

      // subir e voltar antes de soltar: nenhuma trilha nova fica
      await drag(ids.v, [v1.top - 20, async () => { const b = await laneBox('Vídeo 1'); return Math.round((b.top + b.bottom) / 2); }]);
      ok('subir e voltar não deixa trilha vazia', (await tracks()).join() === t0.join() && (await trackOf(ids.v)) === 'Vídeo 1', (await tracks()).join(', '));

      // ---------- texto: acima da trilha de texto mais alta cria o Texto 2 ----------
      const tx1 = await laneBox('Texto 1');
      await drag(ids.t, [tx1.top - 25]);
      const t2 = await tracks();
      ok('texto para cima cria "Texto 2" no topo', t2[0] === 'Texto 2' && (await trackOf(ids.t)) === 'Texto 2', t2.join(', '));

      // ---------- áudio: abaixo da última trilha de áudio cria o Áudio 2 ----------
      await js(`document.getElementById('tlScroll').scrollTop = 1e5`);
      await wait(200);
      const a1 = await laneBox('Áudio 1');
      await drag(ids.a, [a1.bottom + 20], () => shot('04-arrastando-audio-para-baixo.png'));
      const t3 = await tracks();
      ok('áudio para baixo cria "Áudio 2" no fim', t3[t3.length - 1] === 'Áudio 2' && (await trackOf(ids.a)) === 'Áudio 2', t3.join(', '));
      await shot('05-trilhas-novas.png');

      // ---------- cadeado ----------
      // volta o vídeo para o Vídeo 1 e põe outro clipe de vídeo no Vídeo 2
      await js(`(() => { const p = MC.state.project; const v1 = p.tracks.find(t => t.name === 'Vídeo 1'); MC.edit(() => { MC.clipById(${JSON.stringify(ids.v)}).trackId = v1.id; }); })()`);
      const v2id = await js(`(() => { const m = MC.state.project.media.find(m => m.type === 'video'); let v2; MC.edit((p) => { v2 = MC.addTrack(p, 'video'); }); return MC.addMediaToTimeline(m, 6, v2.id).id; })()`);
      await wait(300);
      const lockBtn = (name) => js(`(() => { const t = MC.state.project.tracks.find(t => t.name === ${JSON.stringify(name)}); const b = document.querySelector('.track-header[data-track="' + t.id + '"] button[data-tact="lock"]'); const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      const hasLock = await js(`(() => { const h = [...document.querySelectorAll('.track-header')]; return h.length && h.every(e => { const b = [...e.querySelectorAll('button')].map(b => b.dataset.tact); return b.includes('lock') && (b.indexOf('lock') < b.indexOf('hide') || !b.includes('hide')); }); })()`);
      ok('toda trilha tem cadeado (antes do olho)', hasLock);
      // seleciona o clipe do Vídeo 1 e bloqueia a trilha clicando no cadeado
      await js(`(() => { MC.state.selection = new Set([${JSON.stringify(ids.v)}]); MC.emit('selection'); })()`);
      const b = await lockBtn('Vídeo 1');
      wc.sendInputEvent({ type: 'mouseDown', x: b.x, y: b.y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: b.x, y: b.y, button: 'left', clickCount: 1 });
      await wait(300);
      const st = await js(`(() => { const t = MC.state.project.tracks.find(t => t.name === 'Vídeo 1'); const lane = document.querySelector('.lane[data-track="' + t.id + '"]'); return { locked: !!t.locked, cls: lane.classList.contains('locked-track'), stripes: getComputedStyle(lane, '::after').backgroundImage.includes('repeating-linear-gradient'), sel: MC.state.selection.has(${JSON.stringify(ids.v)}) }; })()`);
      ok('cadeado bloqueia a trilha e ela fica listrada', st.locked && st.cls && st.stripes, JSON.stringify(st));
      ok('clipe da trilha bloqueada sai da seleção', !st.sel);
      await shot('06-trilha-bloqueada.png');

      // arrastar o clipe bloqueado não o move nem o seleciona
      const vBefore = await js(`MC.clipById(${JSON.stringify(ids.v)}).start`);
      const vb = await laneBox('Vídeo 1');
      await drag(ids.v, [vb.top - 40]);
      const vAfter = await js(`({ start: MC.clipById(${JSON.stringify(ids.v)}).start, sel: MC.state.selection.has(${JSON.stringify(ids.v)}) })`);
      ok('clipe na trilha bloqueada não se mexe', vAfter.start === vBefore && !vAfter.sel && (await trackOf(ids.v)) === 'Vídeo 1', JSON.stringify(vAfter));
      // outro clipe não entra na trilha bloqueada
      await js(`(() => { MC.state.selection = new Set(); MC.emit('selection'); })()`);
      const v2lane = await trackOf(v2id);
      await drag(v2id, [Math.round((vb.top + vb.bottom) / 2)]);
      ok('clipe de outra trilha não entra na bloqueada', (await trackOf(v2id)) === v2lane, `${v2lane} -> ${await trackOf(v2id)}`);
      // Ctrl+A não pega o clipe bloqueado
      await js(`(() => { MC.state.selection = new Set(); MC.emit('selection'); })()`);
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'A', modifiers: ['control'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'A', modifiers: ['control'] });
      await wait(200);
      ok('Ctrl+A ignora a trilha bloqueada', !(await js(`MC.state.selection.has(${JSON.stringify(ids.v)})`)) && (await js(`MC.state.selection.size`)) > 0);
      // mídia nova pedida para a trilha bloqueada vai para outra
      const nid = await js(`(() => { const m = MC.state.project.media.find(m => m.type === 'video'); const t = MC.state.project.tracks.find(t => t.name === 'Vídeo 1'); return MC.addMediaToTimeline(m, 0, t.id).id; })()`);
      ok('mídia nova não cai na trilha bloqueada', (await trackOf(nid)) !== 'Vídeo 1', await trackOf(nid));
      await js(`MC.undo()`);
      // destravar volta ao normal
      const b2 = await lockBtn('Vídeo 1');
      wc.sendInputEvent({ type: 'mouseDown', x: b2.x, y: b2.y, button: 'left', clickCount: 1 });
      wc.sendInputEvent({ type: 'mouseUp', x: b2.x, y: b2.y, button: 'left', clickCount: 1 });
      await wait(300);
      const vb2 = await laneBox('Vídeo 1');
      const s0 = await js(`MC.clipById(${JSON.stringify(ids.v)}).start`);
      const p0 = await center(`.clip[data-id="${ids.v}"]`);
      wc.sendInputEvent({ type: 'mouseMove', x: p0.x, y: p0.y });
      wc.sendInputEvent({ type: 'mouseDown', x: p0.x, y: p0.y, button: 'left', clickCount: 1 });
      for (let i = 1; i <= 6; i++) { wc.sendInputEvent({ type: 'mouseMove', x: p0.x + i * 15, y: Math.round((vb2.top + vb2.bottom) / 2), button: 'left' }); await wait(30); }
      wc.sendInputEvent({ type: 'mouseUp', x: p0.x + 90, y: Math.round((vb2.top + vb2.bottom) / 2), button: 'left', clickCount: 1 });
      await wait(250);
      ok('desbloqueada, o clipe volta a se mexer', (await js(`MC.clipById(${JSON.stringify(ids.v)}).start`)) > s0 && !(await js(`document.querySelector('.locked-track')`)));
      await shot('07-desbloqueada.png');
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
