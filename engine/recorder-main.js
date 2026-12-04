'use strict';
/**
 * maincut — gravação de tela, câmera e microfone (lado do processo principal).
 * A interface grava com o MediaRecorder do Chromium e manda os pedaços para cá; aqui eles
 * vão direto para o disco. No fim, o FFmpeg reorganiza o arquivo (copia sem recodificar)
 * para ele ter duração e poder ser cortado em qualquer ponto.
 */
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

function registerRecorder({ ipcMain, app, session, desktopCapturer, getWin, ffmpeg }) {
  let chosenSource = null; // id da tela/janela escolhida no painel Gravar
  const streams = new Map(); // id -> { file, out }

  // getDisplayMedia() da interface recebe a tela escolhida (e o som do computador, se pedido)
  session.defaultSession.setDisplayMediaRequestHandler(async (request, callback) => {
    try {
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
      const src = sources.find((s) => s.id === (chosenSource && chosenSource.id)) || sources.find((s) => s.id.startsWith('screen')) || sources[0];
      const wantAudio = chosenSource && chosenSource.systemAudio && process.platform === 'win32';
      callback(src ? { video: src, ...(wantAudio ? { audio: 'loopback' } : {}) } : {});
    } catch (_) {
      callback({});
    }
  });

  ipcMain.handle('rec:sources', async () => {
    const list = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 320, height: 180 }, fetchWindowIcons: false });
    const me = getWin() && getWin().getMediaSourceId ? getWin().getMediaSourceId() : null;
    return list.filter((s) => s.id !== me && s.name !== 'maincut').map((s) => ({ id: s.id, name: s.name, screen: s.id.startsWith('screen'), thumb: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL() }));
  });
  ipcMain.handle('rec:choose', (_e, id, systemAudio) => { chosenSource = { id, systemAudio: !!systemAudio }; return true; });

  const outDir = () => {
    let d = path.join(app.getPath('videos'), 'maincut', 'Gravações');
    try { fs.mkdirSync(d, { recursive: true }); } catch (_) { d = path.join(app.getPath('documents'), 'maincut', 'Gravações'); fs.mkdirSync(d, { recursive: true }); }
    return d;
  };
  ipcMain.handle('rec:begin', (_e, label) => {
    const d = new Date(); // horário local do computador
    const z = (n) => String(n).padStart(2, '0');
    const stamp = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}-${z(d.getHours())}-${z(d.getMinutes())}-${z(d.getSeconds())}`;
    const id = `${stamp}-${label}`;
    const file = path.join(outDir(), `.gravando-${id}.webm`);
    streams.set(id, { file, out: fs.createWriteStream(file), label, stamp });
    return id;
  });
  ipcMain.handle('rec:chunk', (_e, id, buf) => {
    const s = streams.get(id);
    if (!s) return false;
    s.out.write(Buffer.from(buf));
    return true;
  });
  ipcMain.handle('rec:finish', async (_e, id, keep) => {
    const s = streams.get(id);
    if (!s) return null;
    streams.delete(id);
    await new Promise((r) => s.out.end(r));
    if (!keep) { fs.rm(s.file, { force: true }, () => {}); return null; }
    const names = { tela: 'tela', camera: 'câmera', audio: 'microfone' };
    const final = path.join(path.dirname(s.file), `Gravação ${s.stamp.slice(0, 10)} ${s.stamp.slice(11).replace(/-/g, 'h').replace(/h(\d\d)$/, 'm$1s')} (${names[s.label] || s.label}).webm`);
    // copia os fluxos para um WebM com duração e índice (sem perder qualidade)
    await new Promise((resolve) => {
      const p = spawn(ffmpeg, ['-hide_banner', '-y', '-nostdin', '-fflags', '+genpts', '-i', s.file, '-c', 'copy', final], { windowsHide: true });
      p.on('error', () => resolve());
      p.on('close', (code) => {
        if (code === 0 && fs.existsSync(final)) fs.rm(s.file, { force: true }, () => {});
        else fs.renameSync(s.file, final); // se o FFmpeg falhar, fica o arquivo original
        resolve();
      });
    });
    return final;
  });
}

module.exports = { registerRecorder };
