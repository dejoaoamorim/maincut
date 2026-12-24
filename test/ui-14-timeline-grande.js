'use strict';
/**
 * Teste de timeline grande (30 min, centenas de clipes): arrastar vários clipes não refaz os outros,
 * a prévia não acumula vídeos abertos,
 * e a timeline atualizada aos poucos fica igual a uma desenhada do zero depois de cada tipo de edição.
 * Uso: npx electron test/ui-14-timeline-grande.js <video.mp4> <pasta-de-saida>
 */
const { app } = require('electron');
const path = require('path');
const fs = require('fs');
const [video, outDir] = process.argv.slice(-2).map((f) => path.resolve(f));
fs.mkdirSync(outDir, { recursive: true });
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'maincut-teste-')));

const errors = [];
const checks = [];
const ok = (name, cond, info) => checks.push(`${cond ? 'OK ' : 'FALHOU'} ${name}${info ? ' — ' + info : ''}`);

// roda na página: monta o projeto e as funções de conferência
const setup = () => {
  const S = MC.state;
  const lanes = document.getElementById('lanes');
  const scroll = document.getElementById('tlScroll');
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  MC.edit((p) => {
    // mídia sem arquivo: a prévia ignora (missing), a timeline desenha miniaturas e barras
    p.media = [{ id: 'mv', type: 'video', name: 'v.mp4', path: '/v.mp4', duration: 1800, hasAudio: true, width: 1280, height: 720 },
      { id: 'ma', type: 'audio', name: 'a.mp3', path: '/a.mp3', duration: 1800, hasAudio: true }];
    const peaks = () => ({ rate: 50, data: Float32Array.from({ length: 90000 }, () => rnd()) });
    for (const m of p.media) { S.missing.add(m.id); S.visuals[m.id] = { peaks: peaks() }; }
    Object.assign(S.visuals.mv, { strip: '/nao-existe.png', grid: { count: 240, cols: 12, rows: 20, fw: 160, fh: 90 } });
    while (p.tracks.filter((t) => t.kind === 'video').length < 3) MC.addTrack(p, 'video');
    while (p.tracks.filter((t) => t.kind === 'audio').length < 6) MC.addTrack(p, 'audio');
    for (const t of p.tracks) {
      const m = p.media.find((x) => x.type === t.kind) || null;
      for (let s = rnd() * 5; s < 1790;) {
        const length = 3 + rnd() * 15;
        const c = MC.makeClip(t.kind, m, t.id, s, { length, inPoint: m ? rnd() * 1700 : 0 });
        if (rnd() < 0.5) c.audio.fadeIn = c.audio.fadeOut = 0.5;
        p.clips.push(c);
        s += length + 3 + rnd() * 20;
      }
    }
  });
  S.snap = false;
  S.zoom = 30;
  MC.emit('change');
  scroll.scrollLeft = 600 * 30;

  /** Retrato da timeline: posição, seleção, conteúdo e pixels das barras de cada clipe, trilha a trilha. */
  window.photo = () => JSON.stringify([...lanes.children].map((l) => [l.className, l.dataset.track, l.style.height, [...l.children].map((el) => {
    const bars = el.querySelector('canvas.bars');
    const pix = bars && bars.width ? [bars.style.left, bars.style.width, bars.toDataURL()] : null;
    const copy = el.cloneNode(true);
    copy.querySelectorAll('canvas').forEach((c) => c.remove());
    return [el.dataset.id, el.className, el.style.left, el.style.width, copy.innerHTML, pix];
  })]));
  /** A tela agora é igual à desenhada do zero? Devolve '' ou onde está a diferença. */
  window.sameAsFresh = () => {
    const now = photo();
    const { clips, tracks } = S.project;
    const sel = scroll.scrollLeft;
    S.project.clips = []; S.project.tracks = [];
    MC.emit('change', { live: true });
    S.project.clips = clips; S.project.tracks = tracks;
    MC.emit('change', { live: true });
    scroll.scrollLeft = sel;
    MC.emit('change', { live: true });
    const fresh = photo();
    if (now === fresh) return '';
    let i = 0; while (now[i] === fresh[i]) i++;
    return `tela: ${now.slice(i - 60, i + 60)} | do zero: ${fresh.slice(i - 60, i + 60)}`;
  };
  window.near = (kind) => S.project.clips.filter((c) => MC.trackById(c.trackId).kind === kind && c.start > 602 && c.start < 625);
  return S.project.clips.length;
};

