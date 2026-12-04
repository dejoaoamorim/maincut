'use strict';
/**
 * Teste da Automação (MCP): liga o servidor, conversa pela ponte (mcp-bridge.js, como o
 * Claude Desktop faz) e confere que as ferramentas mexem no projeto aberto.
 * Uso: npx electron test/ui-06-automation.js <video-com-som.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');
const [video, outDir] = process.argv.slice(-2);
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', path.join(outDir, 'dados'));
app.setPath('appData', path.join(outDir, 'appdata'));
const errors = [];

/** Cliente MCP por stdio, igual ao Claude Desktop: um JSON por linha. */
function bridgeClient(cfg) {
  const child = spawn(cfg.command, cfg.args, { env: { ...process.env, ...cfg.env }, stdio: ['pipe', 'pipe', 'pipe'] });
  let buf = '';
  const waiting = new Map();
  child.stdout.on('data', (d) => {
    buf += d;
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i); buf = buf.slice(i + 1);
      const msg = JSON.parse(line);
      const w = waiting.get(msg.id);
      if (w) { waiting.delete(msg.id); w(msg); }
    }
  });
  child.stderr.on('data', (d) => process.stdout.write('[ponte] ' + d));
  let n = 0;
  const rpc = (method, params) => new Promise((resolve) => { const id = ++n; waiting.set(id, resolve); child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n'); });
  const call = async (name, args) => {
    const r = await rpc('tools/call', { name, arguments: args || {} });
    if (r.error) throw new Error(name + ': ' + r.error.message);
    const txt = (r.result.content.find((c) => c.type === 'text') || {}).text || '';
    if (r.result.isError) throw new Error(name + ': ' + txt);
    return { raw: r.result, json: (() => { try { return JSON.parse(txt); } catch (_) { return txt; } })() };
  };
  return { rpc, call, close: () => child.stdin.end() };
}

app.on('browser-window-created', (_e, win) => {
  win.webContents.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  win.webContents.on('did-finish-load', async () => {
    const shot = async (name) => fs.writeFileSync(path.join(outDir, name), (await win.webContents.capturePage()).toPNG());
    const js = (code) => win.webContents.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      win.setSize(1600, 950);
      await wait(800);
      // abre o menu, liga e conecta ao "Claude Desktop" (pasta de teste)
      await js(`MC.openAutomation()`);
      await wait(300);
      await js(`document.querySelector('[data-au="desktop"]').click()`);
      await wait(1200);
      await shot('01-menu-automacao.png');
      const cfgFile = path.join(outDir, 'appdata', 'Claude', 'claude_desktop_config.json');
      const cfg = JSON.parse(fs.readFileSync(cfgFile, 'utf8')).mcpServers.maincut;
      console.log('config do Claude Desktop:', JSON.stringify(cfg).slice(0, 220));
      const c = bridgeClient(cfg);
      const init = await c.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } });
      console.log('initialize:', init.result.serverInfo.name, init.result.protocolVersion);
      const list = await c.rpc('tools/list', {});
      console.log('ferramentas:', list.result.tools.length, list.result.tools.map((t) => t.name).join(', '));

      const imp = await c.call('import_media', { paths: [video], add_to_timeline: true, at: 0 });
      console.log('import:', JSON.stringify(imp.json).slice(0, 160));
      const vid = imp.json.clips[0];
      await c.call('set_canvas', { preset: '9:16' });
      await c.call('update_clip', { clip_id: vid, transform: { fit: 'fill' }, effects: { saturation: 30, vignette: 40 }, volume: 0.8, fade_out: 1 });
      const sil = await c.call('find_silences', { threshold_db: -25 });
      console.log('silêncios:', sil.json.silences.length, 'trechos,', sil.json.total_seconds, 's; primeiro', JSON.stringify(sil.json.silences[0]));
      if (!sil.json.silences.length || sil.json.silences[0].start > 0.1) errors.push('find_silences não achou o silêncio do começo');
      const rr = await c.call('remove_range', { from: 0, to: 1.5 });
      console.log('remove_range:', JSON.stringify(rr.json));
      const sp = await c.call('split_clips', { time: 20 });
      console.log('split:', sp.json.new_clips.length, 'novo clipe');
      const tx = await c.call('add_text', { text: 'PREFEITURA ANUNCIA\nREFORMA DA PRAÇA', start: 0.5, length: 5, size: 70, y: 0.2, background: '#004aad' });
      const tpls = await c.call('list_templates');
      const nome = tpls.json.find((t) => t.id === 'mc-nome-cargo');
      console.log('modelo:', nome.name, nome.fields.join('/'));
      const gc = await c.call('insert_template', { template_id: 'mc-nome-cargo', start: 6, fields: { Nome: 'Maria Silva', Cargo: 'Secretária de Obras' } });
      const proj = await c.call('get_project');
      console.log('projeto:', proj.json.canvas.width + 'x' + proj.json.canvas.height, 'duração', proj.json.duration, 'clipes', proj.json.clips.length);
      const gcLayers = await js(`MC.clipById(${JSON.stringify(gc.json.id)}).layers.filter(l => l.type === 'text').map(l => l.text.content)`);
      if (!gcLayers.includes('Maria Silva')) errors.push('campos do GC não preenchidos: ' + gcLayers);
      const fr = await c.call('get_frame', { time: 7.5 });
      const img = fr.raw.content.find((x) => x.type === 'image');
      fs.writeFileSync(path.join(outDir, 'frame.jpg'), Buffer.from(img.data, 'base64'));
      console.log('get_frame:', img.mimeType, Math.round(img.data.length * 0.75 / 1024), 'KB');
      // erro bem explicado
      try { await c.call('update_clip', { clip_id: 'nao-existe' }); errors.push('erro não detectado'); } catch (e) { console.log('erro esperado:', e.message); }
      // desfazer pelo Claude
      const before = (await c.call('get_project')).json.clips.length;
      await c.call('undo');
      const after = (await c.call('get_project')).json.clips.length;
      console.log('undo:', before, '->', after, 'clipes');
      if (after !== before - 1) errors.push('undo não tirou o GC');
      await c.call('redo');
      const out = path.join(outDir, 'auto-export.mp4');
      const ex = await c.call('export_video', { output_path: out, resolution: 720, overwrite: true });
      console.log('export:', JSON.stringify(ex.json));
      if (!fs.existsSync(out)) errors.push('exportação não gerou o arquivo');
      const saved = await c.call('save_project', { path: path.join(outDir, 'auto.maincut') });
      console.log('salvo:', saved.json.saved);
      await wait(300);
      await js(`MC.openAutomation()`);
      await wait(300);
      await shot('02-registro.png');
      // segurança: pedido de página da web (com Origin) e sem chave são recusados
      const info = JSON.parse(fs.readFileSync(path.join(outDir, 'dados', 'automacao.json'), 'utf8'));
      const http = require('http');
      const tryReq = (headers) => new Promise((r) => { const q = http.request({ host: '127.0.0.1', port: info.port, path: '/mcp', method: 'POST', headers: { 'Content-Type': 'application/json', ...headers } }, (res) => r(res.statusCode)); q.end('{"jsonrpc":"2.0","id":1,"method":"ping"}'); });
      const s1 = await tryReq({ Authorization: `Bearer ${info.token}`, Origin: 'https://exemplo.com' });
      const s2 = await tryReq({});
      console.log('segurança: com Origin =', s1, '· sem chave =', s2);
      if (s1 !== 403 || s2 !== 401) errors.push('segurança do servidor falhou');
      c.close();
    } catch (err) {
      errors.push('ERRO DO TESTE: ' + err.stack);
    }
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console.');
    win.__allowClose = true;
    app.exit(errors.length ? 1 : 0);
  });
});
require('../main.js');
