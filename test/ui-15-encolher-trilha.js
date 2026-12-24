'use strict';
/**
 * Teste do botão de encolher a trilha: vale para vídeo, imagem, áudio e texto, tira miniaturas e ondas,
 * volta ao normal, desfaz, é salvo no projeto e não atrapalha arrastar clipes entre trilhas de alturas diferentes.
 * Uso: npx electron test/ui-15-encolher-trilha.js <video.mp4> <imagem.png> <musica.mp3> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [vid, img, mus, outDir] = process.argv.slice(-4).map((f) => path.resolve(f));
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
    const js = (code) => wc.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await wc.capturePage()).toPNG());
    const mouse = async (type, x, y) => { wc.sendInputEvent({ type, x: Math.round(x), y: Math.round(y), button: 'left', clickCount: type === 'mouseMove' ? 0 : 1 }); await wait(30); };
    // trilha pelo nome: altura, cabeçalho e o que os clipes dela desenham
    const lane = (name) => js(`(() => {
      const t = MC.state.project.tracks.find((t) => t.name === ${JSON.stringify(name)});
      const l = document.querySelector('.lane[data-track="' + t.id + '"]'), h = document.querySelector('.track-header[data-track="' + t.id + '"]');
      const r = l.getBoundingClientRect(), hr = h.getBoundingClientRect();
      const clips = [...l.querySelectorAll('.clip')];
      return { top: r.top, h: r.height, mid: r.top + r.height / 2, headTop: hr.top, headH: hr.height,
        art: l.querySelectorAll('.thumbs, .wave, canvas').length + clips.filter((c) => c.style.backgroundImage).length,
        labels: clips.map((c) => c.querySelector('.label').getBoundingClientRect()).every((b) => b.height > 8 && b.top >= r.top && b.bottom <= r.bottom) };
    })()`);
    const press = async (name) => {
      const b = await js(`(() => { const t = MC.state.project.tracks.find((t) => t.name === ${JSON.stringify(name)}); const r = document.querySelector('.track-header[data-track="' + t.id + '"] [data-tact="compact"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await mouse('mouseDown', b.x, b.y);
      await mouse('mouseUp', b.x, b.y);
      await wait(150);
    };
    const trackOf = (id) => js(`MC.trackById(MC.clipById('${id}').trackId).name`);
    // arrasta o clipe `id` na vertical até o meio da trilha `to`
    const dragTo = async (id, to, sel) => {
      await js(`(() => { MC.state.selection = new Set(${JSON.stringify(sel)}); MC.emit('selection'); })()`);
      const p = await js(`(() => { const r = document.querySelector('.clip[data-id="${id}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      const y = (await lane(to)).mid;
      await mouse('mouseDown', p.x, p.y);
      for (let i = 1; i <= 8; i++) await mouse('mouseMove', p.x, p.y + ((y - p.y) * i) / 8);
      await mouse('mouseUp', p.x, y);
      await wait(150);
    };
    try {
      win.setSize(1600, 1000);
      win.focus();
      // timeline alta, para todas as trilhas ficarem à vista do mouse
      await js(`document.body.style.setProperty('--tl-h', '560px'); window.dispatchEvent(new Event('resize'))`);
      await wait(800);
      await js(`(async () => {
        const [v, i, a] = await MC.importFiles(${JSON.stringify([vid, img, mus])}, false);
        MC.edit((p) => {
          while (p.tracks.filter((t) => t.kind === 'video').length < 3) MC.addTrack(p, 'video');
          while (p.tracks.filter((t) => t.kind === 'audio').length < 2) MC.addTrack(p, 'audio');
          const id = (n) => p.tracks.find((t) => t.name === n).id;
          const add = (key, type, m, track, start, length) => { const c = MC.makeClip(type, m, id(track), start, { length }); p.clips.push(c); ids[key] = c.id; };
          window.ids = {};
          add('v1', 'video', v, 'Vídeo 1', 0, 5);
          add('i1', 'image', i, 'Vídeo 1', 12, 4);
          add('v2', 'video', v, 'Vídeo 2', 6, 5);
          add('a1', 'audio', a, 'Áudio 1', 0, 5);
          add('a2', 'audio', a, 'Áudio 2', 6, 2);
          add('t1', 'text', null, 'Texto 1', 0, 4);
          MC.clipById(ids.v1).keyframes = { opacity: [{ t: 1, v: 1, e: 'linear' }] };
        });
        document.getElementById('tlScroll').scrollTop = 0;
      })()`);
      for (let i = 0; i < 60 && !(await js(`MC.state.project.media.every((m) => { const v = MC.state.visuals[m.id]; return v && !v.loading && (m.type === 'image' ? v.strip : m.type === 'audio' ? v.peaks : v.strip && v.peaks); })`)); i++) await wait(250);
      await js(`MC.zoomFit()`);
      await wait(300);
      const ids = await js('ids');
      await shot('01-normal.png');

      // ---------- encolher cada tipo de trilha ----------
      const all = ['Texto 1', 'Vídeo 1', 'Áudio 1'];
      const before = {};
      for (const n of all) before[n] = await lane(n);
      ok('antes: vídeo e áudio têm desenho', before['Vídeo 1'].art >= 3 && before['Áudio 1'].art >= 1, JSON.stringify([before['Vídeo 1'].art, before['Áudio 1'].art]));
      const inside = await js(`[...document.querySelectorAll('.track-header')].every((h) => { const r = h.getBoundingClientRect(), b = [...h.querySelectorAll('button')], n = h.querySelector('.name').getBoundingClientRect(); return b.some((x) => x.dataset.tact === 'compact') && n.width >= 50 && b.every((x) => x.getBoundingClientRect().right <= r.right); })`);
      ok('toda trilha tem o botão, e o nome continua cabendo', inside);
      for (const n of all) {
        await press(n);
        const l = await lane(n);
        ok(`${n}: encolhe e tira o desenho`, l.h < before[n].h && l.h <= 28 && l.art === 0 && l.labels, JSON.stringify(l));
        ok(`${n}: cabeçalho alinhado com a trilha`, Math.abs(l.top - l.headTop) < 0.5 && Math.abs(l.h - l.headH) < 0.5);
      }
      ok('as outras trilhas não mudam', (await lane('Vídeo 2')).h === before['Vídeo 1'].h && (await lane('Vídeo 2')).art > 0);
      await shot('02-encolhidas.png');

      // ---------- clicar num clipe da trilha encolhida ----------
      const kf = await js(`(() => { const r = document.querySelector('.clip[data-id="${ids.v1}"] .kf-mark').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
      await mouse('mouseDown', kf.x, kf.y); await mouse('mouseUp', kf.x, kf.y);
      ok('keyframe da trilha encolhida é clicável', Math.abs((await js('MC.state.time')) - 1) < 0.01 && (await js(`MC.state.selection.has('${ids.v1}')`)));

      // ---------- arrastar entre alturas diferentes (Vídeo 1 encolhida, Vídeo 2 e 3 normais) ----------
      await dragTo(ids.v2, 'Vídeo 1', [ids.v2]);
      ok('um clipe entra na trilha encolhida', (await trackOf(ids.v2)) === 'Vídeo 1' && (await lane('Vídeo 1')).art === 0);
      await js('MC.undo()'); await wait(100);
      ok('desfazer devolve o clipe com miniaturas', (await trackOf(ids.v2)) === 'Vídeo 2' && (await lane('Vídeo 2')).art > 0);
      const names = () => js(`MC.state.project.tracks.map((t) => t.name).join()`);
      const n0 = await names();
      await dragTo(ids.v1, 'Vídeo 2', [ids.v1, ids.i1]);
      ok('vários clipes: da encolhida para a vizinha', (await trackOf(ids.v1)) === 'Vídeo 2' && (await trackOf(ids.i1)) === 'Vídeo 2' && (await names()) === n0, await trackOf(ids.v1));
      await js('MC.undo()'); await wait(100);
      await dragTo(ids.v1, 'Vídeo 3', [ids.v1, ids.i1]);
      ok('vários clipes: da encolhida para duas acima', (await trackOf(ids.v1)) === 'Vídeo 3' && (await trackOf(ids.i1)) === 'Vídeo 3' && (await names()) === n0, await trackOf(ids.v1));
      await js('MC.undo()'); await wait(100);
      await press('Vídeo 2');
      await dragTo(ids.v1, 'Vídeo 2', [ids.v1, ids.i1]);
      ok('vários clipes: entre duas encolhidas', (await trackOf(ids.v1)) === 'Vídeo 2' && (await names()) === n0, await trackOf(ids.v1));
      await js('MC.undo()'); await wait(100);
      await dragTo(ids.v1, 'Vídeo 3', [ids.v1, ids.i1]);
      ok('vários clipes: passam por uma encolhida', (await trackOf(ids.v1)) === 'Vídeo 3' && (await names()) === n0, await trackOf(ids.v1));
      await js('MC.undo()'); await wait(100);

      // ---------- salvar, voltar ao normal e desfazer ----------
      ok('fica gravado no projeto', await js(`JSON.parse(JSON.stringify(MC.state.project)).tracks.filter((t) => t.compact).length === 4`));
      for (const n of [...all, 'Vídeo 2']) await press(n);
      const back = await lane('Vídeo 1'), backA = await lane('Áudio 1');
      ok('voltar ao normal traz altura e desenho', back.h === before['Vídeo 1'].h && back.art === before['Vídeo 1'].art && backA.h === before['Áudio 1'].h && backA.art === before['Áudio 1'].art, JSON.stringify(back));
      await js('MC.undo()'); await wait(100);
      ok('desfazer funciona no botão', (await lane('Vídeo 2')).h <= 28);
      await js('MC.redo()'); await wait(100);
      await shot('03-de-volta.png');
    } catch (e) { errors.push('teste: ' + (e.stack || e)); }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console');
    win.__allowClose = true;
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
