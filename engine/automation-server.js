'use strict';
/**
 * maincut — Automação: servidor MCP local (Streamable HTTP, JSON-RPC em http://127.0.0.1:<porta>/mcp).
 * As ferramentas moram na interface (src/js/automation.js), então o agente mexe no projeto
 * que está aberto na tela, e cada ação pode ser desfeita com Ctrl+Z.
 *
 * Como conectar: qualquer agente com MCP por HTTP aponta para o Endereço:Porta e manda o
 * Token no cabeçalho "Authorization: Bearer <token>". Porta e token ficam em automacao.json
 * (a porta pode ser trocada e o token renovado pela tela de Automação). O Claude Desktop, que
 * só aceita MCP local por stdio, usa a ponte mcp-bridge.js, que lê esse mesmo arquivo.
 *
 * Segurança: só escuta no próprio computador, exige o token e recusa pedidos que venham de
 * páginas da web (cabeçalho Origin).
 */
const http = require('http');
const path = require('path');
const fs = require('fs');
const crypto = require('crypto');

const DEFAULT_PORT = 47321;
const HOST = '127.0.0.1';
const newTokenValue = () => crypto.randomBytes(16).toString('hex');
const validPort = (p) => Number.isInteger(p) && p >= 1024 && p <= 65535;
const PROTOCOLS = ['2025-06-18', '2025-03-26', '2024-11-05'];

function createAutomation({ app, getWin, version }) {
  const dir = app.getPath('userData');
  const infoFile = path.join(dir, 'automacao.json');
  const toolsFile = path.join(dir, 'automacao-ferramentas.json');
  let server = null;
  let port = 0;
  let token = null;
  let prefPort = DEFAULT_PORT;
  let lastError = null;
  try {
    const saved = JSON.parse(fs.readFileSync(infoFile, 'utf8'));
    token = saved.token;
    if (validPort(saved.prefPort)) prefPort = saved.prefPort;
  } catch (_) { /* primeira vez */ }
  if (!token || String(token).length < 32) token = newTokenValue();

  // port = porta ativa (0 = desligada; a ponte usa esta), prefPort = porta escolhida na tela
  const writeInfo = () => fs.writeFileSync(infoFile, JSON.stringify({ host: HOST, port: server ? port : 0, prefPort, token, pid: process.pid, version }, null, 1));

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

  function sameToken(header) {
    const want = Buffer.from(`Bearer ${token}`);
    const got = Buffer.from(String(header || ''));
    return got.length === want.length && crypto.timingSafeEqual(got, want);
  }

  function onRequest(req, res) {
    const send = (code, body) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(body == null ? '' : JSON.stringify(body));
    };
    // páginas da web mandam Origin: ninguém de fora do computador conversa com o maincut
    if (req.headers.origin) return send(403, { error: 'origem não permitida' });
    if (!sameToken(req.headers.authorization)) return send(401, { error: 'token inválido' });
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

  /** Liga na porta escolhida. Se ela estiver ocupada, fica desligada e explica (não troca de porta
   *  sozinha, senão os agentes configurados com o endereço antigo perdem a conexão). */
  async function start() {
    if (server) return status();
    lastError = null;
    try {
      server = await new Promise((resolve, reject) => {
        const s = http.createServer(onRequest);
        s.once('error', reject);
        s.listen(prefPort, HOST, () => resolve(s));
      });
    } catch (err) {
      server = null;
      lastError = err.code === 'EADDRINUSE'
        ? `A porta ${prefPort} já está em uso por outro programa. Escolha outra porta.`
        : `Não foi possível ligar na porta ${prefPort}: ${err.message}`;
      try { writeInfo(); } catch (_) {}
      return status();
    }
    port = server.address().port;
    writeInfo();
    // lista de ferramentas guardada: a ponte responde mesmo com o maincut fechado
    try { fs.writeFileSync(toolsFile, JSON.stringify(await toolList())); } catch (_) {}
    return status();
  }
  function stop() {
    if (server) { server.close(); if (server.closeAllConnections) server.closeAllConnections(); server = null; }
    port = 0;
    lastError = null;
    try { writeInfo(); } catch (_) {}
    return status();
  }
  /** Troca a porta (e religa nela, se estava ligada). */
  async function setPort(p) {
    const n = Number(p);
    if (!validPort(n)) return { ...status(), portError: 'A porta precisa ser um número entre 1024 e 65535.' };
    if (n === prefPort && (server || !lastError)) return status();
    const wasOn = !!server;
    prefPort = n;
    if (wasOn) { stop(); return start(); }
    lastError = null;
    writeInfo();
    return status();
  }
  /** Gera um token novo: quem usava o antigo perde o acesso. */
  function newToken() {
    token = newTokenValue();
    writeInfo();
    return status();
  }
  const url = () => `http://${HOST}:${prefPort}/mcp`;
  function status() {
    return { on: !!server, host: HOST, port: prefPort, activePort: server ? port : 0, token, url: url(), error: lastError, infoFile };
  }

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
  /** Claude Code fala MCP por HTTP direto: endereço, porta e token. */
  function claudeCodeCommand() {
    return `claude mcp add --transport http --scope user maincut ${url()} --header "Authorization: Bearer ${token}"`;
  }
  /** Configuração genérica para outros agentes com MCP por HTTP (Cursor, VS Code, etc.). */
  function httpConfig() {
    return JSON.stringify({ mcpServers: { maincut: { type: 'http', url: url(), headers: { Authorization: `Bearer ${token}` } } } }, null, 2);
  }

  return { start, stop, status, setPort, newToken, connectClaudeDesktop, claudeCodeCommand, httpConfig, bridgeCommand, claudeDesktopConfigPath, handle };
}

module.exports = { createAutomation };
