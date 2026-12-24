'use strict';
/**
 * Teste do movimento suave: escolhe mesclagem e fluxo óptico na aba Velocidade, espera a cópia da
 * prévia, confere que a imagem está no tempo certo (parada, tocando, em reverso), troca a opção no
 * meio do preparo, desfaz e exporta. O vídeo de teste tem 10 quadros por segundo e clareia com o
 * tempo: o cinza diz o segundo do arquivo, e só com a suavização aparecem os tons do meio.
 * Uso: npx electron test/ui-16-suave.js <pasta-de-saida>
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
// 6 s a 10 quadros por segundo: cinza de 20 a 200 (30 por segundo)
execFileSync(ff.FFMPEG, ['-y', '-v', 'error', '-f', 'lavfi', '-i', "color=c=black:s=640x360:r=10:d=6,format=yuv420p,geq=lum='16+(20+30*T)*219/255':cb=128:cr=128",
  '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-c:v', 'libx264', '-crf', '6', '-pix_fmt', 'yuv420p', '-c:a', 'aac', vid]);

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
    const until = async (code, ms = 40000) => { for (let i = 0; i < ms / 100; i++) { if (await js(code)) return true; await wait(100); } return false; };
    const PIX = `(() => { const d = document.getElementById('preview'); const c = d.getContext('2d').getImageData(d.width / 2, d.height / 2, 1, 1).data; return (c[0] - 20) / 30; })()`;
    /** Segundo do arquivo que a prévia mostra, pelo cinza. */
    const at = async (t) => { await js(`MC.seek(${t})`); await wait(450); return js(PIX); };
    const near = (a, b, tol = 0.05) => Math.abs(a - b) <= tol;
    const C = `MC.state.project.clips.find(c => c.type === 'video')`;
    const press = (act) => js(`document.querySelector('#inspector [data-act="${act}"]').click()`);
    const ready = () => until(`MC.smoothState(${C}).state === 'ready'`);
    const status = () => js(`document.getElementById('smoothStatus').textContent`);
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      await until(`MC.state.project.clips.length === 1`);
      await js(`MC.edit((p) => { const c = p.clips[0]; c.start = 0; c.inPoint = 1; c.length = 3; }); MC.state.selection = new Set([MC.state.project.clips[0].id]); MC.emit('selection')`);
      await js(`document.querySelector('#inspector [data-tab="velocidade"]').click()`);
      ok('a aba Velocidade tem as duas opções, desligadas', await js(`!!document.querySelector('[data-act="smooth:blend"]') && !!document.querySelector('[data-act="smooth:flow"]') && document.querySelector('[data-act="smooth:"]').classList.contains('active')`));
      await press('smooth:flow');
      ok('em 1x avisa que não faz efeito', /diferente de 1x/.test(await status()) && !(await js(`MCTime.smoothing(${C})`)));
      await press('speed:0.5');
      ok('0,5x: o clipe dobra de tamanho e o preparo começa', near(await js(`${C}.length`), 6, 0.01) && /Preparando|pronta/.test(await status()), await status());

      // troca a opção no meio: o preparo antigo para e não atrapalha o novo
      await press('smooth:blend');
      ok('a cópia da mesclagem fica pronta', await ready());
      await wait(300);
      ok('aviso no painel e selo no clipe', /pronta/.test(await status()) && await js(`/mesclagem/.test(document.querySelector('.clip.video').textContent)`), await status());
      // a cada 0,1 s da timeline passam 0,05 s do arquivo: metade dos valores não existe em 10 quadros por segundo
      for (const [t, want] of [[1, 1.5], [1.1, 1.55], [2.9, 2.45]]) { const v = await at(t); ok(`mesclagem: em ${t} s mostra o segundo ${want}`, near(v, want, 0.05), v.toFixed(3)); }

      await press('smooth:flow');
      ok('a cópia do fluxo óptico fica pronta', await ready());
      await wait(300);
      for (const [t, want] of [[1.1, 1.55], [2.9, 2.45], [5.5, 3.75]]) { const v = await at(t); ok(`fluxo óptico: em ${t} s mostra o segundo ${want}`, near(v, want, 0.05), v.toFixed(3)); }
      ok('selo do fluxo óptico', await js(`/fluxo óptico/.test(document.querySelector('.clip.video').textContent)`));
      await shot('01-suave.png');

      // tocando
      await js(`MC.seek(0.5)`); await wait(500);
      await js(`MC.play()`);
      const seen = [];
      for (let i = 0; i < 8; i++) { await wait(220); seen.push(await js(`({ t: MC.state.time, v: ${PIX} })`)); }
      const sound = await js(`MC.audioLevels()`);
      await js(`MC.pause()`); await wait(400);
      ok('tocando: no tempo certo', seen.slice(2).every((s) => near(s.v, 1 + s.t / 2, 0.2)) && seen[7].v > seen[2].v + 0.3, seen.map((s) => `${s.v.toFixed(2)}/${(1 + s.t / 2).toFixed(2)}`).join(' '));
      ok('tocando: o som continua', sound && sound[0] > -40, JSON.stringify(sound));
      const pt = await js(`MC.state.time`);
      ok('ao pausar, o cursor e a imagem combinam', near(await js(PIX), 1 + pt / 2, 0.06), `${pt.toFixed(2)} s: ${(await js(PIX)).toFixed(2)}`);

      // dividir usa a mesma cópia
      await js(`MC.seek(3)`); await js(`MC.split()`); await wait(300);
      ok('dividir: a imagem continua igual', near(await at(4.1), 3.05) && near(await at(2.1), 2.05));
      await js(`MC.undo()`); await wait(200);

      // acelerado
      await js(`MC.state.selection = new Set([${C}.id]); MC.emit('selection')`);
      await press('speed:2');
      ok('2x: a cópia fica pronta', await ready());
      await wait(300);
      const f2 = await at(1);
      ok('2x: em 1 s mostra o segundo 3', near(f2, 3, 0.12), f2.toFixed(2));
      await js(`MC.undo()`); await wait(200);

      // em reverso
      await js(`document.querySelector('[data-sw="clipReverse"]').click()`);
      ok('reverso: as duas cópias ficam prontas', await ready());
      await wait(400);
      const r1 = await at(1.1), r4 = await at(4);
      ok('reverso: anda para trás, suave', near(r1, 3.35, 0.1) && near(r4, 1.9, 0.1), `${r1.toFixed(2)} ${r4.toFixed(2)}`);
      await js(`MC.undo()`); await wait(300);

      // apagar as cópias e refazer
      await js(`void (window.__solta = MC.dropReverse())`);
      const raw = await at(1.1);
      ok('sem a cópia: toca o arquivo, sem suavizar', near(raw, 1.5, 0.06), raw.toFixed(3));
      await js(`__solta()`);
      ok('a cópia volta', await ready());

      // exportação
      const out = path.join(outDir, 'exportado.mp4');
      const r = await js(`MC.exportTo(${JSON.stringify(out)}, { format: 'mp4', res: 480, fps: 30, encoder: 'libx264' })`);
      ok('exportação terminou', r && !r.error && fs.existsSync(out), JSON.stringify(r).slice(0, 300));
      const buf = execFileSync(ff.FFMPEG, ['-v', 'error', '-i', out, '-vf', 'scale=2:2', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-']);
      const g = (i) => (buf[i * 12] - 20) / 30;
      // sem suavizar, cada quadro do arquivo ficaria 6 quadros na tela
      let run = 1, longest = 1;
      for (let i = 1; i < 178; i++) { run = buf[i * 12] === buf[(i - 1) * 12] ? run + 1 : 1; longest = Math.max(longest, run); }
      ok('exportado suave, no tempo certo', near(g(33), 1.55, 0.08) && near(g(150), 3.5, 0.08) && longest < 6, `${g(33).toFixed(3)} ${g(150).toFixed(3)}, no máximo ${longest} quadros iguais seguidos`);
      await wait(500);
      ok('nada ficou para trás na pasta temporária', !fs.readdirSync(ff.WORK_DIR).some((d) => d.startsWith('export-') && fs.existsSync(path.join(ff.WORK_DIR, d, 'suave-0.mp4'))));
      await js(`document.querySelector('[data-x="done"]').click()`);

      // desligar
      await js(`MC.state.selection = new Set([${C}.id]); MC.emit('selection')`);
      await press('smooth:'); await wait(300);
      ok('desligar volta ao normal', !(await js(`'smooth' in ${C}`)) && near(await at(1.1), 1.5, 0.06));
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
