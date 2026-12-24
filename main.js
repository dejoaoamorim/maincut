'use strict';
const { app, BrowserWindow, ipcMain, dialog, shell, Menu, net, nativeImage } = require('electron');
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
  // a tela travou ou caiu: recarrega, e ao abrir de novo o app oferece recuperar o projeto
  win.webContents.on('render-process-gone', (_e, details) => {
    if (details.reason === 'clean-exit' || !win || win.isDestroyed()) return;
    win.webContents.reload();
  });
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

// ---------- Automação: o Claude controla o maincut por MCP ----------
const { createAutomation } = require('./engine/automation-server');
let automation = null;
const auto = () => automation || (automation = createAutomation({ app, getWin: () => win, version: require('./package.json').version }));
ipcMain.handle('auto:status', () => auto().status());
ipcMain.handle('auto:start', () => auto().start());
ipcMain.handle('auto:stop', () => auto().stop());
ipcMain.handle('auto:set-port', (_e, p) => auto().setPort(p));
ipcMain.handle('auto:new-token', () => auto().newToken());
ipcMain.handle('auto:http-config', () => auto().httpConfig());
ipcMain.handle('auto:connect-desktop', () => { try { return auto().connectClaudeDesktop(); } catch (err) { return { error: err.message }; } });
ipcMain.handle('auto:code-command', () => auto().claudeCodeCommand());
ipcMain.handle('auto:copy', (_e, text) => { require('electron').clipboard.writeText(String(text || '')); return true; });
ipcMain.handle('media:silences', (_e, file, opts) => require('./engine/silence').findSilences(ff.FFMPEG, file, opts));

// ---------- área que segue o objeto (rastreamento num processo à parte) ----------
let trackJob = null;
ipcMain.handle('area:track', (_e, job) => new Promise((resolve) => {
  if (trackJob) return resolve({ error: 'Já existe um rastreamento em andamento.' });
  const jobFile = path.join(ff.WORK_DIR, `rastreio-${Date.now()}.json`);
  fs.writeFileSync(jobFile, JSON.stringify({ ...job, ffmpeg: ff.FFMPEG }));
  const child = require('child_process').fork(path.join(__dirname, 'engine', 'tracker-worker.js'), [jobFile], {
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' }, stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
  });
  trackJob = child;
  let result = null, err = '';
  child.stderr.on('data', (d) => { err = (err + d).slice(-4000); });
  child.on('message', (m) => {
    if (m.type === 'progress' && win) win.webContents.send('area:progress', m.p);
    if (m.type === 'done') result = m.kf;
    if (m.type === 'error') err += '\n' + m.message;
  });
  child.on('exit', () => {
    trackJob = null;
    fs.rm(jobFile, { force: true }, () => {});
    if (result) resolve({ kf: result });
    else if (child.__cancelled) resolve({ cancelled: true });
    else resolve({ error: err.trim().split('\n').pop() || 'o rastreamento falhou' });
  });
}));
ipcMain.handle('area:track-cancel', () => { if (trackJob) { trackJob.__cancelled = true; trackJob.kill(); } });

// ---------- gravar tela, câmera e microfone ----------
app.whenReady().then(() => {
  const { session, desktopCapturer } = require('electron');
  require('./engine/recorder-main').registerRecorder({ ipcMain, app, session, desktopCapturer, getWin: () => win, ffmpeg: ff.FFMPEG });
});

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

