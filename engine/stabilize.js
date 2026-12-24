'use strict';
/**
 * maincut — estabilização de vídeo (vid.stab do FFmpeg, em duas passadas): argumentos do FFmpeg.
 */
const { filterPath } = require('./lut');

const LEVELS = {
  leve: { shakiness: 4, smoothing: 10 },
  media: { shakiness: 6, smoothing: 22 },
  forte: { shakiness: 9, smoothing: 40 },
};
const levelOf = (level) => LEVELS[level] || LEVELS.media;
const START = ['-hide_banner', '-y', '-nostdin'];
const PROGRESS = ['-progress', 'pipe:1', '-nostats'];
const range = ({ file, from, dur }) => ['-ss', String(Math.max(0, from || 0)), '-t', String(Math.max(0.1, dur)), '-i', file];

/** 1ª passada: analisa o tremido e grava o movimento em `trf`. */
function detectArgs(o, trf) {
  return [...START, ...range(o), '-vf', `vidstabdetect=shakiness=${levelOf(o.level).shakiness}:accuracy=15:result=${filterPath(trf)}`,
    '-an', '-f', 'null', ...PROGRESS, '-'];
}

/**
 * 2ª passada: corrige, com um zoom mínimo automático para não aparecer borda preta.
 *
 * O `copy` no começo é necessário: o vidstabtransform desenha o quadro corrigido por cima do quadro
 * recebido, que o decodificador ainda usa como referência para montar os seguintes. Sem a cópia,
 * vídeos de celular (HEVC com quadros B) saem com a imagem borrada em blocos.
 */
function transformArgs(o, trf, out) {
  return [...START, ...range(o),
    '-vf', `copy,vidstabtransform=input=${filterPath(trf)}:smoothing=${levelOf(o.level).smoothing}:optzoom=1:zoomspeed=0.2:interpol=bicubic,unsharp=5:5:0.5:3:3:0.3,format=yuv420p`,
    '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '17',
    '-force_key_frames', 'expr:gte(t,n_forced)', // um quadro-chave por segundo, para a prévia pular rápido
    '-c:a', 'aac', '-b:a', '192k', '-movflags', '+faststart', '-f', 'mp4', ...PROGRESS, out];
}

module.exports = { detectArgs, transformArgs };
