'use strict';
/** Teste da estimativa de tamanho mostrada na janela Exportar. Uso: node test/size-estimate.test.js */
const assert = require('assert');
const { estimateSize, formatSize } = require('../engine/exportBuilder');

const base = { W: 1080, H: 1920, fps: 30, format: 'mp4', quality: 'alta', encoder: 'libx264', duration: 600 };
const e = (o) => estimateSize({ ...base, ...o });

// 10 min em 1080p alta: algumas centenas de MB
const mb = e() / 1048576;
assert(mb > 150 && mb < 900, 'faixa plausível para 10 min em 1080p: ' + mb);
// cresce com duração, resolução, fps e qualidade
assert(Math.abs(e({ duration: 1200 }) - 2 * e()) < 10, 'dobra com o dobro da duração');
assert(e({ W: 2160, H: 3840 }) > e(), '4K maior que 1080p');
assert(e({ W: 720, H: 1280 }) < e(), '720p menor que 1080p');
assert(e({ fps: 60 }) > e(), '60 fps maior que 30');
assert(e({ quality: 'media' }) < e() && e({ quality: 'leve' }) < e({ quality: 'media' }), 'alta > média > leve');
assert(e({ encoder: 'h264_nvenc' }) > e(), 'placa de vídeo gera arquivo maior');
assert(e({ factor: 0.5 }) < e() && e({ factor: 0 }) === e(), 'fator de correção');
// só áudio ignora resolução
assert(e({ format: 'mp3', W: 3840, H: 2160 }) === e({ format: 'mp3' }), 'mp3 não depende da resolução');
assert(e({ format: 'wav' }) > e({ format: 'mp3' }) * 5, 'wav bem maior que mp3');
assert.strictEqual(e({ duration: 0 }), 0);

// formatação
assert.strictEqual(formatSize(450 * 1048576), '≈ 450 MB');
assert.strictEqual(formatSize(4.5 * 1048576), '≈ 4,5 MB');
assert.strictEqual(formatSize(1.25 * 1073741824), '≈ 1,3 GB');
assert.strictEqual(formatSize(15 * 1073741824), '≈ 15 GB');
assert.strictEqual(formatSize(1000), 'menos de 1 MB');
assert.strictEqual(formatSize(512 * 1048576, false), '512 MB');
assert.strictEqual(formatSize(2048, false), '2 KB');
console.log('estimativa de tamanho: ok');
