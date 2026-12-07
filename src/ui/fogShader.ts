/** Ruido de la niebla (GLSL ES 3.0), compartido por la bienvenida (Mist.svelte) y el velo de «Descubre más» (Veil.svelte). */
export const NOISE = `  // ruido de gradiente con hash entero: sin los pliegues rectos del ruido de valor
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
  }`;
