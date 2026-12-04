'use strict';
/**
 * maincut — ponte MCP (stdio) para o Claude Desktop e o Claude Code.
 * Roda pelo próprio maincut.exe em modo Node (ELECTRON_RUN_AS_NODE=1) e repassa cada
 * mensagem para o servidor de Automação que fica dentro do app aberto.
 * Se o maincut estiver fechado, a ponte abre o app e espera a Automação ligar.
 *
 * uso: maincut.exe mcp-bridge.js <pasta-de-dados-do-maincut>
 */
const fs = require('fs');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');

const dataDir = process.argv[2];
const infoFile = path.join(dataDir || '.', 'automacao.json');
const toolsFile = path.join(dataDir || '.', 'automacao-ferramentas.json');
const out = (m) => process.stdout.write(JSON.stringify(m) + '\n');
const log = (...a) => process.stderr.write('[maincut] ' + a.join(' ') + '\n');

function info() { try { return JSON.parse(fs.readFileSync(infoFile, 'utf8')); } catch (_) { return null; } }

function post(msg, inf) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify(msg);
    const req = http.request({ host: '127.0.0.1', port: inf.port, path: '/mcp', method: 'POST', timeout: 30 * 60 * 1000,
      headers: { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), Authorization: `Bearer ${inf.token}` } }, (res) => {
      let data = '';
      res.on('data', (d) => { data += d; });
      res.on('end', () => {
        if (res.statusCode === 202 || !data) return resolve(null);
        try { resolve(JSON.parse(data)); } catch (e) { reject(e); }
      });
    });
    req.on('error', reject);
    req.on('timeout', () => req.destroy(new Error('tempo esgotado')));
    req.end(body);
  });
}

let launching = null;
/** Abre o maincut (sem o modo Node) e espera a Automação responder. */
function launchAndWait() {
  if (launching) return launching;
  launching = (async () => {
    const env = { ...process.env };
    delete env.ELECTRON_RUN_AS_NODE;
    const appDir = path.resolve(__dirname, '..').replace(/app\.asar\.unpacked$/, 'app.asar');
    const isPackaged = /app\.asar/.test(appDir);
    spawn(process.execPath, isPackaged ? [] : [appDir], { detached: true, stdio: 'ignore', env }).unref();
    for (let i = 0; i < 60; i++) {
      await new Promise((r) => setTimeout(r, 1000));
      const inf = info();
      if (inf && inf.port) {
        try { await post({ jsonrpc: '2.0', id: 'ping', method: 'ping' }, inf); return inf; } catch (_) { /* ainda abrindo */ }
      }
    }
    throw new Error('O maincut não abriu ou a Automação está desligada (menu Automação).');
  })().finally(() => { launching = null; });
  return launching;
}

async function forward(msg) {
  let inf = info();
  try {
    if (!inf || !inf.port) throw new Error('fechado');
    return await post(msg, inf);
  } catch (err) {
    // maincut fechado: respostas básicas aqui mesmo; ações abrem o app
    if (msg.method === 'initialize') {
      return { jsonrpc: '2.0', id: msg.id, result: { protocolVersion: (msg.params && msg.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'maincut', version: (inf && inf.version) || '' } } };
    }
    if (msg.method === 'tools/list') {
      let tools = [];
      try { tools = JSON.parse(fs.readFileSync(toolsFile, 'utf8')); } catch (_) {}
      return { jsonrpc: '2.0', id: msg.id, result: { tools } };
    }
    if (msg.method === 'ping') return { jsonrpc: '2.0', id: msg.id, result: {} };
    if (msg.id === undefined || msg.id === null) return null;
    try {
      log('abrindo o maincut…');
      inf = await launchAndWait();
      return await post(msg, inf);
    } catch (e2) {
      return { jsonrpc: '2.0', id: msg.id, result: { content: [{ type: 'text', text: 'Não foi possível falar com o maincut: ' + e2.message }], isError: true } };
    }
  }
}

let buf = '';
let queue = Promise.resolve();
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => {
  buf += chunk;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) {
    const line = buf.slice(0, i).trim();
    buf = buf.slice(i + 1);
    if (!line) continue;
    let msg;
    try { msg = JSON.parse(line); } catch (_) { out({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); continue; }
    // uma mensagem por vez, na ordem em que chegaram
    queue = queue.then(() => forward(msg)).then((r) => { if (r) out(r); }, (e) => log(e.message));
  }
});
process.stdin.on('end', () => queue.then(() => process.exit(0)));
