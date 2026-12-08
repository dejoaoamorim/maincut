'use strict';
/*
 * maincut — salvamento automático e recuperação.
 *
 * Enquanto há alterações não salvas, o app grava de tempos em tempos uma cópia
 * do projeto numa pasta própria (nunca por cima do .maincut do usuário).
 * Quando o projeto é salvo, descartado ou o app fecha normalmente, a cópia é
 * apagada. Se ela ainda existir ao abrir o app, o maincut foi fechado sem
 * querer (travou, faltou luz...) e o usuário pode recuperar o trabalho.
 */
const fs = require('fs');
const path = require('path');

const FILE = 'recuperacao.json';
const MAX_DISCARDED = 5;

function createAutosave(dir) {
  const file = path.join(dir, FILE);

  /** Grava a cópia de segurança de forma atômica (arquivo temporário + renomear). */
  function write({ data, path: projectPath, name }) {
    if (typeof data !== 'string' || !data) return false;
    fs.mkdirSync(dir, { recursive: true });
    const payload = JSON.stringify({ version: 1, savedAt: Date.now(), path: projectPath || null, name: name || null, data });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, payload, 'utf8');
    fs.renameSync(tmp, file);
    return true;
  }

  /** Cópia deixada por uma sessão que não terminou bem, ou null. */
  function read() {
    try {
      const r = JSON.parse(fs.readFileSync(file, 'utf8'));
      if (!r || typeof r.data !== 'string') return null;
      const project = JSON.parse(r.data);
      if (!project || !Array.isArray(project.clips) || !Array.isArray(project.tracks)) return null;
      return { savedAt: r.savedAt || 0, path: r.path || null, name: r.name || project.name || null, data: r.data };
    } catch (_) {
      return null;
    }
  }

  /** Apaga a cópia (projeto salvo, descartado ou app fechado normalmente). */
  function clear() {
    fs.rmSync(file, { force: true });
    fs.rmSync(file + '.tmp', { force: true });
  }

  /**
   * O usuário recusou a recuperação: em vez de apagar, guarda a cópia como
   * "descartado-<data>.maincut" (só as últimas), caso mude de ideia depois.
   */
  function discard() {
    if (!fs.existsSync(file)) return null;
    const rec = read();
    let kept = null;
    if (rec) {
      const stamp = new Date(rec.savedAt || Date.now()).toISOString().replace(/[:.]/g, '-').slice(0, 19);
      kept = path.join(dir, `descartado-${stamp}.maincut`);
      fs.writeFileSync(kept, rec.data, 'utf8');
      const old = fs.readdirSync(dir).filter((f) => /^descartado-.*\.maincut$/.test(f)).sort();
      for (const f of old.slice(0, Math.max(0, old.length - MAX_DISCARDED))) fs.rmSync(path.join(dir, f), { force: true });
    }
    clear();
    return kept;
  }

  return { dir, file, write, read, clear, discard };
}

module.exports = { createAutosave };
