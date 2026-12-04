'use strict';
/**
 * Legendas: divisão das palavras em legendas, SRT (ida e volta) e a exportação da trilha
 * de legendas como um único vídeo (lista do concat), conferindo o tempo de cada legenda.
 * Uso: node test/subtitles.test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const { execFileSync } = require('child_process');
const ff = require('../engine/ffmpeg');
const S = require('../engine/subtitles');
const { buildExport } = require('../engine/exportBuilder');
const { tokensToWords } = require('../engine/transcribe-worker');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-subs-'));
const F = (n) => path.join(dir, n);
const sh = (args) => execFileSync(ff.FFMPEG, args, { stdio: 'pipe' });

async function main() {
  // ---------- tokens do modelo -> palavras ----------
  const words0 = tokensToWords({
    tokens: [' Boa', ' tar', 'de', ',', ' é', ' de', ' ', '2', ' milhões', '.'],
    timestamps: [0, 0.3, 0.45, 0.6, 0.8, 1.0, 1.2, 1.25, 1.4, 1.9],
    durations: [0.2, 0.15, 0.1, 0.05, 0.1, 0.1, 0.05, 0.1, 0.4, 0.05],
  }, 10, 12.5);
  assert.deepStrictEqual(words0.map((w) => w.w), ['Boa', 'tarde,', 'é', 'de', '2', 'milhões.']);
  assert.ok(Math.abs(words0[0].s - 10) < 1e-9 && words0[1].s === 10.3);

  // ---------- palavras -> legendas ----------
  const text = 'Boa tarde, você acompanha agora o Jornal Regional. A prefeitura anunciou nesta sexta-feira a reforma da praça central, que começa em janeiro e deve durar seis meses. Obrigado.';
  let t = 1;
  const words = text.split(' ').map((w) => { const s = t; t += 0.32; if (/[.]$/.test(w)) t += 0.7; return { w, s, e: s + 0.28 }; });
  for (const o of [{ maxChars: 38, lines: 2 }, { maxChars: 26, lines: 1 }]) {
    const cues = S.buildCues(words, o);
    assert.ok(cues.length >= 3);
    for (let i = 0; i < cues.length; i++) {
      const c = cues[i];
      const lines = c.text.split('\n');
      assert.ok(lines.length <= o.lines, 'linhas demais: ' + c.text);
      for (const l of lines) assert.ok(l.length <= o.maxChars, `linha longa (${l.length}): ${l}`);
      assert.ok(c.e > c.s);
      if (cues[i + 1]) assert.ok(c.e <= cues[i + 1].s + 1e-9, 'legendas sobrepostas');
      assert.ok(c.text.split(/\s+/).length > 1 || /Obrigado/.test(c.text), 'palavra sozinha: ' + c.text);
    }
    // fim de frase sempre corta
    assert.ok(cues.some((c) => /Regional\.$/.test(c.text)));
    assert.strictEqual(cues.map((c) => c.text.replace(/\n/g, ' ')).join(' '), text);
  }
  // SRT: ida e volta
  const cues = S.buildCues(words, { maxChars: 38, lines: 2 });
  const srt = S.toSRT(cues);
  assert.ok(srt.startsWith('1\n00:00:01,000 --> '));
  const back = S.parseSRT('﻿' + srt.replace(/\n/g, '\r\n'));
  assert.strictEqual(back.length, cues.length);
  back.forEach((c, i) => { assert.strictEqual(c.text, cues[i].text); assert.ok(Math.abs(c.s - cues[i].s) < 0.002 && Math.abs(c.e - cues[i].e) < 0.002); });
  assert.deepStrictEqual(S.parseSRT('WEBVTT\n\n00:01.500 --> 00:03.000\n<b>Olá</b>'), [{ s: 1.5, e: 3, text: 'Olá' }]);

  // ---------- exportação: trilha de legendas como lista do concat ----------
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=0x202020:s=640x360:r=30:d=4', '-f', 'lavfi', '-i', 'sine=d=4', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', F('v.mp4')]);
  // três "legendas" de cores diferentes (quadro inteiro transparente com uma faixa colorida) e o quadro vazio
  const colors = { s1: 'red', s2: 'lime', s3: 'blue' };
  for (const [id, c] of Object.entries(colors)) {
    sh(['-y', '-f', 'lavfi', '-i', `color=c=black@0.0:s=640x360,format=rgba,drawbox=x=100:y=280:w=440:h=50:color=${c}@1:t=fill:replace=1`, '-frames:v', '1', F(id + '.png')]);
  }
  sh(['-y', '-f', 'lavfi', '-i', 'color=c=black@0.0:s=640x360,format=rgba', '-frames:v', '1', F('blank.png')]);
  const media = [{ id: 'm1', path: F('v.mp4'), name: 'v.mp4', ...(await ff.probe(F('v.mp4'))) }];
  const subClips = [
    { id: 's1', start: 0.5, length: 1.0 },
    { id: 's2', start: 1.5, length: 0.8 }, // colada na anterior
    { id: 's3', start: 3.0, length: 0.7 },
  ].map((c) => ({ ...c, trackId: 'sub', type: 'text', subtitle: true, inPoint: 0, text: { content: c.id } }));
  const project = {
    canvas: { w: 640, h: 360, preset: 'original', bg: '#000000' },
    media,
    tracks: [{ id: 'sub', kind: 'text', name: 'Legendas', subtitles: true }, { id: 'v1', kind: 'video', name: 'Vídeo 1' }],
    clips: [{ id: 'c1', trackId: 'v1', mediaId: 'm1', type: 'video', start: 0, length: 4, inPoint: 0, speed: 1, transform: { x: 0.5, y: 0.5, scale: 1, fit: 'fit' } }, ...subClips],
  };
  const list = S.concatList(subClips.map((c) => ({ file: F(c.id + '.png'), start: c.start, length: c.length })), F('blank.png'), 4);
  fs.writeFileSync(F('list.txt'), list);
  assert.ok(list.startsWith('ffconcat version 1.0'));
  const out = F('out.mp4');
  const built = buildExport(project, { W: 640, H: 360, fps: 30, format: 'mp4', encoder: 'libx264', output: out, filterFile: F('filter.txt'), textFiles: {}, subtitleLists: { sub: F('list.txt') } });
  fs.writeFileSync(F('filter.txt'), built.filter);
  assert.strictEqual(built.args.filter((a) => a === '-i').length, 2, 'a trilha de legendas deve ser uma entrada só');
  await ff.runWithProgress(built.args, built.total, () => {}).done;

  // cor no meio da faixa em vários instantes
  const at = (sec) => {
    const raw = execFileSync(ff.FFMPEG, ['-v', 'error', '-ss', String(sec), '-i', out, '-frames:v', '1', '-vf', 'crop=4:4:318:303', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const [r, g, b] = [raw[0], raw[1], raw[2]];
    if (r > 150 && g < 90 && b < 90) return 'red';
    if (g > 150 && r < 90 && b < 90) return 'lime';
    if (b > 150 && r < 90 && g < 90) return 'blue';
    if (r < 60 && g < 60 && b < 60) return 'none';
    return `?${r},${g},${b}`;
  };
  const expect = [[0.2, 'none'], [0.7, 'red'], [1.4, 'red'], [1.6, 'lime'], [2.2, 'lime'], [2.6, 'none'], [3.2, 'blue'], [3.6, 'blue'], [3.85, 'none']];
  for (const [sec, color] of expect) assert.strictEqual(at(sec), color, `em ${sec}s`);
  console.log('Legendas: divisão, SRT e exportação OK');
  fs.rmSync(dir, { recursive: true, force: true });
}

main().catch((e) => { console.error(e); process.exit(1); });
