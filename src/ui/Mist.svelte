<script lang="ts">
  import { onMount } from 'svelte';
  import { asset } from '../core/assets';
  import { OVERSCAN } from '../world/Prerender';
  import { ui } from './state.svelte';
  import { GUST_IN_MS, GUST_MS } from './gust';

  /*
   * Niebla de la bienvenida: la nube en la que empieza el recorrido, viva. El viento la arrastra despacio y el cursor
   * (o el dedo) la aparta: por el claro asoma la cima, el primer fotograma del tramo prerrenderizado que hay detrás
   * de la niebla, y el hueco se vuelve a cerrar en un par de segundos. La ráfaga que trae «Bienvenido» abre un claro
   * a su paso (gust.ts): así se ve que la niebla se puede apartar.
   *
   * Lienzo WebGL 2 propio (la escena va por WebGPU): un campo de «claro» a baja resolución que se actualiza cada
   * fotograma (viento, difusión, olvido y el trazo del puntero) y una pasada que pinta niebla y cima con él.
   */

  let canvas: HTMLCanvasElement;
  let fadeIn = $state(0);
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  /** radio del trazo, en fracción del alto de la pantalla */
  const RADIUS = 0.12;
  /** segundos que tarda el claro en cerrarse a un tercio */
  const CLOSE_S = 1.5;

  const VERT = `#version 300 es
  const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  out vec2 uv;
  void main() { vec2 p = P[gl_VertexID]; uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  // R: claro (0–1); GB: velocidad con que se apartó la niebla, codificada en 0–1
  const SIM = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D prev;
  uniform vec2 texel, a, b, vel, wind;
  uniform float aspect, radius, strength, keep;
  void main() {
    vec2 s = uv - wind;
    vec4 c = texture(prev, s) * 0.5 + (texture(prev, s + vec2(texel.x, 0.0)) + texture(prev, s - vec2(texel.x, 0.0))
      + texture(prev, s + vec2(0.0, texel.y)) + texture(prev, s - vec2(0.0, texel.y))) * 0.125;
    float clear = max(0.0, c.r * keep - 0.0008);
    vec2 v = (c.gb * 2.0 - 1.0) * keep;
    vec2 k = vec2(aspect, 1.0), p = uv * k, pa = a * k, ab = b * k - pa;
    float h = clamp(dot(p - pa, ab) / max(dot(ab, ab), 1e-7), 0.0, 1.0);
    float d = length(p - pa - ab * h);
    // caída ancha: el borde del claro lo dibuja el ruido de la niebla, no un círculo
    float st = pow(1.0 - smoothstep(0.0, radius * 1.3, d), 1.6) * strength;
    clear += st * (1.0 - clear);
    v = mix(v, vel, min(1.0, st * 1.5));
    o = vec4(clamp(clear, 0.0, 1.0), clamp(v * 0.5 + 0.5, 0.0, 1.0), 1.0);
  }`;

  const VIEW = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform sampler2D sim, img;
  uniform float time, aspect, ready;
  uniform vec2 imgScale, imgOffset;
  // ruido de gradiente con hash entero: sin los pliegues rectos del ruido de valor
  vec2 grad(vec2 i) {
    uvec2 q = uvec2(ivec2(i) + 65536);
    q = q * 1664525u + 1013904223u; q.x += q.y * 1664525u; q.y += q.x * 1664525u;
    q ^= q >> 16u; q.x += q.y * 1664525u; q.y += q.x * 1664525u; q ^= q >> 16u;
    float a = float(q.x) * (6.2831853 / 4294967295.0);
    return vec2(cos(a), sin(a));
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    float a = dot(grad(i), f), b = dot(grad(i + vec2(1.0, 0.0)), f - vec2(1.0, 0.0));
    float c = dot(grad(i + vec2(0.0, 1.0)), f - vec2(0.0, 1.0)), d = dot(grad(i + 1.0), f - 1.0);
    return 0.5 + 0.75 * mix(mix(a, b, u.x), mix(c, d, u.x), u.y);
  }
  float fbm(vec2 p) {
    float s = 0.0, w = 0.5;
    for (int i = 0; i < 5; i++) { s += w * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; w *= 0.5; }
    return s;
  }
  void main() {
    vec4 sm = texture(sim, uv);
    float clear = sm.r; vec2 v = sm.gb * 2.0 - 1.0;
    vec2 p = uv * vec2(aspect, 1.0) * 2.4;
    vec2 w = vec2(time * 0.045, time * 0.008);
    // nube con remolinos (deformación del dominio); la velocidad del claro la empuja hacia donde se apartó
    vec2 q = vec2(fbm(p * 0.7 + w), fbm(p * 0.7 + vec2(5.2, 1.3) - w * 0.6));
    float big = fbm(p + q * 1.5 + w * 1.6 - v * 0.35);
    float fine = fbm(p * 2.6 + q * 0.9 + w * 4.0 - v * 0.6);
    float dens = big * 0.65 + fine * 0.35;
    vec3 fog = mix(vec3(1.0), vec3(0.886, 0.902, 0.922), smoothstep(0.3, 0.8, dens));
    // borde del claro deshilachado por la propia niebla
    float edge = clear * 1.5 - (fine - 0.5) * 1.3 - (big - 0.5) * 0.7 - 0.2;
    float hole = smoothstep(0.0, 0.75, edge);
    // detrás de «Bienvenido» la niebla aguanta más: el texto se sigue leyendo
    float d = length((uv - vec2(0.5, 0.52)) / vec2(0.26, 0.11));
    hole *= mix(0.4, 1.0, smoothstep(0.75, 1.5, d));
    // la cima, en gris y vista a través de un velo que se aclara hacia el centro del claro
    vec2 iuv = (vec2(uv.x, 1.0 - uv.y) - 0.5) * imgScale + 0.5 + imgOffset;
    vec3 im = texture(img, iuv).rgb;
    vec3 seen = vec3(dot(im, vec3(0.2126, 0.7152, 0.0722)));
    seen = mix(seen, fog, 0.16 + 0.5 * (1.0 - hole));
    o = vec4(mix(fog, seen, hole * ready), 1.0);
  }`;

  onMount(() => {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) return;
    const float = !!gl.getExtension('EXT_color_buffer_float');

    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const program = (frag: string) => {
      const p = gl.createProgram()!;
      gl.attachShader(p, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(p, shader(gl.FRAGMENT_SHADER, frag));
      gl.linkProgram(p);
      if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'program');
      const u: Record<string, WebGLUniformLocation | null> = {};
      const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
      for (let i = 0; i < n; i++) { const name = gl.getActiveUniform(p, i)!.name; u[name] = gl.getUniformLocation(p, name); }
      return { p, u };
    };
    let sim: ReturnType<typeof program>, view: ReturnType<typeof program>;
    try { sim = program(SIM); view = program(VIEW); } catch (e) { console.warn('niebla de bienvenida:', e); return; }
    const vao = gl.createVertexArray();

    // campo del claro: dos texturas que se turnan
    let simW = 0, simH = 0;
    const targets: { tex: WebGLTexture; fb: WebGLFramebuffer }[] = [];
    function makeTargets() {
      targets.splice(0).forEach((t) => { gl!.deleteTexture(t.tex); gl!.deleteFramebuffer(t.fb); });
      simW = Math.max(32, Math.ceil(innerWidth / 6)); simH = Math.max(32, Math.ceil(innerHeight / 6));
      for (let i = 0; i < 2; i++) {
        const tex = gl!.createTexture()!;
        gl!.bindTexture(gl!.TEXTURE_2D, tex);
        if (float) gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA16F, simW, simH, 0, gl!.RGBA, gl!.HALF_FLOAT, null);
        else gl!.texImage2D(gl!.TEXTURE_2D, 0, gl!.RGBA8, simW, simH, 0, gl!.RGBA, gl!.UNSIGNED_BYTE, null);
        gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MIN_FILTER, gl!.LINEAR);
        gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_MAG_FILTER, gl!.LINEAR);
        gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_S, gl!.CLAMP_TO_EDGE);
        gl!.texParameteri(gl!.TEXTURE_2D, gl!.TEXTURE_WRAP_T, gl!.CLAMP_TO_EDGE);
        const fb = gl!.createFramebuffer()!;
        gl!.bindFramebuffer(gl!.FRAMEBUFFER, fb);
        gl!.framebufferTexture2D(gl!.FRAMEBUFFER, gl!.COLOR_ATTACHMENT0, gl!.TEXTURE_2D, tex, 0);
        gl!.clearColor(0, 0.5, 0.5, 1); gl!.clear(gl!.COLOR_BUFFER_BIT);
        targets.push({ tex, fb });
      }
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
    }

    // la cima de detrás de la niebla: el mismo fotograma que espera debajo (normalmente ya está en la caché)
    const img = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, img);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([242, 244, 246, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    let imgW = 16, imgH = 9, ready = 0, readyTarget = 0;
    const tall = innerHeight * Math.min(devicePixelRatio || 1, 2) > 800;
    const peak = new Image();
    peak.decoding = 'async';
    peak.onload = () => {
      if (!gl) return;
      gl.bindTexture(gl.TEXTURE_2D, img);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, peak);
      imgW = peak.naturalWidth; imgH = peak.naturalHeight; readyTarget = 1;
    };
    peak.src = asset(`cima/${tall ? 1080 : 720}/0000.webp`);

    // encuadre de la cima como el de los tramos prerrenderizados (Prerender.ts: cubrir × OVERSCAN, mirada centrada)
    const imgScale = [1, 1], imgOffset = [0, 0];
    function resize() {
      const scale = Math.min(devicePixelRatio || 1, 2) * 0.6;
      canvas.width = Math.round(innerWidth * scale); canvas.height = Math.round(innerHeight * scale);
      makeTargets();
    }
    function frameImage() {
      const W = innerWidth, H = innerHeight, ia = imgW / imgH, sa = W / H;
      imgScale[0] = Math.min(1, sa / ia) / OVERSCAN; imgScale[1] = Math.min(1, ia / sa) / OVERSCAN;
      const s = Math.max(W / imgW, H / imgH) * OVERSCAN, h = imgH * s;
      imgOffset[1] = -(0.8 * (h - H) / 2) / h;
    }
    resize();
    addEventListener('resize', resize);

    // puntero: trazo desde la posición anterior, más fuerte cuanto más rápido se mueve
    let px = -1, py = -1, lx = -1, ly = -1, moved = false;
    const onMove = (e: PointerEvent) => { px = e.clientX; py = e.clientY; moved = true; };
    addEventListener('pointermove', onMove, { passive: true });
    addEventListener('pointerdown', onMove, { passive: true });

    let raf = 0, last = performance.now(), t0 = last, time = 0, cur = 0;
    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      const since = now - t0;
      if (!reduced) time += dt;
      fadeIn = Math.min(1, since / 1200);
      ready += (readyTarget - ready) * Math.min(1, dt * 2);

      // trazo de este fotograma: el puntero o, una vez, la ráfaga
      let a = [0, 0], b = [0, 0], strength = 0, vel = [0, 0];
      const H = innerHeight, W = innerWidth;
      if (moved && lx >= 0) {
        const dx = px - lx, dy = py - ly, speed = Math.hypot(dx, dy) / dt;
        strength = Math.min(1, Math.max(0, (speed - 30) / 900)) * 0.55;
        a = [lx / W, 1 - ly / H]; b = [px / W, 1 - py / H];
        vel = [Math.max(-1, Math.min(1, (dx / H) / dt * 0.25)), Math.max(-1, Math.min(1, (-dy / H) / dt * 0.25))];
      }
      if (moved) { lx = px; ly = py; moved = false; }
      const g = (since - GUST_IN_MS) / GUST_MS;
      if (!reduced && g > 0 && g < 1 && strength === 0) {
        // con el frente de la ráfaga de las letras (Welcome.svelte), por debajo de la palabra y ondulando
        const at = (k: number) => [-0.15 + 1.4 * k, 0.36 + 0.04 * k + 0.03 * Math.sin(k * 7)];
        const e0 = Math.max(0, g - dt / (GUST_MS / 1000)), e1 = g;
        a = at(e0); b = at(e1); strength = 0.32 * Math.sin(Math.PI * g);
        vel = [0.6, 0.05];
      }

      gl!.bindVertexArray(vao);
      // campo del claro
      const src = targets[cur], dst = targets[1 - cur];
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, dst.fb);
      gl!.viewport(0, 0, simW, simH);
      gl!.useProgram(sim.p);
      gl!.activeTexture(gl!.TEXTURE0); gl!.bindTexture(gl!.TEXTURE_2D, src.tex);
      gl!.uniform1i(sim.u.prev, 0);
      gl!.uniform2f(sim.u.texel, 1 / simW, 1 / simH);
      gl!.uniform2f(sim.u.a, a[0], a[1]); gl!.uniform2f(sim.u.b, b[0], b[1]);
      gl!.uniform2f(sim.u.vel, vel[0], vel[1]);
      gl!.uniform2f(sim.u.wind, reduced ? 0 : 0.012 * dt, reduced ? 0 : 0.002 * dt);
      gl!.uniform1f(sim.u.aspect, W / H);
      gl!.uniform1f(sim.u.radius, RADIUS);
      gl!.uniform1f(sim.u.strength, strength);
      gl!.uniform1f(sim.u.keep, Math.exp(-dt / CLOSE_S));
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
      cur = 1 - cur;

      // niebla y cima
      frameImage();
      gl!.bindFramebuffer(gl!.FRAMEBUFFER, null);
      gl!.viewport(0, 0, canvas.width, canvas.height);
      gl!.useProgram(view.p);
      gl!.activeTexture(gl!.TEXTURE0); gl!.bindTexture(gl!.TEXTURE_2D, dst.tex);
      gl!.activeTexture(gl!.TEXTURE1); gl!.bindTexture(gl!.TEXTURE_2D, img);
      gl!.uniform1i(view.u.sim, 0); gl!.uniform1i(view.u.img, 1);
      gl!.uniform1f(view.u.time, time);
      gl!.uniform1f(view.u.aspect, W / H);
      gl!.uniform1f(view.u.ready, ready);
      gl!.uniform2f(view.u.imgScale, imgScale[0], imgScale[1]);
      gl!.uniform2f(view.u.imgOffset, imgOffset[0], imgOffset[1]);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerdown', onMove);
      peak.onload = null;
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  });
</script>

<canvas class="mist" bind:this={canvas} style="opacity:{fadeIn * ui.welcome}" aria-hidden="true"></canvas>

<style>
  .mist { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
</style>
