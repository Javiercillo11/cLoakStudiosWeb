/**
 * Matemática pura del viaje: todo sale de un único progreso p ∈ [0,1).
 * Sin dependencias (ni three ni DOM) para poder probarlo con node:test y
 * compartirlo entre cámara, luz, telemetría y HUD.
 */

export const TURNS = 3;
export const SUMMIT_ALTITUDE = 3000; // altitud de la cámara en p = 0 (m sobre el valle)
/** Latitud y longitud ficticias del eje de la montaña (macizo alpino inventado). */
export const MOUNTAIN_LAT = 46.0412;
export const MOUNTAIN_LON = 7.6128;

/**
 * Orientación del mundo: el norte geográfico está girado respecto al eje −z de la escena.
 * Así la espiral pasa por la cara sur a mediodía (luz dura sobre la roca) y mira al sol al alba (contraluz).
 */
export const NORTH_OFFSET_DEG = 97;
const NORTH_COS = Math.cos((NORTH_OFFSET_DEG * Math.PI) / 180), NORTH_SIN = Math.sin((NORTH_OFFSET_DEG * Math.PI) / 180);
/** De coordenadas geográficas (x = este, z = sur) a coordenadas de escena. Escribe en `out` = [x, z]. */
export function geoToWorld(east: number, south: number, out: [number, number] = [0, 0]): [number, number] {
  out[0] = east * NORTH_COS - south * NORTH_SIN; out[1] = east * NORTH_SIN + south * NORTH_COS;
  return out;
}
/** De coordenadas de escena a geográficas (x = este, z = sur). */
export function worldToGeo(x: number, z: number, out: [number, number] = [0, 0]): [number, number] {
  out[0] = x * NORTH_COS + z * NORTH_SIN; out[1] = -x * NORTH_SIN + z * NORTH_COS;
  return out;
}

export const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
export const smoothstep = (a: number, b: number, v: number) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const wrap01 = (p: number) => p - Math.floor(p);

