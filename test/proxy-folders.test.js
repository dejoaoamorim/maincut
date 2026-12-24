'use strict';
/**
 * Pasta dos proxies: escolha guardada, reserva quando o disco some, cópias antigas achadas e limpeza segura.
 * Uso: node test/proxy-folders.test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const proxy = require('../engine/proxy');
const { createProxyFolders, SUBFOLDER } = require('../engine/proxy-folders');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-pastas-'));
const F = (...n) => path.join(dir, ...n);
const make = () => createProxyFolders({ defaultDir: F('padrao'), legacyDirs: [F('antiga')], configFile: F('cfg', 'pasta.json') });

async function main() {
  const project = F('Área de Trabalho', 'Meu documentário.maincut');
  let f = make();
  assert.strictEqual(f.target(project), F('padrao'));
  assert.strictEqual(f.setMode('custom'), false, 'sem pasta escolhida não liga "outra pasta"');
  f.setMode('project');
  assert.strictEqual(f.target(project), F('Área de Trabalho', 'Proxies - Meu documentário'));
  assert.strictEqual(f.target(null), F('padrao'), 'projeto não salvo usa a padrão');
  f = make();
  assert.strictEqual(f.status(null).mode, 'project', 'a escolha fica guardada');

  const video = F('leve.mp4');
  execFileSync(ff.FFMPEG, ['-v', 'error', '-y', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:r=30:d=1', '-pix_fmt', 'yuv420p', video]);
  const ask = (p) => proxy.request(video, null, { all: true, dirs: f.dirs(p) });

  // ao lado do projeto
  fs.mkdirSync(path.dirname(project));
  const beside = (await ask(project)).path;
  assert.strictEqual(path.dirname(beside), F('Área de Trabalho', 'Proxies - Meu documentário'));

  // outra pasta: subpasta própria; a cópia pronta continua valendo
  fs.mkdirSync(F('HD'));
  assert.strictEqual(f.setCustom(F('HD')), F('HD', SUBFOLDER));
  assert.strictEqual(f.setCustom(F('HD', SUBFOLDER)), F('HD', SUBFOLDER), 'não cria subpasta dentro da subpasta');
  assert.strictEqual((await ask(project)).path, beside);
  const custom = (await ask(null)).path;
  assert.strictEqual(path.dirname(custom), F('HD', SUBFOLDER));
  f.setMode('default');
  assert.strictEqual((await ask(null)).path, custom, 'voltar ao padrão ainda acha a cópia da outra pasta');

  // limpeza: só apaga o que o app criou
  fs.writeFileSync(F('HD', SUBFOLDER, 'meu video.mp4'), 'x');
  assert.strictEqual(proxy.listCache(f.dirs(project).read).length, 2);
  assert.ok(proxy.clearCache(f.dirs(project).read) > 0);
  assert.ok(!fs.existsSync(custom) && !fs.existsSync(beside));
  assert.ok(fs.existsSync(F('HD', SUBFOLDER, 'meu video.mp4')), 'arquivo da pessoa fica');

  // disco escolhido indisponível: grava na padrão
  fs.rmSync(F('HD'), { recursive: true });
  f.setMode('custom');
  fs.writeFileSync(F('HD'), 'não é pasta');
  const back = (await ask(null)).path;
  assert.strictEqual(path.dirname(back), F('padrao'));

  // cópia da pasta temporária antiga vai para a atual
  f.setMode('default');
  fs.mkdirSync(F('antiga'));
  fs.renameSync(back, F('antiga', path.basename(back)));
  assert.strictEqual((await ask(null)).path, back);
  assert.ok(!fs.existsSync(F('antiga', path.basename(back))));

  fs.rmSync(dir, { recursive: true, force: true });
  console.log('OK — pasta dos proxies');
}
main().catch((err) => { console.error(err); process.exit(1); });
