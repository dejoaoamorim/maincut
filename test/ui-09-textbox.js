'use strict';
/**
 * Teste da caixa de texto: as alças das laterais, de cima e de baixo definem a largura e a altura
 * da caixa, o texto quebra linha dentro dela, a borda oposta fica parada, desfazer volta,
 * o projeto salvo guarda a caixa e a exportação sai igual à prévia.
 * Uso: npx electron test/ui-09-textbox.js <pasta-de-saida>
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

// fundo laranja vertical (como um Reels)
const vid = path.join(outDir, 'fundo.mp4');
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'color=c=0xf7841a:s=1080x1920:r=30:d=4', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
/** Quadro inteiro do vídeo em RGB. */
const frame = (file, t, w, h) => execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(t), '-i', file, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { maxBuffer: w * h * 3 + 1024 });
/** Caixa (em frações do quadro) que envolve os pixels brancos. */
function whiteBounds(buf, w, h) {
  let x0 = w, y0 = h, x1 = -1, y1 = -1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const i = (y * w + x) * 3;
    if (buf[i] > 235 && buf[i + 1] > 235 && buf[i + 2] > 235) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  }
  return x1 < 0 ? null : { x0: x0 / w, x1: x1 / w, y0: y0 / h, y1: y1 / h };
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const wc = win.webContents;
    // caixa do texto na prévia, em pixels da janela (sem rotação no teste)
    const box = () => js(`(() => {
      const cv = document.getElementById('preview'), r = cv.getBoundingClientRect(), k = r.width / cv.width;
      const b = MC.graphicClipBox(cv.getContext('2d'), MC.clipById(txId), cv.width, cv.height);
      return { left: r.left + (b.cx - b.w / 2) * k, right: r.left + (b.cx + b.w / 2) * k, top: r.top + (b.cy - b.h / 2) * k, bottom: r.top + (b.cy + b.h / 2) * k,
        cx: r.left + b.cx * k, cy: r.top + b.cy * k, w: b.w * k, h: b.h * k,
        fx0: (b.cx - b.w / 2) / cv.width, fx1: (b.cx + b.w / 2) / cv.width, fy0: (b.cy - b.h / 2) / cv.height, fy1: (b.cy + b.h / 2) / cv.height };
    })()`);
    const dragMouse = async (x0, y0, x1, y1) => {
      wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x0), y: Math.round(y0) });
      await wait(60);
      wc.sendInputEvent({ type: 'mouseDown', x: Math.round(x0), y: Math.round(y0), button: 'left', clickCount: 1 });
      await wait(40);
      for (let i = 1; i <= 8; i++) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x0 + ((x1 - x0) * i) / 8), y: Math.round(y0 + ((y1 - y0) * i) / 8), button: 'left' }); await wait(30); }
      wc.sendInputEvent({ type: 'mouseUp', x: Math.round(x1), y: Math.round(y1), button: 'left', clickCount: 1 });
      await wait(250);
    };
    const cursorAt = async (x, y) => { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x) - 1, y: Math.round(y) }); await wait(40); wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x), y: Math.round(y) }); await wait(80); return js(`document.getElementById('preview').style.cursor`); };
    try {
      win.setSize(1600, 1000);
      await wait(800);
      await js(`MC.edit((p) => { Object.assign(p.canvas, { w: 1080, h: 1920, preset: '9:16', auto: false }); }); MC.emit('project')`);
      await js(`MC.importFiles(${JSON.stringify([vid])}, false)`);
      for (let i = 0; i < 60 && (await js(`MC.state.project.media.length`)) < 1; i++) await wait(300);
      await js(`(() => {
        MC.addMediaToTimeline(MC.state.project.media[0], 0);
        MC.edit((p) => {
          const t = p.tracks.find((t) => t.kind === 'text');
          const c = MC.makeClip('text', null, t.id, 0);
          c.length = 4;
          Object.assign(c.text, { content: 'Psicóloga Juliana Firmino fala sobre encerramento de ciclos', size: 90, bold: true, color: '#ffffff', shadow: false, strokeWidth: 0, bg: false, anchor: '', align: 'left' });
          Object.assign(c.transform, { x: 0.5, y: 0.55, scale: 1 });
          p.clips.push(c);
          window.txId = c.id;
        });
        MC.seek(1);
        MC.state.selection = new Set([txId]); MC.emit('selection');
      })()`);
      await wait(400);
      await js(`document.querySelector('#inspector [data-tab="texto"], [data-tab="texto"]').click()`);
      await wait(300);
      const b0 = await box();
      ok('texto antigo (sem caixa) fica numa linha só e passa da tela', b0.fx0 < 0 && b0.fx1 > 1 && !(await js(`MC.clipById(txId).text.boxW`)), JSON.stringify([b0.fx0.toFixed(2), b0.fx1.toFixed(2)]));
      ok('o inspetor oferece prender a largura', await js(`!!document.querySelector('[data-act="textBox:on"]')`));
      await shot('01-texto-vazando.png');

      // ---------- prender a largura atual pelo botão e voltar ----------
      await js(`document.querySelector('[data-act="textBox:on"]').click()`);
      await wait(250);
      const bOn = await box();
      ok('prender a largura atual não muda o texto', Math.abs(bOn.w - b0.w) < 2 && Math.abs(bOn.h - b0.h) < 2 && Math.abs(bOn.cx - b0.cx) < 2, JSON.stringify([b0.w, bOn.w, b0.h, bOn.h]));
      await js(`MC.undo()`);
      await wait(250);

      // texto bem maior que a tela: recoloca para que a alça da direita fique visível (dentro da prévia)
      await js(`MC.edit(() => { MC.clipById(txId).text.content = 'Psicóloga Juliana Firmino'; MC.clipById(txId).text.size = 30; MC.clipById(txId).transform.x = 0.5; })`);
      await wait(300);
      const b1 = await box();
      ok('com o texto menor ele cabe na largura da tela (alças visíveis)', b1.fx0 > 0 && b1.fx1 < 1, JSON.stringify([b1.fx0.toFixed(2), b1.fx1.toFixed(2)]));
      const cr = await cursorAt(b1.right - 2, b1.cy);
      ok('cursor de largura na alça da direita', cr === 'ew-resize', cr);
      ok('cursor de altura na alça de baixo', (await cursorAt(b1.cx, b1.bottom - 2)) === 'ns-resize');
      ok('no meio do texto o cursor é de mover', (await cursorAt(b1.cx, b1.cy)) === 'move');
      ok('cursor de escala no canto', (await cursorAt(b1.right - 2, b1.bottom - 2)) === 'nwse-resize');

      // ---------- alça da direita: estreita a caixa e o texto quebra linha ----------
      await dragMouse(b1.right - 2, b1.cy, b1.left + b1.w * 0.45, b1.cy);
      const b2 = await box();
      const tx2 = await js(`({ ...MC.clipById(txId).text })`);
      ok('a alça da direita grava a largura da caixa', tx2.boxW > 0 && !(tx2.boxH > 0), JSON.stringify({ boxW: tx2.boxW, boxH: tx2.boxH }));
      ok('a caixa ficou mais estreita', b2.w < b1.w * 0.6, `${b1.w.toFixed(0)} -> ${b2.w.toFixed(0)}`);
      ok('o texto quebrou linha (caixa mais alta)', b2.h > b1.h * 1.8, `${b1.h.toFixed(0)} -> ${b2.h.toFixed(0)}`);
      ok('a borda esquerda ficou parada', Math.abs(b2.left - b1.left) < 3, `${b1.left.toFixed(1)} -> ${b2.left.toFixed(1)}`);
      ok('o inspetor mostra largura e altura da caixa', await js(`!!document.querySelector('[data-ctl="boxW"]') && !!document.querySelector('[data-ctl="boxH"]')`));
      await shot('02-largura.png');

      // ---------- alça de baixo: caixa mais alta, topo parado ----------
      await dragMouse(b2.cx, b2.bottom - 2, b2.cx, b2.bottom + b2.h * 0.8);
      const b3 = await box();
      const tx3 = await js(`({ ...MC.clipById(txId).text })`);
      ok('a alça de baixo grava a altura da caixa', tx3.boxH > 0 && Math.abs(tx3.boxW - tx2.boxW) < 0.01, JSON.stringify({ boxW: tx3.boxW, boxH: tx3.boxH }));
      ok('a caixa ficou mais alta e o topo ficou parado', b3.h > b2.h * 1.5 && Math.abs(b3.top - b2.top) < 3, `${b2.h.toFixed(0)} -> ${b3.h.toFixed(0)}, topo ${b2.top.toFixed(1)} -> ${b3.top.toFixed(1)}`);
      await shot('03-altura.png');

      // ---------- alça da esquerda: a borda direita fica parada ----------
      await dragMouse(b3.left + 2, b3.cy, b3.left - b3.w * 0.3, b3.cy);
      const b4 = await box();
      ok('alça da esquerda alarga e a borda direita fica parada', b4.w > b3.w * 1.15 && Math.abs(b4.right - b3.right) < 3, `${b3.w.toFixed(0)} -> ${b4.w.toFixed(0)}, direita ${b3.right.toFixed(1)} -> ${b4.right.toFixed(1)}`);
      await js(`MC.undo()`);
      await wait(250);
      const bu = await box();
      ok('desfazer volta um arraste de cada vez', Math.abs(bu.w - b3.w) < 2 && Math.abs(bu.left - b3.left) < 2, `${bu.w.toFixed(0)} vs ${b3.w.toFixed(0)}`);

      // ---------- salvar e abrir: a caixa vai no .maincut ----------
      const file = path.join(outDir, 'caixa.maincut');
      fs.writeFileSync(file, await js(`JSON.stringify(MC.state.project, null, 1)`));
      const saved = JSON.parse(fs.readFileSync(file, 'utf8')).clips.find((c) => c.type === 'text');
      ok('o .maincut guarda boxW e boxH', saved.text.boxW === tx3.boxW && saved.text.boxH === tx3.boxH);
      await js(`MC.setDirty(false)`);
      await js(`MC.openProjectPath(${JSON.stringify(file)})`);
      await wait(800);
      await js(`MC.seek(1); MC.state.selection = new Set([txId]); MC.emit('selection')`);
      await wait(300);
      const b5 = await box();
      ok('reaberto, o texto fica igual', Math.abs(b5.w - b3.w) < 2 && Math.abs(b5.h - b3.h) < 2 && Math.abs(b5.top - b3.top) < 2, JSON.stringify([b5.w, b3.w, b5.h, b3.h]));
      await shot('04-reaberto.png');

      // ---------- exportação igual à prévia ----------
      const lines = await js(`(() => { const cv = document.getElementById('preview'); const c = cv.getContext('2d'); const t = MC.clipById(txId).text;
        c.font = (t.bold ? '700 ' : '400 ') + (t.size * cv.height / 1080) + 'px "' + t.font + '", "Segoe UI", sans-serif';
        return MC.wrapTextLines(c, [t.content], (t.boxW * cv.height / 1080)).length; })()`);
      ok('o texto ficou em várias linhas', lines >= 3, String(lines));
      const out = path.join(outDir, 'caixa.mp4');
      const res = await js(`MC.exportTo(${JSON.stringify(out)}, { res: 640, format: 'mp4', encoder: 'libx264' })`);
      ok('exportação terminou', res && !res.error && fs.existsSync(out), JSON.stringify(res));
      const probe = JSON.parse(execFileSync(ff.FFPROBE, ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'json', out]).toString()).streams[0];
      const wb = whiteBounds(frame(out, 1, probe.width, probe.height), probe.width, probe.height);
      ok('exportado: o texto fica dentro da largura da caixa', wb && wb.x0 >= b5.fx0 - 0.01 && wb.x1 <= b5.fx1 + 0.01, JSON.stringify({ texto: wb, caixa: [b5.fx0, b5.fx1] }));
      ok('exportado: o texto ocupa várias linhas, a partir do topo da caixa', wb && wb.y0 >= b5.fy0 - 0.01 && (wb.y1 - wb.y0) > (b5.fx1 - b5.fx0) * (probe.width / probe.height) * 0.3, JSON.stringify({ y: [wb && wb.y0, wb && wb.y1], caixa: [b5.fy0, b5.fy1] }));
      execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-ss', '1', '-i', out, '-frames:v', '1', path.join(outDir, '05-exportado.png')]);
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
