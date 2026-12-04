'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, net } = require('electron');
const path = require('path');
const fs = require('fs');
const ff = require('./engine/ffmpeg');
const { buildExport } = require('./engine/exportBuilder');

let win = null;
let currentExport = null;
let pendingOpenFile = process.argv.find((a) => a.toLowerCase().endsWith('.maincut')) || null;

const MEDIA_FILTERS = [
  { name: 'Vídeo, áudio e imagem', extensions: ['mp4', 'mov', 'm4v', 'mkv', 'avi', 'webm', 'wmv', 'flv', 'mts', 'm2ts', '3gp', 'mp3', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'flac', 'wma', 'png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] },
  { name: 'Todos os arquivos', extensions: ['*'] },
];

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 1100,
    minHeight: 680,
    backgroundColor: '#0e1014',
    title: 'maincut',
    icon: path.join(__dirname, 'build', 'icon.png'),
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      backgroundThrottling: false,
    },
  });
  Menu.setApplicationMenu(null);
  win.loadFile(path.join(__dirname, 'src', 'index.html'));
  win.once('ready-to-show', () => { win.maximize(); win.show(); });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.on('close', (e) => {
    if (win.__allowClose) return;
    e.preventDefault();
    win.webContents.send('app:before-close');
  });
}

// Um único maincut aberto: abrir um projeto pelo Explorer envia para a janela existente
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', (_e, argv) => {
    const f = argv.find((a) => a.toLowerCase().endsWith('.maincut'));
    if (win) {
      if (win.isMinimized()) win.restore();
      win.focus();
      if (f) win.webContents.send('project:open-path', f);
    }
  });
  app.whenReady().then(createWindow);
}
app.on('window-all-closed', () => app.quit());

// ---------- IPC ----------
ipcMain.handle('app:pending-file', () => { const f = pendingOpenFile; pendingOpenFile = null; return f; });
ipcMain.handle('app:close-now', () => { if (win) { win.__allowClose = true; win.close(); } });
ipcMain.handle('app:version', () => require('./package.json').version);

// ---------- suporte: o pedido chega no e-mail do João ----------
// Web3Forms (feito para envio por apps): a chave de acesso é criada em web3forms.com com o
// e-mail do João. Sem a chave, tenta o FormSubmit. Se nada der certo, o app oferece abrir
// o programa de e-mail do usuário com a mensagem pronta.
const SUPPORT_EMAIL = 'dejoaoamorim@gmail.com';
const WEB3FORMS_KEY = '11466e4b-1815-4008-9ec0-e25d3d99153c';
function supportText(email) { return `João, um usuário precisa de ajuda, o endereço de e-mail dele é ${email}`; }
ipcMain.handle('support:request', async (_e, email, version) => {
  const clean = String(email || '').trim().slice(0, 200);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(clean)) return { ok: false };
  const ver = 'maincut ' + (version || require('./package.json').version) + ' · ' + process.platform;
  const payload = { subject: 'maincut: um usuário precisa de ajuda', message: supportText(clean), email: clean, versao: ver };
  const url = WEB3FORMS_KEY ? 'https://api.web3forms.com/submit' : 'https://formsubmit.co/ajax/' + SUPPORT_EMAIL;
  const body = WEB3FORMS_KEY
    ? { access_key: WEB3FORMS_KEY, from_name: 'maincut', ...payload }
    : { _subject: payload.subject, _template: 'basic', _captcha: 'false', _replyto: clean, mensagem: payload.message, email: clean, versao: ver };
  try {
    const res = await net.fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json' }, body: JSON.stringify(body) });
    const data = await res.json().catch(() => ({}));
    const msg = String(data.message || '');
    const activation = /activat|ativa/i.test(msg); // FormSubmit: primeiro envio pede ativação por e-mail
    return { ok: (res.ok && String(data.success) !== 'false') || activation, message: msg || `HTTP ${res.status}` };
  } catch (err) {
    return { ok: false, offline: true, message: err.message };
  }
});
ipcMain.handle('support:mail', (_e, email) => {
  const q = `subject=${encodeURIComponent('maincut: pedido de ajuda')}&body=${encodeURIComponent(supportText(String(email || '').trim()))}`;
  return shell.openExternal(`mailto:${SUPPORT_EMAIL}?${q}`);
});

ipcMain.handle('dialog:open-media', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar mídia', properties: ['openFile', 'multiSelections'], filters: MEDIA_FILTERS });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('media:probe', async (_e, file) => {
  if (path.extname(file).toLowerCase() === '.gif') {
    const video = await ff.gifToVideo(file).catch(() => null);
    if (video) {
      const info = await ff.probe(video);
      return { ...info, type: 'video', hasAudio: false, alpha: true, path: video, origPath: file, name: path.basename(file) };
    }
  }
  const info = await ff.probe(file);
  return { ...info, path: file, name: path.basename(file) };
});

