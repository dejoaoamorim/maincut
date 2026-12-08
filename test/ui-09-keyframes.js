'use strict';
/**
 * Teste dos keyframes na interface: losangos no inspetor, valor no cursor, marcas na timeline,
 * prévia acompanhando, dividir sem mudar a curva e exportação igual à prévia.
 * Uso: npx electron test/ui-09-keyframes.js <pasta-de-saida>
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

// mídias do teste: vídeo vermelho com som e um quadrado amarelo
const vid = path.join(outDir, 'fundo.mp4'), sq = path.join(outDir, 'quadrado.png');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=yellow:s=200x200', '-frames:v', '1', sq]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
const pixel = (file, t, x, y) => [...execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-vf', `crop=w=2:h=2:x=${x}:y=${y}`, '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'])].slice(0, 3);
const isY = (p) => p[0] > 200 && p[1] > 200 && p[2] < 80;

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const click = (sel) => js(`(() => { const b = document.querySelector(${JSON.stringify(sel)}); if (!b) return false; b.click(); return true; })()`);
    const setCtl = (id, v) => js(`(() => { const r = document.querySelector('[data-ctl="${id}"]'); r.value = ${v}; r.dispatchEvent(new Event('input', { bubbles: true })); r.dispatchEvent(new Event('change', { bubbles: true })); })()`);
    const seek = async (t) => { await js(`MC.seek(${t})`); await wait(250); };
    // pixel da prévia na posição (fração do quadro)
    const prev = (fx, fy) => js(`(() => { const c = document.getElementById('preview'); return [...c.getContext('2d').getImageData(Math.round(c.width * ${fx}), Math.round(c.height * ${fy}), 1, 1).data].slice(0, 3); })()`);
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([vid, sq])}, false)`);
      for (let i = 0; i < 60 && (await js(`MC.state.project.media.length`)) < 2; i++) await wait(300);
      await js(`(() => {
        const m = (n) => MC.state.project.media.find((x) => x.path.endsWith(n));
        MC.addMediaToTimeline(m('fundo.mp4'), 0);
        const c = MC.addMediaToTimeline(m('quadrado.png'), 0);
        MC.edit(() => { c.length = 4; c.transform.scale = 0.25; });
        window.sqId = c.id;
        window.sq = () => MC.clipById(sqId);
      })()`);
      await wait(800);

      // ---------- posição: dois keyframes pelo inspetor ----------
      await js(`MC.state.selection = new Set([sqId]); MC.emit('selection')`);
      await seek(0.5);
      await setCtl('x', 20);
      ok('sem keyframes, o controle muda o valor fixo', await js(`sq().transform.x === 0.2 && !sq().keyframes`));
      ok('losango de posição aparece', await click('[data-act="kf:pos"]'));
      ok('losango cria keyframe de x e y no cursor', await js(`sq().keyframes.x.length === 1 && sq().keyframes.y.length === 1 && Math.abs(sq().keyframes.x[0].t - 0.5) < 0.01`), await js(`JSON.stringify(sq().keyframes)`));
      await seek(2.5);
      await setCtl('x', 80);
      ok('mudar o valor em outro ponto cria o segundo keyframe', await js(`sq().keyframes.x.length === 2 && sq().keyframes.x[1].v === 0.8`), await js(`JSON.stringify(sq().keyframes.x)`));
      ok('losango aceso no keyframe', await js(`document.querySelector('[data-act="kf:pos"]').classList.contains('on')`));
      await seek(1.5);
      const mid = await js(`[MC.propValue(sq(), 'x'), document.querySelector('[data-val="x"]').value, document.querySelector('[data-act="kf:pos"]').classList.contains('on')]`);
      ok('entre os keyframes o valor é interpolado e o inspetor mostra', Math.abs(mid[0] - 0.5) < 1e-6 && mid[1] === '50%' && !mid[2], JSON.stringify(mid));
      // prévia: o quadrado está no meio em 1,5 s e à esquerda em 0,5 s
      ok('prévia: quadrado no centro em 1,5 s', isY(await prev(0.5, 0.5)), JSON.stringify(await prev(0.5, 0.5)));
      await shot('01-posicao-meio.png');
      await seek(0.5);
      ok('prévia: quadrado à esquerda em 0,5 s', isY(await prev(0.2, 0.5)) && !isY(await prev(0.5, 0.5)), JSON.stringify([await prev(0.2, 0.5), await prev(0.5, 0.5)]));

      // ---------- opacidade e escala ----------
      await click('[data-act="kf:opacity"]');
      await click('[data-act="kf:scale"]');
      await seek(2.5);
      await setCtl('opacity', 20);
      await setCtl('scale', 50);
      ok('opacidade e escala com dois keyframes', await js(`sq().keyframes.opacity.length === 2 && sq().keyframes.scale.length === 2`));
      await click('[data-act="kfEase:smooth:pos,scale,opacity"]');
      ok('curva suave no keyframe do cursor', await js(`sq().keyframes.x[1].e === 'smooth' && sq().keyframes.x[0].e !== 'smooth'`));
      await seek(1.5);
      await shot('02-opacidade-escala.png');
      const op = await prev(0.5, 0.5);
      ok('prévia: amarelo meio transparente sobre o vermelho', op[0] > 200 && op[1] > 100 && op[1] < 200, JSON.stringify(op));

      // ---------- timeline: marcas, clique e navegação ----------
      const marks = await js(`document.querySelectorAll('.clip[data-id="' + sqId + '"] .kf-mark').length`);
      ok('dois losangos na timeline (0,5 s e 2,5 s)', marks === 2, String(marks));
      await js(`(() => { const m = document.querySelectorAll('.clip[data-id="' + sqId + '"] .kf-mark')[1]; const r = m.getBoundingClientRect(); m.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, button: 0, clientX: r.x + 4, clientY: r.y + 4 })); })()`);
      await wait(200);
      ok('clicar no losango leva o cursor até ele', Math.abs((await js(`MC.state.time`)) - 2.5) < 0.01, String(await js(`MC.state.time`)));
      await click('[data-act="kfNav:-1"]'); await wait(200);
      ok('Anterior vai para o keyframe de 0,5 s', Math.abs((await js(`MC.state.time`)) - 0.5) < 0.01);
      await click('[data-act="kfNav:1"]'); await wait(200);
      ok('Próximo volta para 2,5 s', Math.abs((await js(`MC.state.time`)) - 2.5) < 0.01);
      await shot('03-timeline-keyframes.png');

      // ---------- arrastar na prévia grava keyframe ----------
      await seek(3.5);
      await js(`(() => { const c = document.getElementById('preview'); const r = c.getBoundingClientRect();
        const at = (fx, fy) => ({ clientX: r.x + r.width * fx, clientY: r.y + r.height * fy, button: 0, buttons: 1, pointerId: 1, bubbles: true, altKey: true });
        c.setPointerCapture = () => {}; // evento sintético: sem captura de ponteiro
        c.dispatchEvent(new PointerEvent('pointerdown', at(0.8, 0.5)));
        c.dispatchEvent(new PointerEvent('pointermove', at(0.7, 0.3)));
        c.dispatchEvent(new PointerEvent('pointerup', at(0.7, 0.3))); })()`);
      await wait(200);
      const drag = await js(`[sq().keyframes.x.length, MC.propValue(sq(), 'x'), MC.propValue(sq(), 'y')]`);
      ok('arrastar na prévia cria keyframe no cursor', drag[0] === 3 && Math.abs(drag[1] - 0.7) < 0.02 && Math.abs(drag[2] - 0.3) < 0.02, JSON.stringify(drag));
      await js(`MC.undo()`);
      ok('desfazer tira o keyframe do arraste', await js(`sq().keyframes.x.length === 2`));

      // ---------- volume do vídeo ----------
      await js(`(() => { const v = MC.state.project.clips.find((c) => c.type === 'video'); window.vId = v.id; MC.state.selection = new Set([v.id]); MC.emit('selection'); })()`);
      await click('[data-tab="audio"]');
      await seek(1);
      await click('[data-act="kf:volume"]');
      await seek(3);
      await setCtl('volume', 0);
      ok('volume com dois keyframes', await js(`MC.clipById(vId).keyframes.volume.length === 2`));
      await seek(2);
      ok('volume no meio = 50%', await js(`document.querySelector('[data-val="volume"]').value`) === '50%');
      await shot('04-volume.png');

      // ---------- dividir mantém a curva ----------
      await js(`MC.state.selection = new Set([sqId]); MC.emit('selection')`);
      await seek(1.5);
      const before = await js(`MC.propValue(sq(), 'x')`);
      await js(`MC.split()`);
      await wait(200);
      const parts = await js(`(() => { const cs = MC.state.project.clips.filter((c) => c.type === 'image').sort((a, b) => a.start - b.start);
        return [cs.length, MCKeys.valueAt(cs[0], 'x', 1.49), MCKeys.valueAt(cs[1], 'x', 0.01)]; })()`);
      ok('dividir: a curva continua igual nas duas partes', parts[0] === 2 && Math.abs(parts[1] - before) < 0.01 && Math.abs(parts[2] - before) < 0.01, JSON.stringify([before, parts]));
      await js(`MC.undo()`);

      // ---------- exportação igual à prévia ----------
      await click('[data-tab="quadro"]');
      const out = path.join(outDir, 'keyframes.mp4');
      const res = await js(`MC.exportTo(${JSON.stringify(out)}, { res: 360, format: 'mp4', encoder: 'libx264' })`);
      ok('exportação terminou', res && !res.error && fs.existsSync(out), JSON.stringify(res));
      // 640x360: x = 0,2 em 0,5 s; x = 0,5 em 1,5 s (opacidade ~0,6); x = 0,8 em 3 s (opacidade 0,2)
      const p05 = pixel(out, 0.5, 128, 180), p15 = pixel(out, 1.5, 320, 180), p30 = pixel(out, 3.0, 512, 180), p30c = pixel(out, 3.0, 320, 180);
      ok('exportação: quadrado à esquerda em 0,5 s', isY(p05), JSON.stringify(p05));
      ok('exportação: meio transparente no centro em 1,5 s', p15[0] > 200 && p15[1] > 100 && p15[1] < 200, JSON.stringify(p15));
      ok('exportação: quase sumindo à direita em 3 s', p30[0] > 200 && p30[1] > 25 && p30[1] < 90 && p30c[1] < 20, JSON.stringify([p30, p30c]));
      execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-i', out, '-vf', 'fps=3,scale=213:-2,tile=6x2', '-frames:v', '1', path.join(outDir, '05-exportado.png')]);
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
