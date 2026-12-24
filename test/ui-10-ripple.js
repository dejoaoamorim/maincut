'use strict';
/**
 * Teste de edição na timeline:
 *  - botão direito: "Fechar espaço" num buraco e "Excluir e fechar espaço" (ripple delete) num clipe;
 *  - vários clipes selecionados sobem juntos de trilha (criando trilhas novas quando faltam);
 *  - ganho de volume até 400% (controle, prévia e exportação).
 * Uso: npx electron test/ui-10-ripple.js <pasta-de-saida>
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

const vid = path.join(outDir, 'azul.mp4'), mus = path.join(outDir, 'musica.mp3');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=blue:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'sine=frequency=660:duration=4', mus]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
const near = (a, b) => Math.abs(a - b) < 0.02;

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const wc = win.webContents;
    const J = JSON.stringify;
    const tracks = () => js(`MC.state.project.tracks.map(t => t.name)`);
    const trackOf = (id) => js(`MC.trackById(MC.clipById(${J(id)}).trackId).name`);
    const startOf = (id) => js(`MC.clipById(${J(id)}) ? MC.clipById(${J(id)}).start : null`);
    const center = (sel) => js(`(() => { const e = document.querySelector(${J(sel)}); if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
    const laneBox = (name) => js(`(() => { const t = MC.state.project.tracks.find(t => t.name === ${J(name)}); const r = document.querySelector('.lane[data-track="' + t.id + '"]').getBoundingClientRect(); return { top: Math.round(r.top), bottom: Math.round(r.bottom), mid: Math.round((r.top + r.bottom) / 2) }; })()`);
    const xAt = (t) => js(`(() => { const s = document.getElementById('tlScroll'); const r = s.getBoundingClientRect(); return Math.round(r.left - s.scrollLeft + ${t} * MC.state.zoom); })()`);
    const click = async (x, y, button = 'left', modifiers = []) => {
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      await wait(40);
      wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: 1, modifiers });
      await wait(30);
      wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: 1, modifiers });
      await wait(120);
    };
    const rightClick = async (x, y) => {
      await click(x, y, 'right');
      // garante o menu mesmo se o evento do sistema não chegar
      if (!(await js(`!!document.querySelector('.ctx-menu')`))) {
        await js(`document.elementFromPoint(${x}, ${y}).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: ${x}, clientY: ${y}, button: 2 }))`);
        await wait(100);
      }
    };
    const menuItems = () => js(`[...document.querySelectorAll('.ctx-menu button')].map(b => ({ t: b.textContent, d: b.disabled }))`);
    const clickMenu = async (re) => {
      const p = await js(`(() => { const b = [...document.querySelectorAll('.ctx-menu button')].find(b => ${re}.test(b.textContent)); if (!b) return null; const r = b.getBoundingClientRect(); return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) }; })()`);
      if (!p) throw new Error('item do menu não encontrado: ' + re);
      await click(p.x, p.y);
      await wait(200);
    };
    const drag = async (id, ys, dx = 2) => {
      const p = await center(`.clip[data-id="${id}"]`);
      wc.sendInputEvent({ type: 'mouseMove', x: p.x, y: p.y });
      await wait(80);
      wc.sendInputEvent({ type: 'mouseDown', x: p.x, y: p.y, button: 'left', clickCount: 1 });
      await wait(50);
      let y = p.y;
      for (let ty of ys) {
        if (typeof ty === 'function') ty = await ty();
        for (let i = 1; i <= 6; i++) { wc.sendInputEvent({ type: 'mouseMove', x: p.x + dx, y: Math.round(y + ((ty - y) * i) / 6), button: 'left' }); await wait(30); }
        y = ty;
        await wait(80);
      }
      wc.sendInputEvent({ type: 'mouseUp', x: p.x + dx, y, button: 'left', clickCount: 1 });
      await wait(250);
    };
    // três clipes do vídeo azul no Vídeo 1, com buracos: A 0–1,5  B 2,5–4  C 5–6,5
    const layout = (starts) => js(`(() => {
      const p = MC.state.project; const m = p.media.find(m => m.type === 'video'); const v1 = p.tracks.find(t => t.name === 'Vídeo 1');
      MC.edit((pp) => { pp.clips = pp.clips.filter(c => c.type !== 'video'); pp.tracks = pp.tracks.filter(t => t.kind !== 'video' || t === v1); });
      const ids = ${J(starts)}.map(s => { const c = MC.addMediaToTimeline(m, s, v1.id); MC.edit(() => { c.length = 1.5; }); return c.id; });
      MC.state.selection = new Set(); MC.emit('selection'); MC.zoomFit && MC.zoomFit();
      return ids;
    })()`);
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${J([vid, mus])}, true)`);
      for (let i = 0; i < 40 && (await js(`MC.state.project.clips.length`)) < 2; i++) await wait(250);
      const aud = await js(`MC.state.project.clips.find(c => c.type === 'audio').id`);

      // ---------- fechar espaço (botão direito no buraco) ----------
      let [A, B, C] = await layout([0, 2.5, 5]);
      await wait(400);
      const v1 = await laneBox('Vídeo 1');
      await rightClick(await xAt(2), v1.mid);
      const items = await menuItems();
      ok('botão direito no buraco mostra "Fechar espaço"', items.some((i) => /Fechar espaço/.test(i.t) && !i.d), JSON.stringify(items));
      await shot('01-menu-fechar-espaco.png');
      await clickMenu('/Fechar espaço/');
      ok('fechar espaço puxa os clipes seguintes', near(await startOf(A), 0) && near(await startOf(B), 1.5) && near(await startOf(C), 4), `${await startOf(B)}, ${await startOf(C)}`);
      // depois do último clipe não há espaço para fechar
      await rightClick(await xAt(7), v1.mid);
      ok('depois do último clipe o item fica desligado', (await menuItems()).every((i) => i.d));
      await js(`document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))`);
      await wait(100);

      // ---------- excluir e fechar espaço (botão direito no clipe) ----------
      const pb = await center(`.clip[data-id="${B}"]`);
      await rightClick(pb.x, pb.y);
      const it2 = await menuItems();
      ok('botão direito no clipe mostra "Excluir e fechar espaço"', it2.some((i) => /Excluir e fechar espaço/.test(i.t)), JSON.stringify(it2.map((i) => i.t)));
      await shot('02-menu-clipe.png');
      await clickMenu('/Excluir e fechar espaço/');
      ok('ripple delete apaga o clipe e puxa o próximo', (await startOf(B)) === null && near(await startOf(C), 2.5), `C em ${await startOf(C)}`);
      await shot('03-depois-ripple.png');
      // atalho Shift+Delete
      await js(`(() => { MC.state.selection = new Set([${J(A)}]); MC.emit('selection'); })()`);
      wc.sendInputEvent({ type: 'keyDown', keyCode: 'Delete', modifiers: ['shift'] });
      wc.sendInputEvent({ type: 'keyUp', keyCode: 'Delete', modifiers: ['shift'] });
      await wait(200);
      ok('Shift+Delete faz o mesmo', (await startOf(A)) === null && near(await startOf(C), 1), `C em ${await startOf(C)}`);
      await js(`MC.undo()`); await wait(100);
      ok('desfazer devolve o clipe', near(await startOf(A), 0) && near(await startOf(C), 2.5));

      // trilha com vários clipes depois do buraco: ela encosta e as outras trilhas recuam o mesmo tanto
      {
        const ids = await layout([0, 2.5, 5, 7.5, 10]);
        // Vídeo 2: um clipe que atravessa o corte (fica parado) e outro depois dele (recua)
        const [cross, after] = await js(`(() => { const m = MC.state.project.media.find(m => m.type === 'video'); let v2; MC.edit((p) => { v2 = MC.addTrack(p, 'video'); });
          const a = MC.addMediaToTimeline(m, 1, v2.id); const b = MC.addMediaToTimeline(m, 6, v2.id); MC.edit(() => { a.length = 2; b.length = 1.5; }); return [a.id, b.id]; })()`);
        const audBefore = await startOf(aud);
        await wait(400);
        const lb = await laneBox('Vídeo 1');
        await rightClick(await xAt(2), lb.mid);
        await clickMenu('/Fechar espaço/');
        const st = [];
        for (const id of ids) st.push(await startOf(id));
        ok('fechar espaço leva todos os clipes seguintes da trilha', near(st[0], 0) && near(st[1], 1.5) && near(st[2], 4) && near(st[3], 6.5) && near(st[4], 9), st.join(', '));
        ok('outra trilha: o clipe que atravessa o corte fica parado', near(await startOf(cross), 1), String(await startOf(cross)));
        ok('outra trilha: o que vem depois recua o mesmo tanto', near(await startOf(after), 5), String(await startOf(after)));
        ok('trilha de áudio recua o mesmo tanto', near(await startOf(aud), audBefore - 1), `${audBefore} -> ${await startOf(aud)}`);
        await shot('01b-varios-clipes.png');
        await js(`MC.undo()`); await wait(150);
        // sem espaço numa outra trilha: ela recua só até encostar, sem sobrepor
        await js(`MC.edit(() => { MC.clipById(${J(after)}).start = 3.2; })`);
        await wait(200);
        await rightClick(await xAt(2), lb.mid);
        await clickMenu('/Fechar espaço/');
        const toast = await js(`(document.getElementById('toast') || {}).textContent || ''`);
        ok('sem espaço: recua só até encostar', near(await startOf(after), 3) && near(await startOf(ids[1]), 1.5), `${await startOf(after)} | ${toast}`);
        ok('aviso diz qual trilha não tinha espaço', /Vídeo 2/.test(toast), toast);
        await js(`MC.undo()`); await wait(150);
        // excluir e fechar espaço no primeiro clipe: a trilha inteira anda e as outras recuam 1,5 s
        await js(`MC.edit(() => { MC.clipById(${J(after)}).start = 6; MC.clipById(${J(cross)}).start = 4; })`);
        await js(`(() => { MC.state.selection = new Set([${J(ids[0])}]); MC.emit('selection'); MC.rippleDeleteSelected(); })()`);
        const st2 = [];
        for (const id of ids.slice(1)) st2.push(await startOf(id));
        ok('excluir e fechar espaço leva a trilha inteira', near(st2[0], 1) && near(st2[1], 3.5) && near(st2[2], 6) && near(st2[3], 8.5), st2.join(', '));
        ok('e as outras trilhas recuam o mesmo tanto', near(await startOf(cross), 2.5) && near(await startOf(after), 4.5), `${await startOf(cross)}, ${await startOf(after)}`);
      }

      // ---------- vários clipes da mesma trilha sobem juntos (cria o Vídeo 2) ----------
      [A, B, C] = await layout([0, 2.5, 5]);
      await wait(400);
      const pa = await center(`.clip[data-id="${A}"]`), pB = await center(`.clip[data-id="${B}"]`);
      await click(pa.x, pa.y);
      await click(pB.x, pB.y, 'left', ['control']);
      ok('Ctrl+clique seleciona dois clipes', (await js(`MC.state.selection.size`)) === 2);
      await drag(A, [(await laneBox('Vídeo 1')).top - 20]);
      const t1 = await tracks();
      ok('dois clipes da mesma trilha sobem juntos para um Vídeo 2 novo', (await trackOf(A)) === 'Vídeo 2' && (await trackOf(B)) === 'Vídeo 2' && (await trackOf(C)) === 'Vídeo 1', `${t1.join(', ')} | A ${await trackOf(A)} B ${await trackOf(B)} C ${await trackOf(C)}`);
      ok('posições no tempo mantidas', near(await startOf(A), 0) && near(await startOf(B), 2.5));
      await shot('04-dois-clipes-subiram.png');

      // ---------- clipes em trilhas diferentes: sobem juntos, criando o Vídeo 3 ----------
      // agora B está no Vídeo 2 e C no Vídeo 1: arrastar C para o Vídeo 2 leva B para um Vídeo 3 novo
      await js(`(() => { MC.state.selection = new Set([${J(B)}, ${J(C)}]); MC.emit('selection'); })()`);
      await wait(150);
      await drag(C, [async () => (await laneBox('Vídeo 2')).mid]);
      const t2 = await tracks();
      ok('clipes em trilhas diferentes sobem juntos e criam o Vídeo 3', (await trackOf(C)) === 'Vídeo 2' && (await trackOf(B)) === 'Vídeo 3' && t2.indexOf('Vídeo 3') === t2.indexOf('Vídeo 2') - 1, `${t2.join(', ')} | B ${await trackOf(B)} C ${await trackOf(C)}`);
      await shot('05-trilhas-diferentes.png');
      // descer de volta: os dois descem uma trilha
      await drag(C, [async () => (await laneBox('Vídeo 1')).mid]);
      ok('os dois descem juntos', (await trackOf(C)) === 'Vídeo 1' && (await trackOf(B)) === 'Vídeo 2', `B ${await trackOf(B)} C ${await trackOf(C)}`);
      // subir e voltar no mesmo arraste não deixa trilha nova vazia
      const before = (await tracks()).join();
      await drag(B, [async () => (await laneBox('Vídeo 3')).top - 30, async () => (await laneBox('Vídeo 2')).mid]);
      ok('subir e voltar no mesmo arraste não deixa trilha vazia', (await tracks()).join() === before && (await trackOf(B)) === 'Vídeo 2', (await tracks()).join(', '));
      // não passa abaixo do Vídeo 1
      await drag(C, [async () => (await laneBox('Áudio 1')).mid]);
      ok('vídeo não desce para a trilha de áudio', (await trackOf(C)) === 'Vídeo 1' && (await trackOf(B)) === 'Vídeo 2');

      // ---------- ganho até 400% ----------
      await js(`(() => { MC.state.selection = new Set([${J(aud)}]); MC.emit('selection'); })()`);
      await wait(300);
      const mx = await js(`(() => { const r = document.querySelector('input[data-ctl="volume"]'); return r ? Number(r.max) : null; })()`);
      ok('controle de volume vai até 400%', mx === 400, String(mx));
      await js(`(() => { const v = document.querySelector('[data-val="volume"]'); v.value = '400'; v.dispatchEvent(new Event('change', { bubbles: true })); })()`);
      await wait(200);
      const vol = await js(`MC.clipById(${J(aud)}).audio.volume`);
      ok('digitar 400 grava volume 4', near(vol, 4), String(vol));
      await shot('06-volume-400.png');
      await js(`MC.seek(MC.clipById(${J(aud)}).start + 0.5); MC.play()`);
      await wait(700);
      const gain = await js(`MC.previewGain(${J(aud)})`);
      await js(`MC.pause()`);
      const dbg = await js(`JSON.stringify({ c: MC.clipById(${J(aud)}), playing: MC.state.playing, t: MC.state.time })`);
      ok('prévia toca com ganho 4x', gain !== null && near(gain, 4), String(gain) + (gain === null ? ' ' + dbg : ''));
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