ipcMain.handle('media:visuals', async (_e, file, type, duration) => {
  const out = {};
  try {
    if (type === 'video') out.strip = await ff.thumbStrip(file, duration, 10);
    if (type === 'image') out.strip = file;
  } catch (_) { /* sem miniaturas, segue */ }
  try {
    if (type === 'audio' || type === 'video') out.wave = await ff.waveform(file);
  } catch (_) { /* vídeo sem áudio */ }
  return out;
});

ipcMain.handle('project:save', async (_e, json, filePath, saveAs) => {
  let target = filePath;
  if (!target || saveAs) {
    const r = await dialog.showSaveDialog(win, {
      title: 'Salvar projeto',
      defaultPath: target || 'Meu projeto.maincut',
      filters: [{ name: 'Projeto maincut', extensions: ['maincut'] }],
    });
    if (r.canceled) return null;
    target = r.filePath;
  }
  fs.writeFileSync(target, json, 'utf8');
  return target;
});

ipcMain.handle('project:open', async (_e, givenPath) => {
  let target = givenPath;
  if (!target) {
    const r = await dialog.showOpenDialog(win, { title: 'Abrir projeto', properties: ['openFile'], filters: [{ name: 'Projeto maincut', extensions: ['maincut'] }] });
    if (r.canceled) return null;
    target = r.filePaths[0];
  }
  const data = fs.readFileSync(target, 'utf8');
  return { path: target, data };
});

ipcMain.handle('media:exists', (_e, files) => files.map((f) => fs.existsSync(f)));

ipcMain.handle('dialog:relink', async (_e, name) => {
  const r = await dialog.showOpenDialog(win, { title: `Localizar "${name}"`, properties: ['openFile'], filters: MEDIA_FILTERS });
  return r.canceled ? null : r.filePaths[0];
});

ipcMain.handle('export:encoders', () => ff.detectEncoders());

ipcMain.handle('export:choose', async (_e, defaultName, format) => {
  const names = { mp4: 'Vídeo MP4', mov: 'Vídeo MOV', webm: 'Vídeo WebM', mp3: 'Áudio MP3', wav: 'Áudio WAV' };
  const r = await dialog.showSaveDialog(win, {
    title: 'Exportar',
    defaultPath: `${defaultName}.${format}`,
    filters: [{ name: names[format] || format, extensions: [format] }],
  });
  return r.canceled ? null : r.filePath;
});

ipcMain.handle('export:run', async (_e, payload) => {
  if (currentExport) throw new Error('Já existe uma exportação em andamento.');
  const { project, opts, textImages } = payload;
  const jobDir = path.join(ff.WORK_DIR, 'export-' + Date.now());
  fs.mkdirSync(jobDir, { recursive: true });
  const textFiles = {};
  for (const [id, data] of Object.entries(textImages || {})) {
    if (Array.isArray(data)) {
      // GC animado: um PNG por quadro (quadros repetidos chegam como a mesma string)
      const dir = path.join(jobDir, `g-${id}`);
      fs.mkdirSync(dir);
      let lastUrl = null, lastBuf = null;
      data.forEach((url, i) => {
        if (url !== lastUrl) { lastBuf = Buffer.from(url.split(',')[1], 'base64'); lastUrl = url; }
        fs.writeFileSync(path.join(dir, `f${String(i).padStart(5, '0')}.png`), lastBuf);
      });
      textFiles[id] = { pattern: path.join(dir, 'f%05d.png'), frames: data.length };
    } else {
      const f = path.join(jobDir, `text-${id}.png`);
      fs.writeFileSync(f, Buffer.from(data.split(',')[1], 'base64'));
      textFiles[id] = f;
    }
  }
  // voz removida/isolada: garante a separação (fica em cache) antes de montar a exportação
  const stems = {};
  const needSep = project.clips.filter((c) => c.audio && (c.audio.voice === 'remove' || c.audio.voice === 'isolate') && !c.audio.muted);
  for (const c of needSep) {
    const m = project.media.find((x) => x.id === c.mediaId);
    if (!m || stems[m.id]) continue;
    try {
      stems[m.id] = await ff.separate(m.path, m.duration, (p) => { if (win) win.webContents.send('export:stage', { label: `Separando voz e música de ${m.name}…`, p }); });
    } catch (err) {
      fs.rm(jobDir, { recursive: true, force: true }, () => {});
      return { error: err.message, details: '' };
    }
  }
  const filterFile = path.join(jobDir, 'filter.txt');
  const built = buildExport(project, { ...opts, textFiles, filterFile, stems });
  fs.writeFileSync(filterFile, built.filter, 'utf8');
  const started = Date.now();
  currentExport = ff.runWithProgress(built.args, built.total, (p) => {
    if (win) win.webContents.send('export:progress', p);
  });
  try {
    await currentExport.done;
    return { output: opts.output, seconds: (Date.now() - started) / 1000 };
  } catch (err) {
    return { error: err.message, details: err.details || '', cancelled: !!err.cancelled };
  } finally {
    currentExport = null;
    fs.rm(jobDir, { recursive: true, force: true }, () => {});
  }
});

ipcMain.handle('export:cancel', () => { if (currentExport) currentExport.cancel(); });

