'use strict';
/**
 * Baixa o modelo de separação de voz (Spleeter 2 stems, fp16, ~38 MB) para models/spleeter.
 * Modelo original: Deezer Spleeter (MIT). Conversão ONNX: projeto sherpa-onnx (Apache-2.0).
 * Uso: npm run models   (precisa de "tar" com suporte a .bz2 — no Windows, rode pelo Git Bash)
 */
const { execSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const URL = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/source-separation-models/sherpa-onnx-spleeter-2stems-fp16.tar.bz2';
const dest = path.join(__dirname, '..', 'models', 'spleeter');
if (fs.existsSync(path.join(dest, 'vocals.fp16.onnx'))) { console.log('Modelo já está em', dest); process.exit(0); }
fs.mkdirSync(dest, { recursive: true });
console.log('Baixando o modelo de separação de voz…');
execSync(`curl -sSL "${URL}" | tar xjf - -C "${dest}" --strip-components=1`, { stdio: 'inherit', shell: process.platform === 'win32' ? 'bash' : '/bin/sh' });
console.log('Pronto:', fs.readdirSync(dest).join(', '));
