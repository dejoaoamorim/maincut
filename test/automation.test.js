'use strict';
/**
 * Teste do servidor de Automação (MCP por HTTP com endereço, porta e token), sem a janela:
 * liga na porta escolhida, recusa token errado e páginas da web, troca a porta, gera token
 * novo (o antigo deixa de valer) e avisa quando a porta já está ocupada.
 * Uso: node test/automation.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');
const net = require('net');
const assert = require('assert');
const { createAutomation } = require('../engine/automation-server');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-auto-'));
const app = { getPath: () => dir };

function freePort() {
  return new Promise((resolve) => { const s = net.createServer(); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
}
function post(port, headers, body) {
  return new Promise((resolve, reject) => {
    const q = http.request({ host: '127.0.0.1', port, path: '/mcp', method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...headers } }, (res) => {
      let d = ''; res.on('data', (c) => { d += c; }); res.on('end', () => resolve({ status: res.statusCode, json: d ? JSON.parse(d) : null }));
    });
    q.on('error', reject);
    q.end(JSON.stringify(body));
  });
}
const init = { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'teste', version: '1' } } };

async function main() {
  const a = createAutomation({ app, getWin: () => null, version: '0.0.0-teste' });
  let st = a.status();
  assert.strictEqual(st.on, false);
  assert.strictEqual(st.host, '127.0.0.1');
  assert.strictEqual(st.port, 47321, 'porta padrão');
  assert.ok(/^[0-9a-f]{32}$/.test(st.token), 'token de 32 caracteres');

  const p1 = await freePort();
  st = await a.setPort(p1);
  assert.strictEqual(st.on, false, 'trocar a porta desligado não liga');
  st = await a.start();
  assert.ok(st.on && st.activePort === p1, 'liga na porta escolhida');
  assert.strictEqual(st.url, `http://127.0.0.1:${p1}/mcp`);
  const info = JSON.parse(fs.readFileSync(path.join(dir, 'automacao.json'), 'utf8'));
  assert.strictEqual(info.port, p1, 'a ponte acha a porta ativa');
  assert.strictEqual(info.token, st.token);

  // MCP direto por HTTP, como o Claude Code faz
  const ok = await post(p1, { Authorization: `Bearer ${st.token}` }, init);
  assert.strictEqual(ok.status, 200);
  assert.strictEqual(ok.json.result.serverInfo.name, 'maincut');
  assert.strictEqual((await post(p1, { Authorization: `Bearer ${st.token}` }, { jsonrpc: '2.0', method: 'notifications/initialized' })).status, 202);
  assert.strictEqual((await post(p1, { Authorization: 'Bearer errado' }, init)).status, 401, 'token errado');
  assert.strictEqual((await post(p1, {}, init)).status, 401, 'sem token');
  assert.strictEqual((await post(p1, { Authorization: `Bearer ${st.token}`, Origin: 'https://exemplo.com' }, init)).status, 403, 'página da web');

  // comando do Claude Code e configuração genérica levam endereço e token
  assert.strictEqual(a.claudeCodeCommand(), `claude mcp add --transport http --scope user maincut http://127.0.0.1:${p1}/mcp --header "Authorization: Bearer ${st.token}"`);
  const cfg = JSON.parse(a.httpConfig()).mcpServers.maincut;
  assert.deepStrictEqual(cfg, { type: 'http', url: `http://127.0.0.1:${p1}/mcp`, headers: { Authorization: `Bearer ${st.token}` } });

  // token novo: o antigo para de valer na hora
  const old = st.token;
  st = a.newToken();
  assert.notStrictEqual(st.token, old);
  assert.strictEqual((await post(p1, { Authorization: `Bearer ${old}` }, init)).status, 401, 'token antigo recusado');
  assert.strictEqual((await post(p1, { Authorization: `Bearer ${st.token}` }, init)).status, 200, 'token novo aceito');

  // porta inválida não muda nada
  st = await a.setPort(80);
  assert.ok(st.portError && st.port === p1 && st.on);

  // trocar a porta ligado religa na nova
  const p2 = await freePort();
  st = await a.setPort(p2);
  assert.ok(st.on && st.activePort === p2, 'religou na porta nova');
  await assert.rejects(post(p1, { Authorization: `Bearer ${st.token}` }, init), 'porta antiga fechada');
  assert.strictEqual((await post(p2, { Authorization: `Bearer ${st.token}` }, init)).status, 200);

  // porta ocupada: fica desligado e explica, sem trocar de porta sozinho
  const busy = net.createServer();
  const p3 = await new Promise((r) => busy.listen(0, '127.0.0.1', () => r(busy.address().port)));
  st = await a.setPort(p3);
  assert.strictEqual(st.on, false);
  assert.ok(/já está em uso/.test(st.error), st.error);
  assert.strictEqual(st.port, p3);
  busy.close();
  a.stop();

  // porta e token escolhidos continuam depois de reabrir o app
  const b = createAutomation({ app, getWin: () => null, version: '0.0.0-teste' });
  assert.strictEqual(b.status().port, p3);
  assert.strictEqual(b.status().token, st.token);
  fs.rmSync(dir, { recursive: true, force: true });
  console.log('automation.test.js: ok');
}
main().catch((e) => { console.error(e); process.exit(1); });