/** Interpolación cúbica monótona (Fritsch-Carlson) por puntos (x creciente). */
export function monotone(xs: readonly number[], ys: readonly number[]) {
  const n = xs.length;
  const d: number[] = [], m: number[] = new Array(n);
  for (let i = 0; i < n - 1; i++) d.push((ys[i + 1] - ys[i]) / (xs[i + 1] - xs[i]));
  m[0] = d[0]; m[n - 1] = d[n - 2];
  for (let i = 1; i < n - 1; i++) m[i] = d[i - 1] * d[i] <= 0 ? 0 : (d[i - 1] + d[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (d[i] === 0) { m[i] = 0; m[i + 1] = 0; continue; }
    const a = m[i] / d[i], b = m[i + 1] / d[i], s = a * a + b * b;
    if (s > 9) { const t = 3 / Math.sqrt(s); m[i] = t * a * d[i]; m[i + 1] = t * b * d[i]; }
  }
  return (x: number) => {
    if (x <= xs[0]) return ys[0];
    if (x >= xs[n - 1]) return ys[n - 1];
    let i = 0;
    while (x > xs[i + 1]) i++;
    const h = xs[i + 1] - xs[i], t = (x - xs[i]) / h, t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[i] + (t3 - 2 * t2 + t) * h * m[i] + (-2 * t3 + 3 * t2) * ys[i + 1] + (t3 - t2) * h * m[i + 1];
  };
}

/** Interpolación lineal por tramos de claves [p, valor]. */
export function keyed(keys: readonly (readonly [number, number])[]) {
  return (p: number) => {
    if (p <= keys[0][0]) return keys[0][1];
    for (let i = 1; i < keys.length; i++) {
      if (p <= keys[i][0]) {
        const [p0, v0] = keys[i - 1], [p1, v1] = keys[i];
        return lerp(v0, v1, (p - p0) / (p1 - p0));
      }
    }
    return keys[keys.length - 1][1];
  };
}

// ── Altitud ──────────────────────────────────────────────────────────────────
// Actos: I 3.000–2.600 m (0–20 %), II mar de nubes y bajo su techo 2.600–1.800 (20–40 %), III laderas 1.800–600 (40–80 %), IV 600–0 (80–100 %).
// Más lenta arriba para contemplar, más rápida en las laderas.
// El recorrido es el de main salvo en el mar de nubes, que se atraviesa de verdad (tramo 1 → 2 del prerrender):
// mismos niveles que en Blender (tools/prerender/scene.py) y en la web (src/world/Clouds.ts): techo ≈ 2.250 m (con
// torres hasta ≈ 2.550), base 2.060 m. La cámara entra hacia el 23,5 % y sale por la base hacia el 25,7 %; después
// va bajo el techo, algo más baja que en main (para no rozarlo), y se reúne con main hacia el 55 %, cuando el mar ya
// se ha abierto. Altitudes sobre el valle (la escena está ≈ 49 m más arriba).
const altitudeCurve = monotone(
  [0, 0.08, 0.2, 0.215, 0.235, 0.26, 0.29, 0.35, 0.4, 0.45, 0.5, 0.55, 0.6, 0.7, 0.8, 0.92, 1],
  [3000, 2900, 2600, 2560, 2380, 1960, 1870, 1850, 1830, 1770, 1660, 1539, 1357, 976, 600, 150, 0],
);
export const altitude = (p: number) => altitudeCurve(wrap01(p));

// ── Espiral ──────────────────────────────────────────────────────────────────
/** Ángulo de la hélice en radianes: tres vueltas, sentido antihorario, siempre igual. */
export const spiralAngle = (p: number) => TURNS * 2 * Math.PI * p;
/** Rumbo de brújula de la cámara en grados [0,360). */
export const heading = (p: number) => ((spiralAngle(wrap01(p)) * 180) / Math.PI) % 360;

// ── Planos y estaciones ──────────────────────────────────────────────────────
export interface Shot { id: number; name: string; from: number; to: number }
export const CONTACT_PROMPT = '¿Hablamos?';
export const SHOTS: readonly Shot[] = [
  { id: 1, name: 'Nubes altas', from: 0, to: 0.08 },
  { id: 2, name: 'Cumbre', from: 0.08, to: 0.2 },
  { id: 3, name: 'Mar de nubes', from: 0.2, to: 0.4 },
  { id: 4, name: 'Ladera rocosa', from: 0.4, to: 0.55 },
  { id: 5, name: 'Cresta', from: 0.55, to: 0.68 },
  { id: 6, name: 'Bosque y río', from: 0.68, to: 0.8 },
  { id: 7, name: 'Valle', from: 0.8, to: 0.92 },
  { id: 8, name: 'Niebla', from: 0.92, to: 1 },
];
export const shotAt = (p: number) => { const q = wrap01(p); return SHOTS.find((s) => q >= s.from && q < s.to) ?? SHOTS[SHOTS.length - 1]; };

export interface Station { shot: number; from: number; to: number; phrase: string; service: string }
export const STATIONS: readonly Station[] = [
  { shot: 2, from: 0.08, to: 0.2, phrase: 'Primero, encontrar el rumbo.', service: 'Estrategia y dirección' },
  { shot: 3, from: 0.2, to: 0.4, phrase: 'Después, imaginar lo imposible.', service: 'Diseño UX/UI' },
  { shot: 4, from: 0.4, to: 0.55, phrase: 'Cada paso cuenta. Cada línea también.', service: 'Desarrollo a medida' },
  { shot: 5, from: 0.55, to: 0.68, phrase: 'No diseñamos páginas. Diseñamos territorios.', service: 'Experiencias inmersivas 3D' },
  { shot: 6, from: 0.68, to: 0.8, phrase: 'Llegar lejos también exige precisión.', service: 'Rendimiento, SEO y accesibilidad' },
  { shot: 7, from: 0.8, to: 0.92, phrase: 'Las mejores expediciones no terminan aquí.', service: 'Mantenimiento y soporte' },
];

/**
 * Presencia de la estación en p: 0 fuera, 1 dentro, con entrada y salida suaves.
 * `reveal` es la fracción de letras visibles (aparición letra a letra ligada a p).
 */
export function stationState(p: number) {
  const q = wrap01(p);
  for (let i = 0; i < STATIONS.length; i++) {
    const s = STATIONS[i];
    const span = s.to - s.from;
    const a = s.from + span * 0.12, b = s.to - span * 0.1;
    if (q >= a && q <= s.to) {
      const reveal = clamp((q - a) / (span * 0.22));
      const fade = 1 - smoothstep(b, s.to, q);
      // giro hacia el horizonte para dar aire al texto, máximo en el centro de la estación
      const air = smoothstep(a, a + span * 0.25, q) * (1 - smoothstep(b - span * 0.15, s.to, q));
      return { index: i, station: s, reveal, opacity: fade, air };
    }
  }
  return { index: -1, station: null, reveal: 0, opacity: 0, air: 0 };
}

// ── Día ──────────────────────────────────────────────────────────────────────
// El descenso ocurre siempre de día: de la mañana en la cumbre a la tarde en el valle. No hay noche.
// El reloj cierra la vuelta dentro de la niebla del bucle, donde no se ve nada más que blanco.
const hourCurve = monotone([0, 0.2, 0.4, 0.475, 0.68, 0.8, 0.92, 1], [8, 9.3, 11.4, 12.6, 15.2, 16.6, 17.5, 32]);
/** Hora local decimal en [0,24). */
export const localHour = (p: number) => hourCurve(wrap01(p)) % 24;
export function formatHour(h: number) {
  const m = Math.round(h * 60); // redondeo al minuto: la hora no parpadea al cerrar el bucle
  return `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}

// Elevación del sol en grados: sube hasta el mediodía (44° en el equinoccio a 46° N) y baja por la tarde sin
// llegar a ponerse. p = 0 y p = 1 coinciden, así la luz es continua en el bucle.
const sunElevationCurve = monotoneLoop([[0, 14], [0.2, 22], [0.4, 36], [0.475, 44], [0.6, 37], [0.8, 24], [0.92, 17], [1, 14]]);
// Azimut (grados, 0 = norte, horario). El giro que devuelve el sol a la mañana ocurre dentro de la niebla.
const sunAzimuthCurve = keyed([[0, 112], [0.2, 126], [0.4, 152], [0.475, 180], [0.615, 228], [0.8, 250], [0.92, 258], [1, 472]]);

function monotoneLoop(keys: readonly (readonly [number, number])[]) {
  return monotone(keys.map((k) => k[0]), keys.map((k) => k[1]));
}
export const sunElevation = (p: number) => sunElevationCurve(wrap01(p));
export const sunAzimuth = (p: number) => sunAzimuthCurve(wrap01(p)) % 360;

/** 0 de noche, 1 de día. En este viaje siempre vale 1: el sol no se pone. */
export const daylight = (p: number) => smoothstep(-6, 4, sunElevation(p));

// ── Cielo ────────────────────────────────────────────────────────────────────
/**
 * Paso (p) del cielo cubierto de la cima al de main: dentro del blanco del mar de nubes (cloudWhite), justo donde se
 * cambia de la cima (render con su cielo) a la ladera (render sin cielo, que lo pone la escena como en el valle y el fondo).
 */
export const SKY_CLEAR: readonly [number, number] = [0.245, 0.252];
/**
 * Cielo de main (0–1) con el aspecto cubierto por defecto: en la ladera, el valle y el fondo, el de Arctic White (cielo blanco,
 * luz neutra, imagen monocroma y nubes altas sueltas). Vuelve a cubierto dentro de la niebla del bucle.
 */
export function clearSky(p: number) {
  const q = wrap01(p);
  if (q < SKY_CLEAR[1]) return smoothstep(SKY_CLEAR[0], SKY_CLEAR[1], q);
  return 1 - smoothstep(0.972, 0.99, q);
}

// ── Formulario de contacto ───────────────────────────────────────────────────
/**
 * Al abrir el formulario el recorrido va primero a FORM_P (centro de la estación de contacto, donde está el botón)
 * y desde ahí la cámara se retira a una panorámica de la montaña. Siempre la misma: así está prerrenderizada.
 */
export const FORM_P = 0.875;
/** Giro a la derecha de la panorámica en pantallas anchas (rad): la montaña al tercio izquierdo, el panel a la derecha. */
export const FORM_TURN = 0.17;
/** Ventana ancha (px) a partir de la que la panorámica gira: con menos, el panel va encima y la montaña al centro. */
export const FORM_WIDE = 760;
/**
 * Panorámica del formulario a t (0–1): desde la pose del recorrido, más lejos y más alta, con un cuarto de giro suave
 * alrededor de la montaña. Sin el giro de FORM_TURN (lo pone quien dibuja). Escribe en `out`.
 */
export function formPose(
  pose: { x: number; y: number; z: number; tx: number; ty: number; tz: number },
  t: number,
  out: { x: number; y: number; z: number; tx: number; ty: number; tz: number },
) {
  const ang = Math.atan2(pose.z, pose.x) + 0.4 * t, R = 6900, Y = 1650;
  out.x = pose.x + (Math.cos(ang) * R - pose.x) * t;
  out.y = pose.y + (Y - pose.y) * t;
  out.z = pose.z + (Math.sin(ang) * R - pose.z) * t;
  out.tx = pose.tx * (1 - t);
  out.ty = pose.ty + (1350 - pose.ty) * t;
  out.tz = pose.tz * (1 - t);
  return out;
}

/**
 * Tramos prerrenderizados en Blender (tools/prerender, public/assets/<tramo>): cada uno empieza y acaba con la
 * cámara dentro de una nube, donde se cambia al siguiente sin que se note. El último acaba en la niebla del bucle.
 */
export const CHUNKS = [
  { id: 'cima', from: 0.022, to: 0.25 },
  // la ladera y el valle son un mismo render continuo partido en dos: entre ellos no hay nube, el cambio no se ve
  { id: 'ladera', from: 0.25, to: 0.5 },
  { id: 'valle', from: 0.5, to: 0.78 },
  // del banco de niebla del valle al fondo del valle; acaba dentro de la niebla del bucle, que vuelve a la cima
  { id: 'fondo', from: 0.78, to: 0.97 },
] as const;

/**
 * Dentro de las nubes que se atraviesan entre tramos: blanco de nube (0–1). En el render, dentro de la capa la luz
 * cae a un gris oscuro (la nube es muy gruesa); a la vista, dentro de una nube todo es blanco. Sube cuando la cámara
 * ya está metida en la capa y baja al salir. Alturas de la cámara en la escena:
 *   mar de nubes: entra ≈ 2.430 m (0,237), sale por la base de 2.060 m (0,257)
 * El cambio de valle a fondo (0,78) no necesita nube: los dos tramos tienen allí la misma cámara y sin cielo
 * propio, así que es un corte limpio.
 */
export function cloudWhite(p: number) {
  const q = wrap01(p);
  if (q >= 0.237 && q < 0.26) return q < 0.245 ? smoothstep(0.237, 0.245, q) : q < 0.252 ? 1 : 1 - smoothstep(0.252, 0.26, q);
  return 0;
}

/** Niebla del bucle: sube en 92–100 % y baja en 0–5 %. En p = 0 y p = 1 vale 1. */
export function loopFog(p: number) {
  const q = wrap01(p);
  if (q >= 0.92) return smoothstep(0.92, 0.972, q);
  if (q <= 0.05) return 1 - smoothstep(0.012, 0.05, q);
  return 0;
}

let withTramos = false;
/** Con tramos prerrenderizados, la salida de la última nube a la escena en tiempo real también es blanca. */
export const setTramos = (on: boolean) => { withTramos = on; };
/**
 * Niebla total: la del bucle y, con tramos prerrenderizados, el blanco de las nubes que se atraviesan.
 * En p = 0 y p = 1 vale 1: imagen cubierta por niebla del mismo color.
 */
export function fogOverride(p: number) {
  return withTramos ? Math.max(loopFog(p), cloudWhite(p)) : loopFog(p);
}

/**
 * Logo del estudio en el centro de la niebla del bucle: aparece al llegar abajo, con la pantalla cubierta de
 * nubes blancas, y se desvanece al seguir bajando ya desde la cumbre. Vale 1 en p = 0 y p = 1.
 */
export function loopLogo(p: number) {
  const q = wrap01(p);
  if (q >= 0.9) return smoothstep(0.957, 0.986, q);
  if (q <= 0.06) return 1 - smoothstep(0.003, 0.022, q);
  return 0;
}
