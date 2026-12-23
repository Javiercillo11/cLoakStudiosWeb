/**
 * Muro de Contacto y de su pie en vertical, y el de «El proceso» mientras no hay escena 3D: la misma piedra rota por el rayo que en Servicios
 * (three/room.ts), vista de frente y con su canto. Es un sombreador en un lienzo propio que solo se dibuja al cambiar de
 * tamaño o, en Contacto, al mover el ratón: la piedra lo sigue como en las demás pantallas. Sin WebGL queda el mismo corte hecho con CSS.
 */
import { split } from './split';

const contact = document.querySelector<HTMLElement>('#contacto');
const wall = contact?.querySelector<HTMLElement>('[data-wall]');
const copy = contact?.querySelector<HTMLElement>('[data-wall-copy]');

const VERT = 'attribute vec2 a; void main() { gl_Position = vec4(a, 0.0, 1.0); }';
const FRAG = /* glsl */ `
  precision highp float;
  uniform vec2 uRes, uCut[4], uEye; // px CSS
  uniform float uPx, uBack; // uBack: tamaño del fondo del corte respecto a la cara, visto desde el ojo
  uniform vec2 uFar; // hacia el lado macizo
  uniform float uTone; // luz del canto (TONE en three/room.ts)
  uniform vec2 uShift; // lo que se ha movido la cara: la mancha de la piedra va con ella
  float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  float rough(vec2 p) { return noise(p) * 0.5 + noise(p * 2.3 + 4.1) * 0.3 + noise(p * 5.1 + 9.7) * 0.2; }
  float cross2(vec2 a, vec2 b) { return a.x * b.y - a.y * b.x; }
  void main() {
    vec2 p = vec2(gl_FragCoord.x, uRes.y - gl_FragCoord.y) / uPx;
    float near = 1e5, odd = 0.0, k = 0.0, along = 0.0, from = 0.0, down = 0.0, reach = 1.0;
    for (int i = 0; i < 3; i++) {
      vec2 a = i == 0 ? uCut[0] : i == 1 ? uCut[1] : uCut[2];
      vec2 b = i == 0 ? uCut[1] : i == 1 ? uCut[2] : uCut[3];
      vec2 e = b - a, w = p - a;
      float len = length(e);
      near = min(near, length(w - e * clamp(dot(w, e) / dot(e, e), 0.0, 1.0)));
      // ¿Cuántas veces corta el borde un rayo hacia el lado macizo?
      float den = cross2(uFar, e);
      float r = cross2(a - p, e) / den, s = cross2(a - p, uFar) / den;
      if (r > 0.0 && s >= 0.0 && s < 1.0) odd = 1.0 - odd;
      // Canto: a qué profundidad está este punto, siguiendo la visual hasta la arista de la cara.
      vec2 d = p - uEye;
      den = cross2(d, e);
      float g = cross2(a - uEye, e) / den, u = cross2(a - uEye, d) / den;
      float depth = 1.0 / g;
      if (g > 0.0 && u >= 0.0 && u <= 1.0 && depth <= (near * uPx < 1.5 ? 1.03 : 1.0) && depth > k) {
        k = depth; // algo por delante de la cara: el suavizado de la arista no deja ver el fondo
        along = from + u * len; reach = length(d) * g;
        down = 0.5 + 0.5 * abs(e.x) / len;
      }
      from += len;
    }
    float face = clamp(0.5 + (odd > 0.5 ? -near : near) * uPx, 0.0, 1.0);
    float side = clamp((k - uBack) * reach * uPx + 0.5, 0.0, 1.0);

    vec2 q = (p - uShift) / 105.0;
    float dist = near / 105.0;
    float smoke = smoothstep(0.25, 0.8, rough(q * 5.0));
    float glow = exp(-dist / 0.03) * 0.42 + exp(-dist / 0.42) * 0.14 * smoke + exp(-dist / 0.9) * 0.035;
    vec3 front = vec3(0.0196) + glow * vec3(1.0, 0.94, 0.86);

    vec2 z = vec2(along / 105.0, clamp((1.0 - k) / (1.0 - uBack), 0.0, 1.0));
    float grit = rough(vec2(z.x * 3.2, z.y * 5.1));
    float vein = smoothstep(0.42, 0.5, noise(vec2(z.x * 1.7 + z.y * 1.35, z.y * 2.25 - z.x * 0.4)));
    float v = mix(0.13, 0.8, pow(z.y, 0.8)) * (0.82 + 0.18 * down) * (0.72 + 0.42 * grit) * (0.93 + 0.07 * vein);
    vec3 edge = uTone * min(v, 0.93) * vec3(1.0, 0.975, 0.945);

    float alpha = max(face, side);
    vec3 col = mix(edge, front, face) + (hash(gl_FragCoord.xy) - 0.5) / 255.0;
    gl_FragColor = vec4(col * alpha, alpha);
  }`;

