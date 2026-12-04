'use strict';
/* maincut — efeitos de imagem na prévia via WebGL.
   Usa os mesmos parâmetros de engine/effects.js (colorParams) que a exportação usa no FFmpeg. */
(function () {
  const VERT = `
    attribute vec2 a_pos;
    varying vec2 v_uv;
    void main() {
      v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
      gl_Position = vec4(a_pos, 0.0, 1.0);
    }`;
  const FRAG = `
    precision highp float;
    varying vec2 v_uv;
    uniform sampler2D u_tex;
    uniform vec4 u_crop;      // x, y, w, h da área usada (0..1 da textura)
    uniform vec2 u_texel;     // 1 / tamanho da textura
    uniform vec2 u_out;       // tamanho da saída em pixels
    uniform float u_ev, u_black, u_white, u_bright, u_contrast, u_sat, u_lift, u_sharpen, u_vig;
    uniform mat3 u_matrix;
    uniform vec3 u_key;
    uniform float u_keyOn, u_sim, u_blend;
    uniform sampler2D u_lut;
    uniform float u_lutOn, u_lutN, u_lutAmt, u_grain, u_seed;

    // LUT 3D guardada numa tira 2D (fatias de azul lado a lado): interpolação trilinear
    vec3 lutLookup(vec3 c) {
      float n = u_lutN;
      float b = clamp(c.b, 0.0, 1.0) * (n - 1.0);
      float b0 = floor(b);
      float b1 = min(b0 + 1.0, n - 1.0);
      float x = clamp(c.r, 0.0, 1.0) * (n - 1.0) + 0.5;
      float y = (clamp(c.g, 0.0, 1.0) * (n - 1.0) + 0.5) / n;
      vec3 s0 = texture2D(u_lut, vec2((b0 * n + x) / (n * n), y)).rgb;
      vec3 s1 = texture2D(u_lut, vec2((b1 * n + x) / (n * n), y)).rgb;
      return mix(s0, s1, b - b0);
    }
    float rnd(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

    vec2 uvOf(vec3 c) {
      float y = dot(c, vec3(0.299, 0.587, 0.114));
      return vec2((c.b - y) * 0.564 + 0.5, (c.r - y) * 0.713 + 0.5);
    }
    void main() {
      vec2 uv = u_crop.xy + v_uv * u_crop.zw;
      vec3 c = texture2D(u_tex, uv).rgb;
      float a = 1.0;
      if (u_keyOn > 0.5) {
        vec2 d = uvOf(c) - uvOf(u_key);
        float diff = sqrt((d.x * d.x + d.y * d.y) / 2.0);
        a = u_blend > 0.0001 ? clamp((diff - u_sim) / u_blend, 0.0, 1.0) : (diff > u_sim ? 1.0 : 0.0);
      }
      if (u_sharpen > 0.0) {
        vec3 n = texture2D(u_tex, uv + vec2(u_texel.x, 0.0)).rgb + texture2D(u_tex, uv - vec2(u_texel.x, 0.0)).rgb
               + texture2D(u_tex, uv + vec2(0.0, u_texel.y)).rgb + texture2D(u_tex, uv - vec2(0.0, u_texel.y)).rgb;
        c = c + (c - n * 0.25) * u_sharpen;
      }
      c = max(c, 0.0) * exp2(u_ev);
      c = clamp((c - u_black) / max(u_white - u_black, 0.001), 0.0, 1.0);
      float y = dot(c, vec3(0.299, 0.587, 0.114));
      float y2 = (y - 0.5) * u_contrast + 0.5 + u_bright;
      c = clamp(vec3(y2) + (c - vec3(y)) * u_sat, 0.0, 1.0);
      c = clamp(u_matrix * c, 0.0, 1.0);
      c = u_lift + c * (1.0 - u_lift);
      if (u_lutOn > 0.5) c = mix(c, lutLookup(c), u_lutAmt);
      if (u_grain > 0.0) c = clamp(c + (rnd(gl_FragCoord.xy + vec2(u_seed, u_seed * 1.7)) - 0.5) * 2.0 * u_grain, 0.0, 1.0);
      if (u_vig > 0.0) {
        vec2 p = (v_uv - 0.5) * u_out;
        float dn = length(p) / length(u_out * 0.5);
        float cs = cos(u_vig * dn);
        c *= dn > 1.0 ? 0.0 : cs * cs * cs * cs;
      }
      gl_FragColor = vec4(c * a, a);
    }`;

  let gl = null, prog = null, tex = null, lutTex = null, U = {}, canvas = null, failed = false;
  // LUTs carregadas para a prévia: arquivo -> { size, ready } (a textura atual fica em lutTex)
  const luts = new Map();
  let lutBound = null;
  function lutFor(file) {
    let l = luts.get(file);
    if (!l) {
      l = { ready: false };
      luts.set(file, l);
      window.mc.lutRead(file).then((text) => {
        if (!text) { l.error = true; return; }
        try { l.strip = window.MCLut.toStrip(window.MCLut.parseCube(text)); l.ready = true; MC.redraw && MC.redraw(); } catch (_) { l.error = true; }
      });
    }
    return l.ready ? l : null;
  }
  function bindLut(file, l) {
    gl.activeTexture(gl.TEXTURE1);
    if (!lutTex) {
      lutTex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, lutTex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    } else gl.bindTexture(gl.TEXTURE_2D, lutTex);
    if (lutBound !== file) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, l.strip.width, l.strip.height, 0, gl.RGBA, gl.UNSIGNED_BYTE, l.strip.pixels);
      lutBound = file;
    }
    gl.activeTexture(gl.TEXTURE0);
  }

  function init() {
    if (gl || failed) return !!gl;
    try {
      canvas = document.createElement('canvas');
      gl = canvas.getContext('webgl', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
      if (!gl) throw new Error('sem WebGL');
      const sh = (type, src) => {
        const s = gl.createShader(type);
        gl.shaderSource(s, src);
        gl.compileShader(s);
        if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
        return s;
      };
      prog = gl.createProgram();
      gl.attachShader(prog, sh(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
      gl.useProgram(prog);
      const buf = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, buf);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
      const loc = gl.getAttribLocation(prog, 'a_pos');
      gl.enableVertexAttribArray(loc);
      gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
      tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      for (const n of ['u_tex', 'u_crop', 'u_texel', 'u_out', 'u_ev', 'u_black', 'u_white', 'u_bright', 'u_contrast', 'u_sat', 'u_lift', 'u_sharpen', 'u_vig', 'u_matrix', 'u_key', 'u_keyOn', 'u_sim', 'u_blend', 'u_lut', 'u_lutOn', 'u_lutN', 'u_lutAmt', 'u_grain', 'u_seed']) U[n] = gl.getUniformLocation(prog, n);
      return true;
    } catch (err) {
      console.warn('maincut: efeitos na prévia sem WebGL —', err.message);
      gl = null; failed = true;
      return false;
    }
  }

  /** O clipe usa algum efeito além dos básicos do CSS? (com WebGL tudo passa pelo shader) */
  function hasEffects(adjust) {
    const a = adjust || {};
    return !!(a.brightness || a.contrast || a.saturation || a.exposure || a.blacks || a.whites || a.temperature || a.tint || a.filter || a.sharpen || a.vignette || a.grain || (a.lut && a.lut.file) || (a.chroma && a.chroma.color));
  }

  /**
   * Processa o quadro (recorte sx,sy,sw,sh da fonte) num canvas de outW x outH.
   * Retorna o canvas ou null se a WebGL não estiver disponível.
   */
  function process(src, srcW, srcH, sx, sy, sw, sh, outW, outH, adjust) {
    if (!init()) return null;
    const p = window.MCEffects.colorParams(adjust);
    outW = Math.max(2, Math.round(outW)); outH = Math.max(2, Math.round(outH));
    if (canvas.width !== outW || canvas.height !== outH) { canvas.width = outW; canvas.height = outH; }
    gl.viewport(0, 0, outW, outH);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    try {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    } catch (err) {
      failed = true; gl = null;
      return null;
    }
    gl.uniform1i(U.u_tex, 0);
    gl.uniform4f(U.u_crop, sx / srcW, sy / srcH, sw / srcW, sh / srcH);
    gl.uniform2f(U.u_texel, 1 / srcW, 1 / srcH);
    gl.uniform2f(U.u_out, outW, outH);
    gl.uniform1f(U.u_ev, p.ev);
    gl.uniform1f(U.u_black, p.black);
    gl.uniform1f(U.u_white, p.white);
    gl.uniform1f(U.u_bright, p.brightness);
    gl.uniform1f(U.u_contrast, p.contrast);
    gl.uniform1f(U.u_sat, p.saturation);
    gl.uniform1f(U.u_lift, p.lift);
    gl.uniform1f(U.u_sharpen, p.sharpen);
    gl.uniform1f(U.u_vig, p.vignette);
    const m = p.matrix; // linha a linha -> GLSL espera coluna a coluna
    gl.uniformMatrix3fv(U.u_matrix, false, new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]));
    gl.uniform1f(U.u_keyOn, p.chroma ? 1 : 0);
    if (p.chroma) {
      gl.uniform3f(U.u_key, p.chroma.rgb[0], p.chroma.rgb[1], p.chroma.rgb[2]);
      gl.uniform1f(U.u_sim, p.chroma.similarity);
      gl.uniform1f(U.u_blend, p.chroma.blend);
    }
    const lt = p.lut ? lutFor(p.lut.file) : null;
    gl.uniform1f(U.u_lutOn, lt ? 1 : 0);
    if (lt) {
      bindLut(p.lut.file, lt);
      gl.uniform1i(U.u_lut, 1);
      gl.uniform1f(U.u_lutN, lt.strip.size);
      gl.uniform1f(U.u_lutAmt, p.lut.amount / 100);
    }
    gl.uniform1f(U.u_grain, p.grain);
    gl.uniform1f(U.u_seed, ((MC.state && MC.state.time) || 0) * 61.7 % 997);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    return canvas;
  }

  window.MCFX = { process, hasEffects, available: () => init() };
})();
