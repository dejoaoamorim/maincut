'use strict';
/** Teste do encaixe dos GCs por formato. Uso: npx electron test/ui-07-fit.js <pasta-de-saida> */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const outDir = process.argv[process.argv.length - 1];
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));
const errors = [];
app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`(async () => { const t = MC.allTemplates().find(x => x.id === 'mc-nome-cargo'); await MC.insertTemplate(t, { fields: { Nome: 'Maria da Silva', Cargo: 'Secretária de Obras' }, start: 0 }); const t2 = MC.allTemplates().find(x => x.id === 'mc-redes'); await MC.insertTemplate(t2, { fields: {}, start: 0 }); })()`);
      await wait(400);
      for (const preset of ['16:9', '9:16', '1:1']) {
        const r = await js(`(() => {
          const p = MC.state.project; Object.assign(p.canvas, MC.PRESETS['${preset}'], { preset: '${preset}', auto: false });
          MC.emit('project');
          const W = p.canvas.w, H = p.canvas.h, cv = document.createElement('canvas'); cv.width = W; cv.height = H;
          const x = cv.getContext('2d'); x.fillStyle = '#333'; x.fillRect(0, 0, W, H);
          const boxes = p.clips.filter(c => c.type === 'group').map(g => { const b = MC.drawGraphic(x, g, W, H, 2.5); return { name: g.name, l: (b.cx - b.w / 2) / W, r: (b.cx + b.w / 2) / W, t: (b.cy - b.h / 2) / H, b: (b.cy + b.h / 2) / H }; });
          return { png: cv.toDataURL('image/png'), boxes };
        })()`);
        fs.writeFileSync(path.join(outDir, `gc-${preset.replace(':', 'x')}.png`), Buffer.from(r.png.split(',')[1], 'base64'));
        for (const b of r.boxes) {
          console.log(`${preset} ${b.name}: esq ${b.l.toFixed(2)} dir ${b.r.toFixed(2)} topo ${b.t.toFixed(2)} base ${b.b.toFixed(2)}`);
          if (b.l < -0.01 || b.r > 1.01 || b.t < -0.01 || b.b > 1.01) errors.push(`${b.name} saiu da tela em ${preset}`);
          if (b.t < 0.5) errors.push(`${b.name} deveria ficar embaixo em ${preset}`);
        }
      }
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