const drawings = new Map<HTMLElement, () => void>();

/** Lo que el ratón aparta el ojo (px), como en three/room.ts: hasta 0,7 × 0,4 unidades, con 5,98 en el alto de la ventana.
 * De lado, algo menos que allí: el formulario está pegado al corte. */
const eye = [0, 0];
const mouse = [0, 0];
const VIEW = 5.984;
/** Fracción de ese movimiento que se nota en la cara del muro, por estar detrás del plano de la página (FRONT y DIST allí). */
const NEAR = 1.7 / 13.7;
let whole = false;
/** Entrando desde «El proceso» está quieta, para casar con el muro de esa sección; ya encajada, sigue al ratón del todo. */
const follow = () => {
  if (whole || !contact) return 1;
  const t = Math.min(1, Math.max(0, 1 - contact.getBoundingClientRect().top / (innerHeight * 0.4)));
  return t * t * (3 - 2 * t);
};

function start(host: HTMLElement) {
  const view = host.querySelector('canvas')!;
  const gl = view.getContext('webgl', { alpha: true, antialias: false, depth: false, premultipliedAlpha: true });
  if (!gl) return;
  const program = gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, FRAG]] as const) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  gl.bindAttribLocation(program, 0, 'a');
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return;
  gl.useProgram(program);
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const u = (name: string) => gl.getUniformLocation(program, name);
  const at = { res: u('uRes'), cut: u('uCut'), eye: u('uEye'), px: u('uPx'), back: u('uBack'), far: u('uFar'), shift: u('uShift'), tone: u('uTone') };

  host.classList.add('has-stone');
  view.addEventListener('webglcontextlost', () => {
    drawings.delete(host);
    host.classList.remove('has-stone');
  });

  const draw = () => {
    const [w, h] = [view.offsetWidth, view.offsetHeight];
    if (!w || !h) return;
    const px = Math.min(devicePixelRatio, 2);
    const [bw, bh] = [Math.round(w * px), Math.round(h * px)];
    if (view.width !== bw || view.height !== bh) [view.width, view.height] = [bw, bh];
    // El corte lo define el CSS (`--cut`): cuatro puntos en % de esta caja.
    const n = getComputedStyle(host).getPropertyValue('--cut').match(/-?[\d.]+/g)!.map(Number);
    const cut = [0, 1, 2, 3].map((i) => [(n[i * 2] / 100) * w, (n[i * 2 + 1] / 100) * h]);
    // Los extremos se prolongan para que no se vea dónde acaban.
    const beyond = (a: number[], b: number[]) => [a[0] + (a[0] - b[0]) * 0.6, a[1] + (a[1] - b[1]) * 0.6];
    const [first, last] = [beyond(cut[0], cut[1]), beyond(cut[3], cut[2])];
    [cut[0], cut[3]] = [first, last];
    // Al moverse el ojo, la cara se desplaza un poco y su canto se ve más o menos.
    const [ex, ey] = host === wall ? eye.map((v) => v * follow()) : [0, 0];
    const shift = [ex * NEAR, ey * NEAR];
    for (const c of cut) for (const k of [0, 1]) c[k] += shift[k];
    gl.viewport(0, 0, bw, bh);
    gl.uniform2f(at.res, bw, bh);
    gl.uniform2fv(at.cut, new Float32Array(cut.flat()));
    // La del pie es maciza hacia abajo y se ve desde arriba.
    const floor = 'floor' in host.dataset;
    if (floor) gl.uniform2f(at.eye, w * 0.5, h * -1.4);
    else if (split.matches) gl.uniform2f(at.eye, w * 0.82 + ex, h * 0.5 + ey);
    else gl.uniform2f(at.eye, w * 0.5 + ex, h * 1.6 + ey);
    gl.uniform2f(at.shift, shift[0], shift[1]);
    gl.uniform2f(at.far, split.matches ? -1 : 0.0001, split.matches ? 0.0001 : floor ? 1 : -1);
    gl.uniform1f(at.back, split.matches ? 0.93 : 0.977);
    gl.uniform1f(at.tone, split.matches ? 1 : 0.62);
    gl.uniform1f(at.px, px);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  drawings.set(host, draw);
  new ResizeObserver(() => drawings.get(host)?.()).observe(view);
}

