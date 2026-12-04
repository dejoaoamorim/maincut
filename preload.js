'use strict';
const { contextBridge, ipcRenderer, webUtils } = require('electron');

const invoke = (ch, ...args) => ipcRenderer.invoke(ch, ...args);

contextBridge.exposeInMainWorld('mc', {
  openMediaDialog: () => invoke('dialog:open-media'),
  probe: (file) => invoke('media:probe', file),
  visuals: (file, type, duration) => invoke('media:visuals', file, type, duration),
  mediaExists: (files) => invoke('media:exists', files),
  relink: (name) => invoke('dialog:relink', name),
  saveProject: (json, filePath, saveAs) => invoke('project:save', json, filePath, saveAs),
  openProject: (givenPath) => invoke('project:open', givenPath),
  pendingFile: () => invoke('app:pending-file'),
  closeNow: () => invoke('app:close-now'),
  version: () => invoke('app:version'),
  supportRequest: (email, version) => invoke('support:request', email, version),
  supportMail: (email) => invoke('support:mail', email),
  encoders: () => invoke('export:encoders'),
  chooseExport: (name, format) => invoke('export:choose', name, format),
  runExport: (payload) => invoke('export:run', payload),
  cancelExport: () => invoke('export:cancel'),
  extractAudio: (args) => invoke('audio:extract', args),
  denoisePreview: (file, level) => invoke('audio:denoise-preview', file, level),
  processedAudio: (file, settings, duration) => invoke('audio:processed', file, settings, duration),
  aiAvailable: () => invoke('ai:available'),
  showInFolder: (file) => invoke('shell:show', file),
  templatesList: () => invoke('templates:list'),
  templatesSave: (tpl) => invoke('templates:save', tpl),
  templatesDelete: (id) => invoke('templates:delete', id),
  templatesExport: (list, name) => invoke('templates:export', list, name),
  templatesImport: () => invoke('templates:import'),
  templateAsset: (dataUrl, name) => invoke('templates:asset', dataUrl, name),
  fileDataUrl: (file) => invoke('file:dataurl', file),
  openFile: (file) => invoke('shell:open', file),
  confirm: (opts) => invoke('dialog:confirm', opts),
  pathForFile: (file) => webUtils.getPathForFile(file),
  on: (channel, cb) => {
    const allowed = ['export:progress', 'export:stage', 'separate:progress', 'app:before-close', 'project:open-path'];
    if (!allowed.includes(channel)) return () => {};
    const h = (_e, ...a) => cb(...a);
    ipcRenderer.on(channel, h);
    return () => ipcRenderer.removeListener(channel, h);
  },
});
