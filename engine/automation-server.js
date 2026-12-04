'use strict';
/**
 * maincut — Automação: servidor MCP local (JSON-RPC por HTTP em 127.0.0.1).
 * As ferramentas moram na interface (src/js/automation.js), então o Claude mexe no projeto
 * que está aberto na tela, e cada ação pode ser desfeita com Ctrl+Z.
 *
 * Segurança: só escuta no próprio computador, exige a chave guardada em automacao.json e
 * recusa pedidos que venham de páginas da web (cabeçalho Origin).
 */
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const PREFERRED_PORT = 47321;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function createAutomation({ app, getWin, version }) {
  const dir = app.getPath('userData');
  const infoFile = path.join(dir, 'automacao.json');
  const toolsFile = path.join(dir, 'automacao-ferramentas.json');
  let server = null;
  let port = 0;
  let token = null;
  try { token = JSON.parse(fs.readFileSync(infoFile, 'utf8')).token; } catch (_) { /* primeira vez */ }
  if (!token || String(token).length < 32) token = crypto.randomBytes(24).toString('hex');

  const writeInfo = () => fs.writeFileSync(infoFile, JSON.stringify({ port: server ? port : 0, token, pid: process.pid, version }, null, 1));

  const exec = async (code) => {
    const win = getWin();
    if (!win || win.isDestroyed()) throw new Error('A janela do maincut não está aberta.');
    return win.webContents.executeJavaScript(code, true);
  };
  const toolList = () => exec('MC.automation.tools()');

  async function handle(msg) {
    const { id, method, params } = msg || {};
    const isRequest = id !== undefined && id !== null;
    const reply = (result) => (isRequest ? { jsonrpc: '2.0', id, result } : null);
    const fail = (code, message) => (isRequest ? { jsonrpc: '2.0', id, error: { code, message } } : null);
    try {
      switch (method) {
        case 'initialize': {
          const asked = params && params.protocolVersion;
          return reply({
            protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
            capabilities: { tools: { listChanged: false } },
            serverInfo: { name: 'maincut', version },
            instructions: 'Você controla o editor de vídeo maincut aberto no computador do usuário. Comece com get_project para ver timelines, trilhas, clipes e mídias. Tempos em segundos. Toda alteração aparece na tela e pode ser desfeita com undo. Use get_frame para ver a prévia de um instante.',
          });
        }
        case 'ping': return reply({});
        case 'tools/list': return reply({ tools: await toolList() });
        case 'tools/call': {
          const name = params && params.name;
          const args = (params && params.arguments) || {};
          const r = await exec(`MC.automation.call(${JSON.stringify(String(name))}, ${JSON.stringify(args)})`);
          return reply(r);
        }
        case 'resources/list': return reply({ resources: [] });
        case 'prompts/list': return reply({ prompts: [] });
        default:
          if (method && method.startsWith('notifications/')) return null;
          return fail(-32601, `Método desconhecido: ${method}`);
      }
    } catch (err) {
      return fail(-32603, err.message || String(err));
    }
  }

  function onRequest(req, res) {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(body == null ? '' : JSON.stringify(body));
    };
    // páginas da web mandam Origin: ninguém de fora do computador conversa com o maincut
    if (req.headers.origin) return send(403, { error: 'origem não permitida' });
    if (req.headers.authorization !== `Bearer ${token}`) return send(401, { error: 'chave inválida' });
    if (req.url.split('?')[0] !== '/mcp') return send(404, { error: 'não encontrado' });
    if (req.method !== 'POST') return send(405, { error: 'use POST' });
    let body = '';
    req.on('data', (d) => { body += d; if (body.length > 5e6) req.destroy(); });
    req.on('end', async () => {
      let msg;
      try { msg = JSON.parse(body); } catch (_) { return send(400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON inválido' } }); }
      if (Array.isArray(msg)) {
        const out = (await Promise.all(msg.map(handle))).filter(Boolean);
        return out.length ? send(200, out) : send(202);
      }
      const out = await handle(msg);
      return out ? send(200, out) : send(202);
    });
  }

  async function start() {
    if (server) return status();
    const tryListen = (p) => new Promise((resolve, reject) => {
      const s = http.createServer(onRequest);
      s.once('error', reject);
      s.listen(p, '127.0.0.1', () => resolve(s));
    });
    try { server = await tryListen(PREFERRED_PORT); } catch (_) { server = await tryListen(0); }
    port = server.address().port;
    writeInfo();
    // lista de ferramentas guardada: a ponte responde mesmo com o maincut fechado
    try { fs.writeFileSync(toolsFile, JSON.stringify(await toolList())); } catch (_) {}
    return status();
  }
  function stop() {
    if (server) { server.close(); server = null; }
    port = 0;
    try { writeInfo(); } catch (_) {}
    return status();
  }
  function status() { return { on: !!server, port, infoFile }; }

  /** Comando que o Claude Desktop/Code usa para chamar a ponte (o próprio maincut.exe em modo Node). */
  function bridgeCommand() {
    let bridge = path.join(__dirname, 'mcp-bridge.js');
    if (bridge.includes('app.asar' + path.sep)) bridge = bridge.replace('app.asar' + path.sep, 'app.asar.unpacked' + path.sep);
    return { command: process.execPath, args: [bridge, dir], env: { ELECTRON_RUN_AS_NODE: '1' } };
  }
  function claudeDesktopConfigPath() { return path.join(app.getPath('appData'), 'Claude', 'claude_desktop_config.json'); }
  /** Coloca o maincut na configuração do Claude Desktop (com cópia de segurança do arquivo antigo). */
  function connectClaudeDesktop() {
    const file = claudeDesktopConfigPath();
    const installed = fs.existsSync(path.dirname(file));
    let cfg = {};
    if (fs.existsSync(file)) {
      const raw = fs.readFileSync(file, 'utf8');
      try { cfg = raw.trim() ? JSON.parse(raw) : {}; } catch (_) { return { error: 'O arquivo de configuração do Claude Desktop está com um erro de formato. Corrija ou apague o arquivo e tente de novo.', file }; }
      fs.writeFileSync(file + '.antes-do-maincut.bak', raw);
    } else fs.mkdirSync(path.dirname(file), { recursive: true });
    cfg.mcpServers = cfg.mcpServers || {};
    cfg.mcpServers.maincut = bridgeCommand();
    fs.writeFileSync(file, JSON.stringify(cfg, null, 2));
    return { ok: true, file, installed };
  }
  function claudeCodeCommand() {
    const b = bridgeCommand();
    const q = (s) => `"${s}"`;
    return `claude mcp add maincut --scope user -e ELECTRON_RUN_AS_NODE=1 -- ${q(b.command)} ${b.args.map(q).join(' ')}`;
  }

  return { start, stop, status, connectClaudeDesktop, claudeCodeCommand, bridgeCommand, claudeDesktopConfigPath, handle };
}

module.exports = { createAutomation };
