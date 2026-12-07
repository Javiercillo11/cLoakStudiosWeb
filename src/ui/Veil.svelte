<script lang="ts">
  import { onMount } from 'svelte';
  import { NOISE } from './fogShader';

  /*
   * Velo de «Descubre más»: la misma niebla de la bienvenida (Mist.svelte), pero con transparencia. Sube de abajo
   * arriba con un frente deshilachado y estelas de viento hasta tapar la pantalla (`cover`), y se abre entera para
   * dejar ver la escena de debajo en la pantalla del formulario (`open`). El cursor la remueve a su paso.
   */
  let { cover, open }: { cover: number; open: number } = $props();

  let canvas: HTMLCanvasElement;
  const reduced = typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

  const VERT = `#version 300 es
  const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
  out vec2 uv;
  void main() { vec2 p = P[gl_VertexID]; uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

  const FRAG = `#version 300 es
  precision highp float;
  in vec2 uv; out vec4 o;
  uniform float time, aspect, cover, open, plain, stir;
  uniform vec2 ptr;
${NOISE}
  void main() {
    vec2 p = uv * vec2(aspect, 1.0) * 2.4;
    // el cursor aparta la niebla a su alrededor
    vec2 d = (uv - ptr) * vec2(aspect, 1.0);
    float near = exp(-dot(d, d) / 0.035) * stir;
    p += normalize(d + 1e-4) * near * 0.4;
    vec2 w = vec2(time * 0.045, time * 0.008);
    vec2 q = vec2(fbm(p * 0.7 + w), fbm(p * 0.7 + vec2(5.2, 1.3) - w * 0.6));
    float big = fbm(p + q * 1.5 + w * 1.6);
    float fine = fbm(p * 2.6 + q * 0.9 + w * 4.0);
    float dens = big * 0.65 + fine * 0.35;
    vec3 fog = mix(vec3(1.0), vec3(0.886, 0.902, 0.922), smoothstep(0.3, 0.8, dens));
    // frente que sube: el borde lo dibuja la propia niebla
    float f = mix(-0.5, 1.7, cover);
    float y = uv.y + (big - 0.5) * 0.5 + (fine - 0.5) * 0.2;
    float a = 1.0 - smoothstep(f - 0.22, f + 0.1, y);
    // estelas de viento que suben por delante del frente, solo mientras se mueve
    float moving = sin(3.14159265 * cover);
    float s = smoothstep(0.6, 0.9, noise(vec2(uv.x * aspect * 26.0, uv.y * 1.6 - time * 1.9)));
    a = max(a, s * (1.0 - smoothstep(0.0, 0.5, abs(y - f - 0.12))) * 0.55 * moving);
    // abertura: la niebla se deshace entera, primero por donde es más fina
    float hole = smoothstep(0.0, 0.6, open * 1.9 - dens * 0.9);
    a *= 1.0 - hole;
    // movimiento reducido: un fundido plano
    a = mix(a, cover * (1.0 - open), plain);
    o = vec4(fog * a, a);
  }`;

  onMount(() => {
    const gl = canvas.getContext('webgl2', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' });
    if (!gl) {
      // sin WebGL 2: un velo liso hace el mismo papel
      canvas.dataset.flat = '1';
      return;
    }
    const shader = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
      return s;
    };
    const prog = gl.createProgram()!;
    try {
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT)); gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog) ?? 'program');
    } catch (e) { console.warn('velo de niebla:', e); canvas.dataset.flat = '1'; return; }
    const u = (n: string) => gl.getUniformLocation(prog, n);
    const U = { time: u('time'), aspect: u('aspect'), cover: u('cover'), open: u('open'), plain: u('plain'), stir: u('stir'), ptr: u('ptr') };
    const vao = gl.createVertexArray();

    function resize() {
      const scale = Math.min(devicePixelRatio || 1, 2) * 0.6;
      canvas.width = Math.round(innerWidth * scale); canvas.height = Math.round(innerHeight * scale);
    }
    resize();
    addEventListener('resize', resize);

    // puntero: la niebla se aparta mientras se mueve y vuelve cuando para
    let px = 0.5, py = 0.5, tx = 0.5, ty = 0.5, stir = 0, kick = 0;
    const onMove = (e: PointerEvent) => { tx = e.clientX / innerWidth; ty = 1 - e.clientY / innerHeight; kick = 1; };
    addEventListener('pointermove', onMove, { passive: true });

    let raf = 0, last = performance.now(), time = 0;
    function tick(now: number) {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;
      if (!reduced) time += dt;
      const k = Math.min(1, dt * 6);
      px += (tx - px) * k; py += (ty - py) * k;
      stir += ((reduced ? 0 : kick) - stir) * Math.min(1, dt * 3);
      kick = Math.max(0, kick - dt * 1.2);
      gl!.viewport(0, 0, canvas.width, canvas.height);
      gl!.clearColor(0, 0, 0, 0); gl!.clear(gl!.COLOR_BUFFER_BIT);
      gl!.useProgram(prog);
      gl!.bindVertexArray(vao);
      gl!.uniform1f(U.time, time);
      gl!.uniform1f(U.aspect, innerWidth / innerHeight);
      gl!.uniform1f(U.cover, cover);
      gl!.uniform1f(U.open, open);
      gl!.uniform1f(U.plain, reduced ? 1 : 0);
      gl!.uniform1f(U.stir, stir);
      gl!.uniform2f(U.ptr, px, py);
      gl!.drawArrays(gl!.TRIANGLES, 0, 3);
    }
    raf = requestAnimationFrame(tick);

    return () => {
      cancelAnimationFrame(raf);
      removeEventListener('resize', resize);
      removeEventListener('pointermove', onMove);
      gl.getExtension('WEBGL_lose_context')?.loseContext();
    };
  });
</script>

<canvas class="veil" bind:this={canvas} style="--a:{cover * (1 - open)}" aria-hidden="true"></canvas>

<style>
  .veil { position: absolute; inset: 0; width: 100%; height: 100%; display: block; pointer-events: none; }
  /* sin WebGL 2 (lo marca el script): velo liso del color de la niebla */
  .veil:global([data-flat]) { background: #f2f4f6; opacity: var(--a); }
</style>
