'use strict';
/* Teste do salvamento automático e da recuperação (engine/autosave.js). */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createAutosave } = require('../engine/autosave');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-autosave-'));
const a = createAutosave(path.join(dir, 'autosave'));
const project = { name: 'Jornal', tracks: [{ id: 't' }], clips: [{ id: 'c' }], media: [] };

// sem cópia: nada a recuperar
assert.strictEqual(a.read(), null);
a.clear(); // apagar sem existir não dá erro

// grava e lê de volta
assert.strictEqual(a.write({ data: JSON.stringify(project), path: 'C:\\x\\jornal.maincut', name: 'Jornal' }), true);
let r = a.read();
assert.ok(r, 'deveria haver cópia');
assert.strictEqual(r.path, 'C:\\x\\jornal.maincut');
assert.strictEqual(r.name, 'Jornal');
assert.deepStrictEqual(JSON.parse(r.data), project);
assert.ok(r.savedAt > 0);
assert.ok(!fs.existsSync(a.file + '.tmp'), 'sem arquivo temporário sobrando');

// gravar de novo substitui
a.write({ data: JSON.stringify({ ...project, name: 'Jornal 2' }) });
r = a.read();
assert.strictEqual(r.path, null);
assert.strictEqual(r.name, 'Jornal 2', 'usa o nome de dentro do projeto');

// dados vazios não gravam
assert.strictEqual(a.write({ data: '' }), false);

// cópia corrompida ou que não é projeto: ignorada
fs.writeFileSync(a.file, '{ quebrado');
assert.strictEqual(a.read(), null);
fs.writeFileSync(a.file, JSON.stringify({ data: '{"foo":1}' }));
assert.strictEqual(a.read(), null);

// salvou/fechou: some
a.write({ data: JSON.stringify(project) });
a.clear();
assert.strictEqual(a.read(), null);
assert.ok(!fs.existsSync(a.file));

// descartar guarda uma cópia .maincut e mantém só as 5 últimas
for (let i = 0; i < 7; i++) {
  fs.writeFileSync(a.file, JSON.stringify({ savedAt: Date.UTC(2026, 0, 1, 10, i), data: JSON.stringify({ ...project, name: 'v' + i }) }));
  const kept = a.discard();
  assert.ok(kept && fs.existsSync(kept));
  assert.strictEqual(JSON.parse(fs.readFileSync(kept, 'utf8')).name, 'v' + i);
}
const left = fs.readdirSync(a.dir).filter((f) => f.startsWith('descartado-')).sort();
assert.strictEqual(left.length, 5);
assert.ok(left[4].includes('10-06'), 'a mais recente fica');
assert.strictEqual(a.read(), null);
assert.strictEqual(a.discard(), null, 'nada para descartar');

fs.rmSync(dir, { recursive: true, force: true });
console.log('autosave: ok');
