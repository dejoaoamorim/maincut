'use strict';
/**
 * Placa de vídeo que trava em 99%: um FFmpeg de mentira aceita o h264_amf, grava um pedaço do
 * arquivo, chega a 99% e nunca termina. O app precisa perceber, terminar pelo processador, lembrar
 * da placa ruim e não deixar arquivo pela metade quando a pessoa cancela.
 * Uso: npx electron test/ui-13-exportacao-travada.js <pasta-de-saida>   (Linux/macOS: usa um script sh)
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const outDir = path.resolve(process.argv[process.argv.length - 1]);
fs.mkdirSync(outDir, { recursive: true });
const real = process.env.MAINCUT_FFMPEG || require('ffmpeg-static');
const fake = path.join(outDir, 'ffmpeg-falso.sh');
fs.writeFileSync(fake, `#!/bin/sh
case "$*" in
  *h264_amf*-progress*)
    for a in "$@"; do out="$a"; done
    echo amf >> "${path.join(outDir, 'tentativas.txt')}"
    echo "arquivo pela metade" > "$out"
    printf 'frame=100\\nout_time_us=3000000\\nprogress=continue\\n'
    sleep 1
    printf 'frame=178\\nout_time_us=5940000\\nprogress=continue\\n'
    exec sleep 600 ;;
  *h264_amf*) exit 0 ;;
esac
exec "${real}" "$@"
`, { mode: 0o755 });
process.env.MAINCUT_FFMPEG = fake;
process.env.MAINCUT_STALL_S = '4';
const ff = require('../engine/ffmpeg');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

const vid = path.join(outDir, 'entrada.mp4');
execFileSync(real, ['-y', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=6',
  '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', vid]);

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);
const tries = () => { try { return fs.readFileSync(path.join(outDir, 'tentativas.txt'), 'utf8').trim().split('\n').length; } catch (_) { return 0; } };

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.once('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const until = async (code, ms = 20000) => { for (let t = 0; t < ms; t += 100) { if (await js(code)) return true; await wait(100); } return false; };
    const exp = (file, enc) => js(`window.__r = null; MC.exportTo(${JSON.stringify(file)}, { format: 'mp4', res: 480, quality: 'leve', fps: 30, encoder: '${enc}' }).then((r) => { window.__r = r; }); 0`);
    const at99 = `(document.getElementById('expPct') || {}).textContent === '99%'`;
    try {
      win.setSize(1600, 950);
      await wait(800);
      await js(`localStorage.clear()`);
      await js(`MC.importFiles(${JSON.stringify([vid])}, true)`);
      await until(`MC.state.project.clips.length > 0`);

      // 1) cancelar parado em 99%: sai na hora e não deixa arquivo quebrado
      const c = path.join(outDir, 'cancelado.mp4');
      await exp(c, 'auto');
      ok('chega a 99% e mostra "finalizando"', await until(at99) && await js(`document.getElementById('expEta').textContent`) === 'finalizando o arquivo…');
      await shot('01-finalizando.png');
      ok('estava gravando', fs.existsSync(c));
      await js(`document.querySelector('[data-x="cancel"]').click()`);
      await until(`window.__r`);
      ok('cancelou sem tentar de novo', await js(`window.__r.cancelled === true`) && tries() === 1);
      ok('não deixa arquivo pela metade', !fs.existsSync(c));

      // 2) sem cancelar: percebe o travamento e termina pelo processador
      const f = path.join(outDir, 'saida.mp4');
      await exp(f, 'auto');
      await until(`window.__r`, 60000);
      const r = await js(`window.__r`);
      ok('terminou pelo processador', r && !r.error, JSON.stringify(r));
      const info = await ff.probe(f);
      ok('arquivo abre e tem a duração certa', Math.abs(info.duration - 6) < 0.15 && info.hasAudio, String(info.duration));
      await wait(300);
      ok('mostra Pronto!', /Pronto!/.test(await js(`document.querySelector('#modalRoot header').textContent`)));
      await shot('02-pronto.png');

      // 3) a próxima exportação no Automático já vai direto pelo processador
      const n = tries();
      await exp(path.join(outDir, 'saida2.mp4'), 'auto');
      await until(`window.__r`, 60000);
      ok('não usa mais a placa que travou', tries() === n && !(await js(`window.__r.error`)));
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.message);
    }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS NO CONSOLE:\n' + errors.join('\n') : 'Sem erros no console.');
    const failed = errors.length || checks.some((c) => c.startsWith('FALHOU'));
    win.__allowClose = true;
    app.exit(failed ? 1 : 0);
  });
});

require('../main.js');