app.on('browser-window-created', (_e, win) => {
  const wc = win.webContents;
  wc.on('console-message', (_ev, level, msg, line, src) => {
    if (level >= 2 && !/GL Driver Message|swiftshader|GroupMarkerNotSet|Autofill|willReadFrequently|ERR_FILE_NOT_FOUND/i.test(msg)) errors.push(`${msg} (${path.basename(src || '')}:${line})`);
  });
  wc.once('did-finish-load', async () => {
    const js = (code) => wc.executeJavaScript(code);
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    const mouse = async (type, x, y) => { wc.sendInputEvent({ type, x, y, button: 'left', clickCount: type === 'mouseMove' ? 0 : 1, modifiers: type === 'mouseMove' ? ['leftButtonDown'] : [] }); await wait(40); };
    const fresh = async (name) => { const d = await js(`sameAsFresh()`); ok(`igual à desenhada do zero: ${name}`, !d, d); };
    try {
      win.setSize(1600, 950);
      win.focus();
      await wait(800);
      const n = await js(`(${setup})()`);
      await wait(400);
      ok('projeto grande', n > 400, n + ' clipes');
      fs.writeFileSync(path.join(outDir, '01-timeline-grande.png'), (await wc.capturePage()).toPNG());
      await fresh('ao abrir');

      // 1) arrastar 4 clipes: nenhum elemento de clipe é criado nem removido
      const p = await js(`(() => {
        const pick = [near('video')[0], near('audio')[0], near('audio')[1], near('text')[0]].filter(Boolean);
        MC.state.selection = new Set(pick.map((c) => c.id)); MC.emit('selection');
        window.before = pick.map((c) => c.start);
        window.kids = 0;
        window.obs = new MutationObserver((l) => { for (const m of l) if (m.target.classList.contains('lane')) kids += m.addedNodes.length + m.removedNodes.length; });
        obs.observe(document.getElementById('lanes'), { childList: true, subtree: true });
        const r = document.querySelector('.clip[data-id="' + pick[0].id + '"]').getBoundingClientRect();
        return { x: Math.round(r.left + r.width / 2), y: Math.round(r.top + 30), n: pick.length };
      })()`);
      await mouse('mouseDown', p.x, p.y);
      for (const d of [6, 15, 30, 45]) await mouse('mouseMove', p.x + d, p.y);
      const moved = await js(`MC.selectedClips().every((c) => Math.abs(parseFloat(document.querySelector('.clip[data-id="' + c.id + '"]').style.left) - c.start * MC.state.zoom) < 0.1)
        && MC.selectedClips().some((c) => !before.includes(c.start))`);
      ok(`arrastar ${p.n} clipes move na tela`, moved);
      ok('o arraste não refaz os clipes', (await js(`kids`)) === 0, (await js(`kids`)) + ' elementos trocados');
      await fresh('no meio do arraste');
      await mouse('mouseUp', p.x + 45, p.y);
      await js(`obs.disconnect()`);
      await fresh('depois de soltar');

      // 2) cada tipo de edição
      const steps = {
        desfazer: `MC.undo()`,
        refazer: `MC.redo()`,
        'aparar o começo': `MC.edit(() => { const c = near('video')[0]; c.start += 1; c.inPoint += 1; c.length -= 1; })`,
        'trocar só o trecho da mídia': `MC.edit(() => { near('video')[0].inPoint += 40; near('audio')[0].inPoint += 40; })`,
        velocidade: `MC.edit(() => { near('video')[0].speed = 2; near('audio')[0].speed = 2; })`,
        'volume e fades': `MC.edit(() => { const a = near('audio')[0].audio; a.volume = 0.3; a.fadeOut = 1.5; })`,
        'onda trocada': `MC.state.visuals.ma.peaks = { rate: 50, data: new Float32Array(90000).fill(0.2) }; MC.emit('visuals')`,
        dividir: `MC.seek(near('video')[0].start + 1); MC.state.selection = new Set([near('video')[0].id]); MC.split(); MC.emit('selection')`,
        duplicar: `MC.duplicateSelected()`,
        'mudar de trilha': `MC.edit((p) => { near('audio')[0].trackId = p.tracks.filter((t) => t.kind === 'audio').pop().id; })`,
        'trilha nova': `MC.addTrackOfKind('video')`,
        'trilha oculta e bloqueada': `MC.edit((p) => { p.tracks[1].hidden = true; p.tracks[2].locked = true; })`,
        'encolher trilhas': `MC.edit((p) => { for (const t of p.tracks) if (near(t.kind)[0]?.trackId === t.id) t.compact = true; })`,
        'mudar para uma trilha encolhida': `MC.edit((p) => { const to = p.tracks.find((t) => t.kind === 'audio' && t.compact); const c = p.clips.find((c) => { const t = MC.trackById(c.trackId); return t.kind === 'audio' && !t.compact; }); c.trackId = to.id; c.start = 1900; })`,
        'voltar à altura normal': `MC.edit((p) => { for (const t of p.tracks) delete t.compact; })`,
        'remover trilha': `MC.edit((p) => { const id = p.tracks[3].id; p.tracks.splice(3, 1); p.clips = p.clips.filter((c) => c.trackId !== id); })`,
        excluir: `MC.state.selection = new Set([near('audio')[0].id]); MC.deleteSelected()`,
        aproximar: `MC.zoomIn(); MC.zoomIn()`,
        rolar: `document.getElementById('tlScroll').scrollLeft += 900`,
        'tudo na tela': `MC.zoomFit()`,
      };
      for (const [name, code] of Object.entries(steps)) {
        await js(`(() => { ${code}; })()`);
        await wait(60);
        await fresh(name);
      }

      // 3) régua: só os riscos perto da tela, e sempre cobrindo a parte visível
      await js(`(() => { MC.state.zoom = 400; MC.emit('change'); document.getElementById('tlScroll').scrollLeft = 900 * 400; })()`);
      await wait(150);
      const r = await js(`(() => {
        const b = document.getElementById('tlScroll').getBoundingClientRect();
        const xs = [...document.querySelectorAll('#ruler .tick')].map((t) => t.getBoundingClientRect().left);
        return { n: xs.length, first: Math.min(...xs) - b.left, last: b.right - Math.max(...xs), label: [...document.querySelectorAll('#ruler .label')].map((l) => l.textContent).some((t) => t.startsWith('15:00')) };
      })()`);
      ok('régua cobre a tela depois de rolar', r.first <= 0 && r.last <= 0 && r.label, JSON.stringify(r));
      ok('régua desenha só o que está perto', r.n < 500, r.n + ' riscos');

      // 4) passar por muitos clipes não deixa todos os vídeos abertos, e voltar ao primeiro funciona
      await js(`(async () => {
        MC.edit((p) => { p.clips = []; });
        const [m] = await MC.importFiles([${JSON.stringify(video)}], false);
        MC.edit((p) => {
          p.media = [m];
          const t = p.tracks.find((x) => x.kind === 'video');
          t.hidden = t.locked = false;
          for (let i = 0; i < 80; i++) p.clips.push(MC.makeClip('video', m, t.id, i * 9, { length: 9, inPoint: i % 20 }));
        });
        MC.seek(0);
      })()`);
      await js(`MC.play()`); // liga o áudio: os elementos passam a ter ganho próprio
      await wait(500);
      await js(`MC.pause()`);
      for (let i = 0; i < 80; i++) { await js(`MC.seek(${i * 9 + 2})`); await wait(40); }
      const open = await js(`MC.openMedia()`);
      ok('vídeos abertos têm limite', open > 0 && open <= 30, `${open} de 80`);
      await js(`MC.seek(2)`);
      await wait(1200);
      const lit = await js(`(() => { const cv = document.querySelector('#preview'); const d = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let n = 0; for (let i = 0; i < d.length; i += 400) if (d[i] + d[i + 1] + d[i + 2] > 60) n++; return n; })()`);
      ok('voltar ao primeiro clipe mostra o vídeo', lit > 100, lit + ' pontos');
      await js(`MC.play()`);
      await wait(700);
      const t = await js(`MC.state.time`);
      const gain = await js(`MC.previewGain(MC.state.project.clips[0].id)`);
      await js(`MC.pause()`);
      ok('e toca com som', t > 2.3 && gain === 1, `${t.toFixed(2)} s, ganho ${gain}`);
    } catch (e) { errors.push(String(e && e.stack || e)); }
    console.log(checks.join('\n'));
    console.log(errors.length ? 'ERROS:\n' + errors.join('\n') : 'Sem erros no console');
    app.exit(errors.length || checks.some((c) => c.startsWith('FALHOU')) ? 1 : 0);
  });
});
require('../main.js');