ipcMain.handle('audio:extract', async (_e, { file, inPoint, length, baseName }) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Salvar áudio separado',
    defaultPath: `${baseName} (áudio).mp3`,
    filters: [{ name: 'Áudio MP3', extensions: ['mp3'] }, { name: 'Áudio WAV', extensions: ['wav'] }],
  });
  if (r.canceled) return null;
  const fmt = r.filePath.toLowerCase().endsWith('.wav') ? 'wav' : 'mp3';
  await ff.extractAudio(file, inPoint, length, r.filePath, fmt);
  return r.filePath;
});

ipcMain.handle('audio:denoise-preview', (_e, file, level) => ff.denoisePreview(file, level));
ipcMain.handle('audio:processed', (_e, file, settings, duration) => {
  // só os campos de efeito de som; o motor monta os filtros
  const s = settings || {};
  const voice = s.voice === 'remove' || s.voice === 'isolate' ? s.voice : '';
  return ff.processedAudio(file, { noise: s.noise || '', denoise: s.denoise || 0, eq: s.eq || {}, pitch: Number(s.pitch) || 0, reverse: !!s.reverse, voice },
    duration, (p) => { if (win) win.webContents.send('separate:progress', { file, p }); });
});
ipcMain.handle('ai:available', () => !!ff.modelDir());

// ---------- modelos de GC ----------
const templatesDir = () => { const d = path.join(app.getPath('userData'), 'modelos'); fs.mkdirSync(d, { recursive: true }); return d; };
const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
ipcMain.handle('templates:list', () => {
  const out = [];
  for (const f of fs.readdirSync(templatesDir())) {
    if (!f.endsWith('.json')) continue;
    try { out.push(JSON.parse(fs.readFileSync(path.join(templatesDir(), f), 'utf8'))); } catch (_) { /* arquivo corrompido: ignora */ }
  }
  return out.sort((a, b) => (a.created || 0) - (b.created || 0));
});
ipcMain.handle('templates:save', (_e, tpl) => {
  fs.writeFileSync(path.join(templatesDir(), safeId(tpl.id) + '.json'), JSON.stringify(tpl));
  return true;
});
ipcMain.handle('templates:delete', (_e, id) => {
  const f = path.join(templatesDir(), safeId(id) + '.json');
  if (fs.existsSync(f)) fs.unlinkSync(f);
  return true;
});
ipcMain.handle('templates:export', async (_e, templates, name) => {
  const r = await dialog.showSaveDialog(win, {
    title: 'Exportar modelos de GC',
    defaultPath: (name || 'modelos') + '.gcpack',
    filters: [{ name: 'Pacote de modelos maincut', extensions: ['gcpack'] }],
  });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, JSON.stringify({ maincut: 'gcpack', version: 1, templates }));
  return r.filePath;
});
ipcMain.handle('templates:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar modelos de GC', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Pacote de modelos maincut', extensions: ['gcpack', 'json'] }] });
  if (r.canceled) return 0;
  let n = 0;
  for (const file of r.filePaths) {
    try {
      const data = JSON.parse(fs.readFileSync(file, 'utf8'));
      const list = Array.isArray(data.templates) ? data.templates : data.group ? [data] : [];
      for (const t of list) {
        if (!t || !t.group || !Array.isArray(t.group.layers)) continue;
        const id = 'u-' + Math.random().toString(36).slice(2, 10);
        fs.writeFileSync(path.join(templatesDir(), id + '.json'), JSON.stringify({ ...t, id, builtin: false }));
        n++;
      }
    } catch (_) { /* arquivo inválido */ }
  }
  return n;
});
ipcMain.handle('templates:asset', (_e, dataUrl, name) => {
  const dir = path.join(app.getPath('userData'), 'modelos-imagens');
  fs.mkdirSync(dir, { recursive: true });
  const m = /^data:([^;]+);base64,(.*)$/s.exec(dataUrl || '');
  if (!m) throw new Error('imagem inválida');
  const ext = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }[m[1]] || path.extname(name || '.png') || '.png';
  const buf = Buffer.from(m[2], 'base64');
  const hash = require('crypto').createHash('md5').update(buf).digest('hex').slice(0, 16);
  const base = path.basename(name || 'imagem', path.extname(name || '')).replace(/[^\w\- ]/g, '').slice(0, 40) || 'imagem';
  const file = path.join(dir, `${base}-${hash}${ext}`);
  if (!fs.existsSync(file)) fs.writeFileSync(file, buf);
  return file;
});
ipcMain.handle('file:dataurl', (_e, file) => {
  const ext = path.extname(file).toLowerCase();
  const mime = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif', '.bmp': 'image/bmp' }[ext] || 'application/octet-stream';
  return `data:${mime};base64,` + fs.readFileSync(file).toString('base64');
});

ipcMain.handle('shell:show', (_e, file) => shell.showItemInFolder(file));
ipcMain.handle('shell:open', (_e, file) => shell.openPath(file));

ipcMain.handle('dialog:confirm', async (_e, { message, detail, buttons }) => {
  const r = await dialog.showMessageBox(win, { type: 'question', message, detail, buttons, defaultId: 0, cancelId: buttons.length - 1, noLink: true });
  return r.response;
});