// Licença (GPLv3), avisos de terceiros e código-fonte, abertos pelo Sobre.
// O arquivo local vai junto no instalador (extraResources); se faltar, abre a página no GitHub.
const REPO_URL = 'https://github.com/dejoaoamorim/maincut';
ipcMain.handle('app:legal', async (_e, kind) => {
  const docs = { license: ['LICENSE.txt', 'LICENSE'], notices: ['THIRD-PARTY-NOTICES.md', 'THIRD-PARTY-NOTICES.md'] };
  if (kind === 'source') return shell.openExternal(REPO_URL);
  const doc = docs[kind];
  if (!doc) return false;
  const local = app.isPackaged ? path.join(process.resourcesPath, doc[0]) : path.join(__dirname, doc[1]);
  if (fs.existsSync(local) && !(await shell.openPath(local))) return true;
  return shell.openExternal(`${REPO_URL}/blob/main/${doc[1]}`);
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

// part: 'thumbs' (miniaturas), 'audio' (onda e picos) ou nada (tudo). A tela pede as duas
// partes ao mesmo tempo, e cada uma aparece assim que fica pronta.
ipcMain.handle('media:visuals', async (_e, file, type, duration, part) => {
  const out = {};
  if (part !== 'audio') try {
    if (type === 'video') {
      const g = await ff.thumbStrip(file, duration);
      const size = nativeImage.createFromPath(g.path).getSize();
      out.strip = g.path;
      // tamanho de cada quadro na grade (a timeline e o painel não esticam a imagem)
      if (size.width && size.height) out.grid = { count: g.count, cols: g.cols, rows: g.rows, fw: size.width / g.cols, fh: size.height / g.rows };
    }
    if (type === 'image') out.strip = file;
  } catch (_) { /* sem miniaturas, segue */ }
  if (part !== 'thumbs' && (type === 'audio' || type === 'video')) {
    // onda e picos em paralelo (cada um lê o áudio uma vez)
    const [wave, pk] = await Promise.all([
      ff.waveform(file).catch(() => null), // vídeo sem áudio
      ff.peaks(file).catch(() => null), // sem picos: a timeline usa a imagem da onda
    ]);
    if (wave) out.wave = wave;
    if (pk) out.peaks = pk;
  }
  return out;
});

// ---------- proxies: cópia leve do vídeo para a prévia (a exportação usa o original) ----------
const proxy = require('./engine/proxy');
let folders = null;
const proxyFolders = () => folders || (folders = require('./engine/proxy-folders').createProxyFolders({
  // AppData\Local, e não a pasta temporária: o Windows limpa a temporária sozinho
  defaultDir: process.platform === 'win32' && process.env.LOCALAPPDATA ? path.join(process.env.LOCALAPPDATA, 'maincut', 'proxies') : path.join(app.getPath('userData'), 'proxies'),
  legacyDirs: [proxy.PROXY_DIR],
  configFile: path.join(app.getPath('userData'), 'proxies-pasta.json'),
}));
const proxyStatus = (project) => {
  const files = proxy.listCache(proxyFolders().dirs(project).read);
  return { ...proxyFolders().status(project), count: files.length, bytes: files.reduce((s, f) => s + f.size, 0) };
};
ipcMain.handle('media:proxy', async (_e, file, opts) => {
  try {
    return await proxy.request(file, (p) => { if (win) win.webContents.send('proxy:progress', { file, p }); }, { all: !!(opts && opts.all), dirs: proxyFolders().dirs(opts && opts.project) });
  } catch (err) {
    return { error: err.message, cancelled: !!err.cancelled };
  }
});
ipcMain.handle('media:proxy-cancel', (_e, file) => proxy.cancel(file));
ipcMain.handle('media:proxy-clear', (_e, project) => proxy.clearCache(proxyFolders().dirs(project).read));
ipcMain.handle('proxy-folder:status', (_e, project) => proxyStatus(project));
ipcMain.handle('proxy-folder:mode', (_e, mode, project) => { proxyFolders().setMode(mode); return proxyStatus(project); });
ipcMain.handle('proxy-folder:choose', async (_e, project) => {
  const r = await dialog.showOpenDialog(win, { title: 'Pasta dos proxies', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Usar esta pasta' });
  if (r.canceled) return null;
  try { proxyFolders().setCustom(r.filePaths[0]); } catch (_) { return { error: 'O maincut não tem permissão para gravar nessa pasta. Escolha outra.' }; }
  return proxyStatus(project);
});
ipcMain.handle('proxy-folder:open', (_e, project) => {
  const dir = proxyFolders().target(project);
  try { fs.mkdirSync(dir, { recursive: true }); } catch (_) { return 'Pasta indisponível.'; }
  return shell.openPath(dir);
});
// ---------- reverso: cópia invertida do trecho para a prévia (fica junto dos proxies) ----------
const reverse = require('./engine/reverse');
ipcMain.handle('media:reverse', async (_e, { id, ...job }, project) => {
  try {
    return await reverse.request(job, proxyFolders().dirs(project), (p) => { if (win) win.webContents.send('reverse:progress', { id, p }); });
  } catch (err) {
    return { error: err.message, cancelled: !!err.cancelled };
  }
});
ipcMain.handle('media:reverse-cancel', () => reverse.cancelAll());
// ---------- movimento suave (mesclagem de quadros e fluxo óptico): cópia do trecho para a prévia ----------
const smooth = require('./engine/smooth');
ipcMain.handle('media:smooth', async (_e, job, project) => {
  try {
    return await smooth.request(job, proxyFolders().dirs(project), (p) => { if (win) win.webContents.send('smooth:progress', { id: job.id, p }); });
  } catch (err) {
    return { error: err.message, cancelled: !!err.cancelled };
  }
});
ipcMain.handle('media:smooth-cancel', (_e, id) => smooth.cancel(id));
app.on('will-quit', () => { proxy.cancel(); reverse.cancelAll(); smooth.cancel(); });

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

// ---------- salvamento automático e recuperação ----------
let autosaveStore = null;
const autosave = () => autosaveStore || (autosaveStore = require('./engine/autosave').createAutosave(path.join(app.getPath('userData'), 'autosave')));
ipcMain.handle('autosave:write', (_e, payload) => { try { return autosave().write(payload || {}); } catch (_) { return false; } });
ipcMain.handle('autosave:clear', () => { try { autosave().clear(); } catch (_) { /* nada a apagar */ } return true; });
ipcMain.handle('autosave:pending', () => autosave().read());
ipcMain.handle('autosave:discard', () => { try { return autosave().discard(); } catch (_) { return null; } });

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
  // trilhas de legendas: um único vídeo (lista do concat) em vez de um arquivo por legenda
  const subtitleLists = {};
  if (typeof textFiles.__blank === 'string') {
    const { concatList } = require('./engine/subtitles');
    for (const track of project.tracks.filter((t) => t.subtitles && !t.hidden)) {
      const clips = project.clips.filter((c) => c.trackId === track.id).sort((a, b) => a.start - b.start);
      if (!clips.length || !clips.every((c) => typeof textFiles[c.id] === 'string')) continue;
      const total = project.clips.reduce((e, c) => Math.max(e, c.start + c.length), 0);
      const list = path.join(jobDir, `legendas-${track.id}.txt`);
      fs.writeFileSync(list, concatList(clips.map((c) => ({ file: textFiles[c.id], start: c.start, length: c.length })), textFiles.__blank, total), 'utf8');
      subtitleLists[track.id] = list;
    }
  }
  // LUTs: cada arquivo + intensidade vira um .cube pronto (misturado com a imagem original)
  const lutFiles = {};
  const { lutKey } = require('./engine/effects');
  const lutMod = require('./engine/lut');
  for (const c of project.clips) {
    const k = lutKey(c.adjust);
    if (!k || lutFiles[k] !== undefined) continue;
    const [file, amt] = [k.slice(0, k.lastIndexOf('|')), Number(k.slice(k.lastIndexOf('|') + 1))];
    try {
      if (amt >= 100) lutFiles[k] = file;
      else {
        const out = path.join(jobDir, `lut-${Object.keys(lutFiles).length}.cube`);
        fs.writeFileSync(out, lutMod.cubeText(lutMod.parseCube(fs.readFileSync(file, 'utf8')), amt / 100));
        lutFiles[k] = out;
      }
      if (!fs.existsSync(lutFiles[k])) lutFiles[k] = null;
    } catch (_) { lutFiles[k] = null; } // LUT sumiu ou está com defeito: exporta sem ela
  }
  // vídeos em reverso ou com movimento suave: grava antes o trecho pronto (cancelar também vale aqui)
  let reversed, smoothed;
  try {
    currentExport = reverse.forExport(project, opts, jobDir, (name, p) => { if (win) win.webContents.send('export:stage', { label: `Invertendo ${name}…`, p }); });
    reversed = await currentExport.done;
    currentExport = smooth.forExport(project, opts, reversed, jobDir, (name, p) => { if (win) win.webContents.send('export:stage', { label: `Suavizando o movimento de ${name}…`, p }); });
    smoothed = await currentExport.done;
  } catch (err) {
    fs.rm(jobDir, { recursive: true, force: true }, () => {});
    return { error: err.message, details: err.details || '', cancelled: !!err.cancelled };
  } finally {
    currentExport = null;
  }
  const filterFile = path.join(jobDir, 'filter.txt');
  const built = buildExport(project, { ...opts, textFiles, filterFile, stems, subtitleLists, lutFiles, reversed, smoothed });
  fs.writeFileSync(filterFile, built.filter, 'utf8');
  const started = Date.now();
  currentExport = ff.runWithProgress(built.args, built.total, (p) => {
    if (win) win.webContents.send('export:progress', p);
  }, {
    watchdog: built.args.some((a) => /^h264_(nvenc|qsv|amf)$/.test(a)), // só a placa de vídeo trava assim
    onFinalizing: () => { if (win) win.webContents.send('export:finalizing'); },
  });
  try {
    await currentExport.done;
    let bytes = 0;
    try { bytes = fs.statSync(opts.output).size; } catch (_) {}
    return { output: opts.output, seconds: (Date.now() - started) / 1000, bytes };
  } catch (err) {
    // não deixa para trás um arquivo pela metade, que não abre (só se esta exportação chegou a gravar nele)
    try {
      if (fs.statSync(opts.output).mtimeMs >= started - 2000) await fs.promises.rm(opts.output, { force: true, maxRetries: 5, retryDelay: 200 });
    } catch (_) { /* nem chegou a ser criado, ou está em uso */ }
    return { error: err.message, details: err.details || '', cancelled: !!err.cancelled, stalled: !!err.stalled };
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

// ---------- atualização automática (página de Releases do GitHub) ----------
const RELEASES_API = 'https://api.github.com/repos/dejoaoamorim/maincut/releases/latest';
const verParts = (v) => String(v || '').replace(/^v/i, '').split(/[.-]/).slice(0, 3).map((n) => parseInt(n, 10) || 0);
function newerThan(a, b) {
  const x = verParts(a), y = verParts(b);
  for (let i = 0; i < 3; i++) { if (x[i] !== y[i]) return x[i] > y[i]; }
  return false;
}
let updateInfo = null;
let updateFile = null;
ipcMain.handle('update:check', async () => {
  // MAINCUT_TEST_VERSION: só para os testes simularem uma versão antiga
  const current = process.env.MAINCUT_TEST_VERSION || require('./package.json').version;
  try {
    const res = await net.fetch(RELEASES_API, { headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'maincut/' + current } });
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const rel = await res.json();
    const latest = String(rel.tag_name || '').replace(/^v/i, '');
    const asset = (rel.assets || []).find((a) => /^maincut-Setup-.*\.exe$/i.test(a.name));
    if (!latest || !asset || !newerThan(latest, current)) return { upToDate: true, current, latest };
    updateInfo = { version: latest, url: asset.browser_download_url, size: asset.size, name: asset.name, digest: asset.digest || '', notes: String(rel.body || '').slice(0, 4000) };
    return { available: true, current, ...updateInfo };
  } catch (err) {
    return { error: err.message, offline: true };
  }
});
ipcMain.handle('update:download', async () => {
  if (!updateInfo) return { error: 'Procure a atualização primeiro.' };
  const dir = path.join(app.getPath('temp'), 'maincut-atualizacao');
  fs.mkdirSync(dir, { recursive: true });
  const file = path.join(dir, updateInfo.name);
  try {
    const res = await net.fetch(updateInfo.url);
    if (!res.ok) return { error: `HTTP ${res.status}` };
    const total = Number(res.headers.get('content-length')) || updateInfo.size || 0;
    const hash = require('crypto').createHash('sha256');
    const out = fs.createWriteStream(file + '.part');
    const reader = res.body.getReader();
    let got = 0, last = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      hash.update(value);
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      if (total && got - last > 1e6) { last = got; if (win) win.webContents.send('update:progress', got / total); }
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    // o GitHub informa o SHA-256 do instalador: confere antes de rodar
    const digest = hash.digest('hex');
    if (updateInfo.digest && updateInfo.digest.startsWith('sha256:') && updateInfo.digest.slice(7).toLowerCase() !== digest) {
      fs.rmSync(file + '.part', { force: true });
      return { error: 'O arquivo baixado não confere com o da página de versões. Tente de novo.' };
    }
    fs.renameSync(file + '.part', file);
    updateFile = file;
    return { ok: true };
  } catch (err) {
    return { error: err.message };
  }
});
ipcMain.handle('update:install', () => {
  if (!updateFile || !fs.existsSync(updateFile)) return { error: 'Baixe a atualização primeiro.' };
  // instalador do electron-builder: /S instala sem perguntas na mesma pasta e --force-run abre o maincut no fim
  const { spawn } = require('child_process');
  const child = spawn(updateFile, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' });
  child.unref();
  setTimeout(() => { if (win) win.__allowClose = true; app.quit(); }, 400);
  return { ok: true };
});

// ---------- legendas automáticas (IA local) ----------
// O modelo de fala (NVIDIA Parakeet TDT 0.6B v3, licença CC-BY-4.0, convertido pelo sherpa-onnx) tem
// ~490 MB: é baixado na primeira vez que alguém usa as legendas, e não vai no instalador.
const ASR_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/sherpa-onnx-nemo-parakeet-tdt-0.6b-v3-int8.tar.bz2';
const VAD_URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models/silero_vad.onnx';
const ASR_FILES = ['encoder.int8.onnx', 'decoder.int8.onnx', 'joiner.int8.onnx', 'tokens.txt', 'silero_vad.onnx'];
const asrUserDir = () => path.join(app.getPath('userData'), 'modelos-ia', 'legendas');
function asrModelDir() {
  const cands = [process.env.MAINCUT_ASR_MODEL, process.resourcesPath && path.join(process.resourcesPath, 'models', 'legendas'), asrUserDir()].filter(Boolean);
  return cands.find((d) => ASR_FILES.every((f) => fs.existsSync(path.join(d, f)))) || null;
}
let asrDownload = null;
let asrJob = null;
ipcMain.handle('subs:status', () => ({ ready: !!asrModelDir(), downloading: !!asrDownload }));
ipcMain.handle('subs:download', async () => {
  if (asrModelDir()) return { ok: true };
  if (asrDownload) return asrDownload.promise;
  const dest = asrUserDir();
  const tmp = dest + '.baixando';
  const ctrl = new AbortController();
  const send = (stage, p) => { if (win) win.webContents.send('subs:download', { stage, p }); };
  const promise = (async () => {
    fs.rmSync(tmp, { recursive: true, force: true });
    fs.mkdirSync(tmp, { recursive: true });
    // 1) detector de voz (pequeno)
    const vr = await net.fetch(VAD_URL, { signal: ctrl.signal });
    if (!vr.ok) throw new Error(`HTTP ${vr.status}`);
    fs.writeFileSync(path.join(tmp, 'silero_vad.onnx'), Buffer.from(await vr.arrayBuffer()));
    // 2) modelo de fala: baixa para o disco (com progresso) e depois descompacta
    const res = await net.fetch(ASR_URL, { signal: ctrl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const total = Number(res.headers.get('content-length')) || 487e6;
    const archive = path.join(tmp, 'modelo.tar.bz2');
    const out = fs.createWriteStream(archive);
    let got = 0, lastSent = 0;
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      got += value.length;
      if (!out.write(value)) await new Promise((r) => out.once('drain', r));
      if (got - lastSent > 2e6) { lastSent = got; send('download', Math.min(1, got / total)); }
    }
    await new Promise((r, j) => out.end((e) => (e ? j(e) : r())));
    send('extract', 0);
    const bz = require('unbzip2-stream');
    const tar = require('tar');
    const size = fs.statSync(archive).size;
    let read = 0;
    await new Promise((resolve, reject) => {
      const src = fs.createReadStream(archive);
      src.on('data', (d) => { read += d.length; send('extract', Math.min(0.99, read / size)); });
      const x = tar.x({ cwd: tmp, strip: 1, filter: (p) => ASR_FILES.includes(path.basename(p)) && !/test_wavs/.test(p) });
      src.on('error', reject);
      x.on('error', reject);
      x.on('finish', resolve);
      src.pipe(bz()).on('error', reject).pipe(x);
    });
    fs.rmSync(archive, { force: true });
    if (!ASR_FILES.every((f) => fs.existsSync(path.join(tmp, f)))) throw new Error('o arquivo baixado está incompleto');
    fs.rmSync(dest, { recursive: true, force: true });
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    fs.renameSync(tmp, dest);
    send('done', 1);
    return { ok: true };
  })().catch((err) => {
    fs.rm(tmp, { recursive: true, force: true }, () => {});
    return { ok: false, cancelled: ctrl.signal.aborted, message: ctrl.signal.aborted ? 'cancelado' : err.message };
  }).finally(() => { asrDownload = null; });
  asrDownload = { promise, cancel: () => ctrl.abort() };
  return promise;
});
ipcMain.handle('subs:download-cancel', () => { if (asrDownload) asrDownload.cancel(); });

/** Transcreve trechos de arquivos: [{ file, from, dur }] -> [{ words: [{ w, s, e }] }] */
ipcMain.handle('subs:transcribe', async (_e, segments) => {
  const dir = asrModelDir();
  if (!dir) return { error: 'O modelo de legendas ainda não foi baixado.' };
  if (asrJob) return { error: 'Já existe uma transcrição em andamento.' };
  const jobFile = path.join(ff.WORK_DIR, 'legendas-' + Date.now() + '.json');
  fs.writeFileSync(jobFile, JSON.stringify({ modelDir: dir, ffmpeg: ff.FFMPEG, segments }));
  const { fork } = require('child_process');
  return new Promise((resolve) => {
    const child = fork(path.join(__dirname, 'engine', 'transcribe-worker.js'), [jobFile], {
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1' },
      stdio: ['ignore', 'ignore', 'pipe', 'ipc'],
      windowsHide: true,
    });
    asrJob = child;
    let err = '', result = null;
    child.stderr.on('data', (d) => { err += d.toString(); if (err.length > 20000) err = err.slice(-10000); });
    child.on('message', (m) => {
      if (m.type === 'progress' && win) win.webContents.send('subs:progress', m.p);
      if (m.type === 'done') result = m.segments;
      if (m.type === 'error') err += '\n' + m.message;
    });
    child.on('exit', (code) => {
      asrJob = null;
      fs.rm(jobFile, { force: true }, () => {});
      if (result) resolve({ segments: result });
      else if (child.__cancelled) resolve({ cancelled: true });
      else resolve({ error: 'A transcrição falhou. ' + err.trim().split('\n').slice(-2).join(' '), code });
    });
  });
});
ipcMain.handle('subs:cancel', () => { if (asrJob) { asrJob.__cancelled = true; asrJob.kill(); } });
ipcMain.handle('subs:save-srt', async (_e, text, name) => {
  const r = await dialog.showSaveDialog(win, { title: 'Salvar legendas', defaultPath: (name || 'legendas') + '.srt', filters: [{ name: 'Legendas SRT', extensions: ['srt'] }] });
  if (r.canceled) return null;
  fs.writeFileSync(r.filePath, '﻿' + text, 'utf8');
  return r.filePath;
});
ipcMain.handle('subs:open-srt', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar legendas', properties: ['openFile'], filters: [{ name: 'Legendas', extensions: ['srt', 'vtt'] }] });
  if (r.canceled) return null;
  const buf = fs.readFileSync(r.filePaths[0]);
  let text = buf.toString('utf8');
  if (text.includes('�')) text = buf.toString('latin1'); // SRT antigo em Windows-1252
  return text;
});

// ---------- LUTs de cor (.cube) ----------
// A LUT escolhida é copiada para a pasta do maincut: o projeto continua funcionando se o original mudar de lugar.
ipcMain.handle('lut:import', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importar LUT de cor', properties: ['openFile'], filters: [{ name: 'LUT 3D', extensions: ['cube'] }] });
  if (r.canceled) return null;
  const src = r.filePaths[0];
  const text = fs.readFileSync(src, 'utf8');
  try { require('./engine/lut').parseCube(text); } catch (err) { return { error: err.message }; }
  const dir = path.join(app.getPath('userData'), 'luts');
  fs.mkdirSync(dir, { recursive: true });
  const hash = require('crypto').createHash('md5').update(text).digest('hex').slice(0, 10);
  const base = path.basename(src, path.extname(src));
  const dest = path.join(dir, `${base.replace(/[^\w\- ]/g, '').slice(0, 40) || 'lut'}-${hash}.cube`);
  if (!fs.existsSync(dest)) fs.writeFileSync(dest, text);
  return { file: dest, name: base };
});
ipcMain.handle('lut:read', (_e, file) => { try { return fs.readFileSync(file, 'utf8'); } catch (_) { return null; } });

// ---------- estabilizar vídeo (vid.stab do FFmpeg, em duas passadas) ----------
// Gera uma cópia estabilizada só do trecho usado na timeline, salva em Vídeos\maincut.
const STAB_LEVELS = {
  leve: { shakiness: 4, smoothing: 10 },
  media: { shakiness: 6, smoothing: 22 },
  forte: { shakiness: 9, smoothing: 40 },
};
let stabJob = null;
ipcMain.handle('video:stabilize', async (_e, { file, from, dur, level }) => {
  if (stabJob) return { error: 'Já existe uma estabilização em andamento.' };
  const L = STAB_LEVELS[level] || STAB_LEVELS.media;
  let outDir = path.join(app.getPath('videos'), 'maincut');
  try { fs.mkdirSync(outDir, { recursive: true }); } catch (_) { outDir = path.join(app.getPath('documents'), 'maincut'); fs.mkdirSync(outDir, { recursive: true }); }
  const base = path.basename(file, path.extname(file));
  let out = path.join(outDir, `${base} (estabilizado).mp4`);
  for (let i = 2; fs.existsSync(out); i++) out = path.join(outDir, `${base} (estabilizado ${i}).mp4`);
  const trf = path.join(ff.WORK_DIR, `stab-${Date.now()}.trf`);
  const { filterPath } = require('./engine/lut');
  const range = ['-ss', String(Math.max(0, from || 0)), '-t', String(Math.max(0.1, dur)), '-i', file];
  const send = (p) => { if (win) win.webContents.send('stab:progress', p); };
  stabJob = { cancel: () => {} };
  try {
    // 1) analisa o tremido
    stabJob = ff.runWithProgress(['-hide_banner', '-y', '-nostdin', ...range, '-vf', `vidstabdetect=shakiness=${L.shakiness}:accuracy=15:result=${filterPath(trf)}`, '-an', '-f', 'null', '-progress', 'pipe:1', '-nostats', '-'], dur, (p) => send(p * 0.45));
    await stabJob.done;
    // 2) corrige (com um zoom mínimo automático para não aparecer borda preta)
    const tmp = out + '.part.mp4';
    stabJob = ff.runWithProgress(['-hide_banner', '-y', '-nostdin', ...range,
      '-vf', `vidstabtransform=input=${filterPath(trf)}:smoothing=${L.smoothing}:optzoom=1:zoomspeed=0.2:interpol=bicubic,unsharp=5:5:0.5:3:3:0.3,format=yuv420p`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17', '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', '-progress', 'pipe:1', '-nostats', tmp], dur, (p) => send(0.45 + p * 0.55));
    await stabJob.done;
    fs.renameSync(tmp, out);
    send(1);
    return { output: out };
  } catch (err) {
    fs.rm(out + '.part.mp4', { force: true }, () => {});
    return err.cancelled ? { cancelled: true } : { error: err.message, details: err.details || '' };
  } finally {
    stabJob = null;
    fs.rm(trf, { force: true }, () => {});
  }
});
ipcMain.handle('video:stabilize-cancel', () => { if (stabJob) stabJob.cancel(); });

// ---------- modelos de GC ----------
const templatesDir = () => { const d = path.join(app.getPath('userData'), 'modelos'); fs.mkdirSync(d, { recursive: true }); return d; };
const safeId = (id) => String(id).replace(/[^a-zA-Z0-9_-]/g, '');
// pasta compartilhada da equipe (rede ou Google Drive sincronizado): todos os maincut leem e salvam nela
const sharedCfgFile = () => path.join(app.getPath('userData'), 'modelos-pasta.json');
const sharedDir = () => { try { const d = JSON.parse(fs.readFileSync(sharedCfgFile(), 'utf8')).dir; return d && fs.existsSync(d) ? d : null; } catch (_) { return null; } };
function readTemplatesFrom(dir, shared) {
  const out = [];
  let files = [];
  try { files = fs.readdirSync(dir); } catch (_) { return out; }
  for (const f of files) {
    const file = path.join(dir, f);
    try {
      if (f.endsWith('.json')) {
        const t = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (t && t.group) out.push(shared ? { ...t, shared: true } : t);
      } else if (shared && f.endsWith('.gcpack')) {
        // um pacote solto na pasta também vale: cada modelo dele aparece para a equipe
        const pack = JSON.parse(fs.readFileSync(file, 'utf8'));
        for (const t of pack.templates || []) if (t && t.group) out.push({ ...t, id: 'p-' + safeId(f) + '-' + safeId(t.id), shared: true, readOnly: true });
      }
    } catch (_) { /* arquivo corrompido ou ainda sincronizando: ignora */ }
  }
  return out;
}
ipcMain.handle('templates:list', () => {
  const out = readTemplatesFrom(templatesDir(), false);
  const sd = sharedDir();
  if (sd) out.push(...readTemplatesFrom(sd, true));
  return out.sort((a, b) => (a.created || 0) - (b.created || 0));
});
ipcMain.handle('templates:save', (_e, tpl, toShared) => {
  const dir = toShared ? sharedDir() : templatesDir();
  if (!dir) throw new Error('A pasta da equipe não está disponível.');
  const { shared, readOnly, ...clean } = tpl;
  fs.writeFileSync(path.join(dir, safeId(tpl.id) + '.json'), JSON.stringify(clean));
  return true;
});
ipcMain.handle('templates:delete', (_e, id, fromShared) => {
  const dir = fromShared ? sharedDir() : templatesDir();
  if (!dir) return false;
  const f = path.join(dir, safeId(id) + '.json');
  if (fs.existsSync(f)) fs.unlinkSync(f);
  return true;
});
ipcMain.handle('templates:shared-get', () => {
  let dir = null;
  try { dir = JSON.parse(fs.readFileSync(sharedCfgFile(), 'utf8')).dir || null; } catch (_) {}
  return { dir, available: !!(dir && fs.existsSync(dir)) };
});
ipcMain.handle('templates:shared-choose', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Pasta de modelos da equipe', properties: ['openDirectory', 'createDirectory'], buttonLabel: 'Usar esta pasta' });
  if (r.canceled) return null;
  const dir = r.filePaths[0];
  try { fs.accessSync(dir, fs.constants.W_OK); } catch (_) { return { dir, readOnlyFolder: true }; }
  fs.writeFileSync(sharedCfgFile(), JSON.stringify({ dir }));
  return { dir };
});
ipcMain.handle('templates:shared-clear', () => { fs.rmSync(sharedCfgFile(), { force: true }); return true; });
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