document.querySelectorAll<HTMLElement>('[data-wall]').forEach(start);

/** La piedra de Contacto recién dibujada, para su foto (scripts/travel.ts): el lienzo no la conserva, hay que copiarla en la misma tarea. */
export function stoneCanvas() {
  const draw = wall && drawings.get(wall);
  if (!draw) return;
  // Si aún no está a la vista, como quedará al llegar.
  whole = contact!.getBoundingClientRect().top >= innerHeight || contact!.getBoundingClientRect().bottom <= 0;
  draw();
  whole = false;
  return wall.querySelector('canvas')!;
}

// En vertical entra desde arriba, atado al scroll; el texto, blanco, espera a tener el muro detrás. En ancho llega ya
// puesto: es la continuación del de «El proceso».
if (wall && contact && document.documentElement.classList.contains('motion')) {
  let was = -1;
  const place = () => {
    const c = split.matches ? 1 : Math.min(1, Math.max(0, 1 - contact.getBoundingClientRect().top / innerHeight));
    if (c === was) return;
    was = c;
    wall.style.transform = c === 1 ? '' : `translateY(${-(1 - c) * 110}%)`;
    if (copy) copy.style.opacity = c === 1 ? '' : String(Math.max(0, (c - 0.7) / 0.3));
  };
  addEventListener('scroll', place, { passive: true });
  addEventListener('resize', place);
  place();
}

// La piedra sigue al ratón. Solo se dibuja mientras se mueve y Contacto (o el pie, que se apoya en ella) está a la vista.
if (wall && contact && drawings.has(wall) && document.documentElement.classList.contains('motion')) {
  let running = 0;
  let last = 0;
  let seen = false;
  let drawn = '';
  const goal = () => [mouse[0] * 0.7, mouse[1] * 0.4].map((v) => (v * innerHeight) / VIEW);
  const tick = (now: number) => {
    const dt = Math.min(0.25, (now - last) / 1000);
    last = now;
    const to = goal();
    let far = 0;
    for (const k of [0, 1]) {
      eye[k] += (to[k] - eye[k]) * (1 - Math.exp(-3 * dt));
      far = Math.max(far, Math.abs(to[k] - eye[k]));
    }
    const state = eye.map((v) => (v * follow()).toFixed(1)).join();
    if (state !== drawn) drawings.get(wall)?.();
    drawn = state;
    running = seen && far > 0.3 ? requestAnimationFrame(tick) : 0;
  };
  const wake = () => {
    if (running || !seen) return;
    last = performance.now();
    running = requestAnimationFrame(tick);
  };
  addEventListener(
    'pointermove',
    (e) => {
      if (e.pointerType !== 'mouse') return;
      mouse[0] = (e.clientX / innerWidth) * 2 - 1;
      mouse[1] = (e.clientY / innerHeight) * 2 - 1;
      if (seen) wake();
      else [eye[0], eye[1]] = goal();
    },
    { passive: true },
  );
  addEventListener('scroll', wake, { passive: true });
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    wake();
  }).observe(wall);
}
