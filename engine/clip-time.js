(function () {
'use strict';
/**
 * maincut — relação entre o tempo da timeline e o tempo do arquivo de um clipe.
 *
 * O clipe usa o trecho [inPoint, inPoint + length * speed] do arquivo. Normal, ele vai do começo ao
 * fim do trecho; no reverso, do fim ao começo. inPoint é sempre o menor tempo do trecho.
 * No vídeo o reverso é `clip.reverse` (o som tem a opção própria, `audio.reverse`); num clipe de
 * áudio é o próprio `audio.reverse`.
 */
const speedOf = (clip) => clip.speed || 1;

function reversed(clip) {
  return clip.type === 'audio' ? !!(clip.audio && clip.audio.reverse) : clip.type === 'video' && !!clip.reverse;
}

/** Fim do trecho usado, em segundos do arquivo. */
function outPoint(clip) {
  return (clip.inPoint || 0) + clip.length * speedOf(clip);
}

/** Tempo do arquivo que aparece `local` segundos depois do começo do clipe. */
function at(clip, local) {
  return reversed(clip) ? outPoint(clip) - local * speedOf(clip) : (clip.inPoint || 0) + local * speedOf(clip);
}

/**
 * Novo inPoint ao tirar `head` segundos do começo e `tail` do fim do clipe (na timeline;
 * negativo = o clipe cresce daquele lado). Chamar antes de mudar o length.
 */
function trimmedIn(clip, head, tail) {
  return Math.max(0, (clip.inPoint || 0) + (reversed(clip) ? tail : head) * speedOf(clip));
}

/** Quanto o clipe ainda pode crescer de cada lado (na timeline), pelo tamanho do arquivo. */
function room(clip, duration) {
  const before = (clip.inPoint || 0) / speedOf(clip);
  const after = Math.max(0, duration - outPoint(clip)) / speedOf(clip);
  return reversed(clip) ? { head: after, tail: before } : { head: before, tail: after };
}

const api = { reversed, outPoint, at, trimmedIn, room };
if (typeof module !== 'undefined' && module.exports) module.exports = api;
else window.MCTime = api;
})();
