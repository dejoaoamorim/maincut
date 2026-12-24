'use strict';
/**
 * maincut — onde ficam guardadas as cópias leves (proxies). Escolha feita em Configurações:
 *  - 'default': pasta do maincut no computador;
 *  - 'project': pasta "Proxies - <projeto>" ao lado do arquivo .maincut (projeto ainda não salvo usa a padrão);
 *  - 'custom':  pasta escolhida pela pessoa.
 * Trocar a escolha vale para as cópias novas. As prontas ficam onde estão e continuam sendo achadas.
 */
const path = require('path');
const fs = require('fs');

const SUBFOLDER = 'Proxies maincut'; // dentro da pasta escolhida, para não misturar com os arquivos da pessoa
const MODES = ['default', 'project', 'custom'];

/** opts: { defaultDir, legacyDirs: pastas de versões antigas, configFile } */
function createProxyFolders({ defaultDir, legacyDirs = [], configFile }) {
  let cfg = { mode: 'default', custom: '', used: [] };
  try {
    const c = JSON.parse(fs.readFileSync(configFile, 'utf8'));
    cfg = {
      mode: MODES.includes(c.mode) ? c.mode : 'default',
      custom: typeof c.custom === 'string' ? c.custom : '',
      used: Array.isArray(c.used) ? c.used.filter((d) => typeof d === 'string' && d) : [],
    };
  } catch (_) { /* ainda sem escolha */ }

  function save(next) {
    fs.mkdirSync(path.dirname(configFile), { recursive: true });
    fs.writeFileSync(configFile, JSON.stringify(next));
    cfg = next;
  }

  const projectDir = (project) => (project ? path.join(path.dirname(project), 'Proxies - ' + path.basename(project).replace(/\.maincut$/i, '')) : null);

  /** Pasta das cópias novas, pela escolha atual. */
  function target(project) {
    if (cfg.mode === 'custom' && cfg.custom) return cfg.custom;
    if (cfg.mode === 'project' && project) return projectDir(project);
    return defaultDir;
  }

  /** write: onde gravar, em ordem de preferência (HD externo desligado cai na padrão). read: onde procurar cópias prontas. */
  function dirs(project) {
    const uniq = (list) => [...new Set(list.filter(Boolean))];
    const write = uniq([target(project), defaultDir]);
    return { write, read: uniq([...write, projectDir(project), cfg.custom, ...cfg.used, ...legacyDirs]), legacy: legacyDirs };
  }

  function setMode(mode) {
    if (!MODES.includes(mode) || (mode === 'custom' && !cfg.custom)) return false;
    save({ ...cfg, mode });
    return true;
  }

  /** Usa a pasta escolhida (numa subpasta própria). Lança erro se não der para gravar nela. */
  function setCustom(chosen) {
    const dir = path.basename(chosen) === SUBFOLDER ? chosen : path.join(chosen, SUBFOLDER);
    fs.mkdirSync(dir, { recursive: true });
    const probe = path.join(dir, '.teste-' + process.pid); // no Windows, só gravando para saber se a pasta aceita
    fs.writeFileSync(probe, '');
    fs.rmSync(probe, { force: true });
    save({ mode: 'custom', custom: dir, used: [...new Set([...cfg.used, dir])] });
    return dir;
  }

  const status = (project) => ({ mode: cfg.mode, custom: cfg.custom, defaultDir, projectDir: projectDir(project), current: target(project) });
  return { target, dirs, setMode, setCustom, status };
}

module.exports = { createProxyFolders, SUBFOLDER };
