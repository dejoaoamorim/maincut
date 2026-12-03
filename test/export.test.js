'use strict';
/**
 * Teste de ponta a ponta do motor de exportação: gera mídias de teste com o FFmpeg,
 * monta um projeto com várias trilhas e efeitos e confere o arquivo exportado.
 * Uso: npm test  (precisa do ffmpeg-static instalado ou de ffmpeg/ffprobe no PATH)
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const assert = require('assert');
const ff = require('../engine/ffmpeg');
const { buildExport, outputSize } = require('../engine/exportBuilder');
const { execFileSync } = require('child_process');

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'maincut-test-'));
const F = (n) => path.join(dir, n);
const sh = (bin, args) => execFileSync(bin, args, { stdio: 'pipe' });

async function main() {
  console.log('Gerando mídias de teste em', dir);
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'testsrc2=s=1280x720:r=30:d=6', '-f', 'lavfi', '-i', 'sine=f=440:d=6', '-shortest', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', F('a.mp4')]);
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'testsrc=s=720x1280:r=25:d=5', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', F('vertical.mp4')]);
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'anoisesrc=d=8:a=0.1', '-f', 'lavfi', '-i', 'sine=f=220:d=8', '-filter_complex', 'amix=inputs=2', F('music.mp3')]);
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=c=orange:s=600x400', '-frames:v', '1', F('img.png')]);
  // fundo verde com um quadrado vermelho no meio (para o chroma key)
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=c=0x00FF00:s=640x360:r=30:d=6,drawbox=x=270:y=130:w=100:h=100:color=red:t=fill', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '12', F('green.mp4')]);
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=c=white@0.0:s=1920x1080,format=rgba,drawbox=x=100:y=900:w=800:h=120:color=red@0.8:t=fill:replace=1', '-frames:v', '1', F('text.png')]);

  // GC animado: sequência de PNG (um quadrado que cresce)
  fs.mkdirSync(F('seq'));
  sh(ff.FFMPEG, ['-y', '-f', 'lavfi', '-i', 'color=c=black@0:s=1920x1080:r=30:d=1,format=rgba,drawbox=x=1500:y=100:w=t*300:h=200:color=0x00FFFF@1:t=fill:replace=1', '-start_number', '0', F('seq/f%05d.png')]);

  const media = [];
  for (const [id, n] of [['m1', 'a.mp4'], ['m2', 'vertical.mp4'], ['m3', 'music.mp3'], ['m4', 'img.png'], ['m5', 'green.mp4']]) {
    const info = await ff.probe(F(n));
    media.push({ id, path: F(n), name: n, ...info });
  }
  assert.strictEqual(media[0].type, 'video');
  assert.strictEqual(media[0].hasAudio, true);
  assert.strictEqual(media[2].type, 'audio');
  assert.strictEqual(media[3].type, 'image');

  const project = {
    version: 1,
    canvas: { w: 1920, h: 1080, preset: '16:9', bg: '#101820', bgBlur: true },
    media,
    tracks: [
      { id: 'tx', kind: 'text', name: 'Texto 1' },
      { id: 'v2', kind: 'video', name: 'Vídeo 2' },
      { id: 'v1', kind: 'video', name: 'Vídeo 1' },
      { id: 'a1', kind: 'audio', name: 'Áudio 1' },
    ],
    clips: [
      { id: 'c1', trackId: 'v1', mediaId: 'm1', type: 'video', start: 0, length: 3, inPoint: 1, speed: 1,
        transform: { x: 0.5, y: 0.5, scale: 1, rotation: 0, fit: 'fit' }, adjust: { brightness: 20, contrast: 10, saturation: 30, blur: 0, exposure: 15, blacks: 10, whites: 6, temperature: 30, tint: -10, filter: 'vintage', filterAmount: 60, sharpen: 40, vignette: 30 },
        areas: [{ type: 'blur', x: 0.1, y: 0.1, w: 0.3, h: 0.3, strength: 70 }, { type: 'logo', x: 0.7, y: 0.05, w: 0.2, h: 0.15 }],
        audio: { volume: 0.8, fadeIn: 0.5, fadeOut: 0.5, noise: 'moderado', pitch: 3, eq: { bass: -4, mid: 3, treble: 3 } } },
      { id: 'c2', trackId: 'v1', mediaId: 'm2', type: 'video', start: 3, length: 2, inPoint: 0, speed: 2,
        crop: { l: 0.1, t: 0.1, r: 0.1, b: 0.1 }, transform: { x: 0.5, y: 0.5, scale: 1, rotation: 90, flipH: true, fit: 'fit' }, adjust: { blur: 4 } },
      { id: 'c3', trackId: 'v2', mediaId: 'm4', type: 'image', start: 1, length: 3, inPoint: 0, speed: 1, opacity: 0.6,
        transform: { x: 0.8, y: 0.25, scale: 0.35, rotation: 15, fit: 'fit' } },
      { id: 'c6', trackId: 'v2', mediaId: 'm5', type: 'video', start: 4.2, length: 0.8, inPoint: 0, speed: 1,
        transform: { x: 0.3, y: 0.5, scale: 0.5, rotation: 0, fit: 'fit' },
        adjust: { chroma: { color: '#00ff00', similarity: 30, blend: 20 }, vignette: 40, exposure: 10, filter: 'quente', filterAmount: 80 } },
      { id: 'c7', trackId: 'tx', type: 'group', start: 0, length: 1, layers: [] },
      { id: 'c4', trackId: 'tx', type: 'text', start: 0.5, length: 4, inPoint: 0, text: { content: 'Teste' } },
      { id: 'c5', trackId: 'a1', mediaId: 'm3', type: 'audio', start: 0, length: 5, inPoint: 2, speed: 0.75, audio: { volume: 0.5, fadeOut: 1, noise: 'intenso', reverse: true, pitch: -2 } },
    ],
  };

  const { W, H } = outputSize(project.canvas, 720);
  assert.deepStrictEqual([W, H], [1280, 720]);

  for (const format of ['mp4', 'webm', 'mp3']) {
    const out = F('out.' + format);
    const filterFile = F('filter-' + format + '.txt');
    const built = buildExport(project, { W, H, fps: 30, format, encoder: 'libx264', output: out, filterFile, textFiles: { c4: F('text.png'), c7: { pattern: F('seq/f%05d.png'), frames: 30 } } });
    fs.writeFileSync(filterFile, built.filter);
    let lastP = 0;
    const job = ff.runWithProgress(built.args, built.total, (p) => { lastP = p; });
    try { await job.done; } catch (e) { console.error(built.filter); console.error(e.details); throw e; }
    const info = await ff.probe(out);
    console.log(`${format}: ${info.duration.toFixed(2)}s ${info.width}x${info.height} áudio=${info.hasAudio} progresso=${lastP.toFixed(2)}`);
    assert(Math.abs(info.duration - 5) < 0.2, 'duração errada: ' + info.duration);
    if (format !== 'mp3') assert.deepStrictEqual([info.width, info.height], [1280, 720]);
    assert(info.hasAudio);
  }

  // chroma key: no segundo 4.5 o fundo verde some (vê-se o vídeo de baixo) e o quadrado vermelho fica
  const ck = F('ck.raw');
  sh(ff.FFMPEG, ['-y', '-ss', '4.5', '-i', F('out.mp4'), '-frames:v', '1', '-vf', 'format=rgb24', '-f', 'rawvideo', ck]);
  const raw = fs.readFileSync(ck);
  const pix = (x, y) => { const i = (y * W + x) * 3; return [raw[i], raw[i + 1], raw[i + 2]]; };
  const centre = pix(Math.round(0.3 * W), Math.round(0.5 * H));
  const greenArea = pix(Math.round(0.3 * W) - 140, Math.round(0.5 * H) - 70);
  console.log('chroma key — centro:', centre, 'onde era verde:', greenArea);
  assert(centre[0] > 150 && centre[1] < 120, 'o quadrado vermelho deveria aparecer');
  assert(!(greenArea[1] > 200 && greenArea[0] < 60 && greenArea[2] < 60), 'o verde deveria ter sido removido');

  // GC animado: aos 0,9 s o quadrado ciano já cresceu (x≈1500..1770 em 1080p)
  const gc = F('gc.raw');
  sh(ff.FFMPEG, ['-y', '-ss', '0.9', '-i', F('out.mp4'), '-frames:v', '1', '-vf', 'format=rgb24', '-f', 'rawvideo', gc]);
  const graw = fs.readFileSync(gc);
  const gp = (x, y) => { const i = (y * W + x) * 3; return [graw[i], graw[i + 1], graw[i + 2]]; };
  const cyan = gp(Math.round((1600 / 1920) * W), Math.round((180 / 1080) * H));
  console.log('GC animado (ciano esperado):', cyan);
  assert(cyan[1] > 180 && cyan[2] > 180 && cyan[0] < 90, 'o GC animado não apareceu');

  // áudio processado da prévia com efeitos de som
  const fxa = await ff.processedAudio(F('music.mp3'), { noise: 'leve', eq: { bass: 3 }, pitch: 2, reverse: true });
  const fi = await ff.probe(fxa);
  console.log(`prévia com efeitos de som: ${fi.duration.toFixed(2)}s`);
  assert(Math.abs(fi.duration - 8) < 0.25);

  // Quadro de conferência: no segundo 2 a imagem laranja deve estar no canto superior direito
  const frame = F('frame.png');
  sh(ff.FFMPEG, ['-y', '-ss', '2', '-i', F('out.mp4'), '-frames:v', '1', '-vf', 'crop=1:1:1024:180,format=rgb24', '-f', 'rawvideo', frame]);
  const px = fs.readFileSync(frame);
  console.log('pixel da imagem sobreposta:', [...px]);
  assert(px[0] > 120 && px[2] < 140, 'imagem sobreposta não apareceu na posição esperada');

  // áudio limpo da prévia, nos três níveis
  for (const level of ['leve', 'moderado', 'intenso']) {
    const clean = await ff.denoisePreview(F('music.mp3'), level);
    const ci = await ff.probe(clean);
    console.log(`prévia sem ruído (${level}): ${ci.duration.toFixed(2)}s`);
    assert(Math.abs(ci.duration - 8) < 0.2);
  }
  // projeto antigo com porcentagem continua funcionando
  const { noiseLevel } = require('../engine/exportBuilder');
  assert.strictEqual(noiseLevel({ denoise: 50 }), 'moderado');
  assert.strictEqual(noiseLevel({ noise: '' }), null);

  // separação de voz com IA (quando o modelo está presente)
  if (ff.modelDir()) {
    const t0 = Date.now();
    let lastP = 0;
    const st = await ff.separate(F('a.mp4'), 6, (p) => { lastP = p; });
    const vi = await ff.probe(st.voice), mi = await ff.probe(st.music);
    console.log(`separação de voz: voz ${vi.duration.toFixed(2)}s, música ${mi.duration.toFixed(2)}s em ${Date.now() - t0} ms (progresso ${lastP})`);
    assert(Math.abs(vi.duration - 6) < 0.3 && Math.abs(mi.duration - 6) < 0.3, 'duração dos áudios separados');
    // exportação com "remover voz"
    const pv = JSON.parse(JSON.stringify(project));
    pv.clips.find((c) => c.id === 'c1').audio.voice = 'remove';
    const out = F('voz.mp4');
    const b = buildExport(pv, { W, H, fps: 30, format: 'mp4', encoder: 'libx264', output: out, filterFile: F('f-voz.txt'), textFiles: { c4: F('text.png'), c7: { pattern: F('seq/f%05d.png'), frames: 30 } }, stems: { m1: st } });
    fs.writeFileSync(F('f-voz.txt'), b.filter);
    await ff.runWithProgress(b.args, b.total, () => {}).done;
    console.log('exportação com voz removida: ok');
    // prévia: só a voz
    const pre = await ff.processedAudio(F('a.mp4'), { voice: 'isolate', pitch: 2 }, 6);
    assert(fs.existsSync(pre));
  } else console.log('(modelo de IA ausente: teste de separação pulado — rode npm run models)');

  const encoders = await ff.detectEncoders();
  console.log('codificadores disponíveis:', encoders.join(', '));
  console.log('OK — arquivos em', dir);
}

main().catch((e) => { console.error('FALHOU:', e.message); process.exit(1); });
