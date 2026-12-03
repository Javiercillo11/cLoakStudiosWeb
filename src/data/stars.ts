/**
 * Cielo nocturno con posiciones reales: estrellas brillantes (ascensión recta en horas, declinación en grados,
 * magnitud) y constelaciones visibles desde 46° N. Las coordenadas son J2000 redondeadas a ~0,1°.
 */
export interface Star { ra: number; dec: number; mag: number; con: string }

const S = (con: string, ra: number, dec: number, mag: number): Star => ({ ra, dec, mag, con });
export const STARS: readonly Star[] = [
  // Orión
  S('Orión', 5.919, 7.41, 0.5), S('Orión', 5.242, -8.2, 0.13), S('Orión', 5.419, 6.35, 1.64), S('Orión', 5.796, -9.67, 2.06),
  S('Orión', 5.533, -0.3, 2.23), S('Orión', 5.604, -1.2, 1.7), S('Orión', 5.679, -1.94, 1.77), S('Orión', 5.586, 9.93, 3.4),
  // Tauro
  S('Tauro', 4.599, 16.51, 0.85), S('Tauro', 5.438, 28.61, 1.65), S('Tauro', 3.791, 24.1, 2.87), S('Tauro', 5.627, 21.14, 3.0), S('Tauro', 4.477, 19.18, 3.53),
  // Géminis
  S('Géminis', 7.755, 28.03, 1.14), S('Géminis', 7.577, 31.89, 1.58), S('Géminis', 6.629, 16.4, 1.93), S('Géminis', 6.383, 22.51, 2.88), S('Géminis', 6.732, 25.13, 3.0),
  // Auriga
  S('Auriga', 5.278, 46.0, 0.08), S('Auriga', 5.992, 44.95, 1.9), S('Auriga', 5.995, 37.21, 2.62), S('Auriga', 4.95, 33.17, 2.69), S('Auriga', 5.033, 43.82, 2.99),
  // Can Mayor y Can Menor
  S('Can Mayor', 6.752, -16.72, -1.46), S('Can Mayor', 6.977, -28.97, 1.5), S('Can Mayor', 7.14, -26.39, 1.84), S('Can Mayor', 6.378, -17.96, 1.98),
  S('Can Menor', 7.655, 5.22, 0.34), S('Can Menor', 7.453, 8.29, 2.9),
  // Perseo
  S('Perseo', 3.405, 49.86, 1.8), S('Perseo', 3.136, 40.96, 2.12), S('Perseo', 3.715, 47.79, 3.0), S('Perseo', 3.964, 40.01, 2.9), S('Perseo', 3.08, 53.51, 2.9),
  // Casiopea
  S('Casiopea', 0.675, 56.54, 2.24), S('Casiopea', 0.153, 59.15, 2.27), S('Casiopea', 0.945, 60.72, 2.47), S('Casiopea', 1.43, 60.24, 2.68), S('Casiopea', 1.907, 63.67, 3.37),
  // Andrómeda y Pegaso
  S('Andrómeda', 0.14, 29.09, 2.06), S('Andrómeda', 1.162, 35.62, 2.05), S('Andrómeda', 2.065, 42.33, 2.1), S('Andrómeda', 0.655, 30.86, 3.27),
  S('Pegaso', 23.079, 15.21, 2.49), S('Pegaso', 23.063, 28.08, 2.42), S('Pegaso', 0.221, 15.18, 2.83), S('Pegaso', 21.736, 9.88, 2.39),
  // Aries y Cetus
  S('Aries', 2.12, 23.46, 2.0), S('Aries', 1.911, 20.81, 2.64),
  S('Cetus', 3.038, 4.09, 2.53), S('Cetus', 0.727, -17.99, 2.04), S('Cetus', 2.322, -2.98, 3.0),
  // Osa Mayor
  S('Osa Mayor', 11.062, 61.75, 1.79), S('Osa Mayor', 11.031, 56.38, 2.37), S('Osa Mayor', 11.897, 53.69, 2.44), S('Osa Mayor', 12.257, 57.03, 3.31),
  S('Osa Mayor', 12.9, 55.96, 1.77), S('Osa Mayor', 13.399, 54.93, 2.27), S('Osa Mayor', 13.792, 49.31, 1.86),
  // Osa Menor
  S('Osa Menor', 2.53, 89.26, 1.98), S('Osa Menor', 14.845, 74.16, 2.08), S('Osa Menor', 15.345, 71.83, 3.05),
  // Dragón y Cefeo
  S('Dragón', 17.943, 51.49, 2.23), S('Dragón', 17.507, 52.3, 2.79), S('Dragón', 16.4, 61.51, 2.74), S('Dragón', 19.209, 67.66, 3.07),
  S('Cefeo', 21.31, 62.59, 2.44), S('Cefeo', 21.478, 70.56, 3.23), S('Cefeo', 23.656, 77.63, 3.21),
  // Cisne, Lira y Águila
  S('Cisne', 20.69, 45.28, 1.25), S('Cisne', 20.371, 40.26, 2.2), S('Cisne', 19.512, 27.96, 3.08), S('Cisne', 20.77, 33.97, 2.46), S('Cisne', 19.75, 45.13, 2.87),
  S('Lira', 18.616, 38.78, 0.03), S('Lira', 18.982, 32.69, 3.24), S('Lira', 18.835, 33.36, 3.45),
  S('Águila', 19.846, 8.87, 0.77), S('Águila', 19.771, 10.61, 2.72), S('Águila', 19.09, 13.86, 2.99),
  // Leo, Boyero, Corona, Virgo, Hidra, Eridano, Liebre
  S('Leo', 10.139, 11.97, 1.35), S('Leo', 11.818, 14.57, 2.14), S('Leo', 10.333, 19.84, 2.08), S('Leo', 11.235, 20.52, 2.56),
  S('Boyero', 14.261, 19.18, -0.05), S('Boyero', 14.749, 27.07, 2.37), S('Boyero', 13.911, 18.4, 2.68),
  S('Corona Boreal', 15.578, 26.71, 2.23), S('Virgo', 13.42, -11.16, 0.97), S('Hidra', 9.46, -8.66, 1.98),
  S('Eridano', 3.967, -13.51, 2.95), S('Eridano', 5.131, -5.09, 2.79), S('Liebre', 5.545, -17.82, 2.58), S('Liebre', 5.471, -20.76, 2.84),
  S('Triángulo', 2.159, 34.99, 3.0), S('Lince', 9.351, 34.39, 3.13), S('Piscis', 1.525, 15.35, 3.62),
];

const DEG = Math.PI / 180;

/** Tiempo sidéreo local (horas) para el día del viaje. Fecha fija: 21 de marzo (equinoccio); hora local = UT + 1. */
export function localSiderealTime(localHour: number, longitudeDeg: number) {
  const GMST0 = 11.93; // TSMG a 0 h UT del 21 de marzo
  const ut = localHour - 1;
  return (((GMST0 + 1.00273791 * ut + longitudeDeg / 15) % 24) + 24) % 24;
}

/**
 * Dirección de mundo (x este, y arriba, z sur) de un punto de la esfera celeste.
 * @returns [x, y, z] unitario; y es el seno de la altura sobre el horizonte.
 */
export function equatorialToWorld(raHours: number, decDeg: number, lstHours: number, latDeg: number): [number, number, number] {
  const H = (lstHours - raHours) * 15 * DEG, d = decDeg * DEG, lat = latDeg * DEG;
  const sinAlt = Math.sin(d) * Math.sin(lat) + Math.cos(d) * Math.cos(lat) * Math.cos(H);
  // componentes en el horizonte: norte y este
  const north = Math.sin(d) * Math.cos(lat) - Math.cos(d) * Math.sin(lat) * Math.cos(H);
  const east = -Math.cos(d) * Math.sin(H);
  return [east, sinAlt, -north];
}

/** Matriz 3×3 (por filas) que lleva coordenadas ecuatoriales cartesianas a mundo: rota toda la esfera de una vez. */
export function celestialMatrix(lstHours: number, latDeg: number): number[] {
  // columnas: imagen de los ejes ecuatoriales X (ra 0, dec 0), Y (ra 6 h, dec 0), Z (polo norte)
  const ex = equatorialToWorld(0, 0, lstHours, latDeg), ey = equatorialToWorld(6, 0, lstHours, latDeg), ez = equatorialToWorld(0, 90, lstHours, latDeg);
  return [ex[0], ey[0], ez[0], ex[1], ey[1], ez[1], ex[2], ey[2], ez[2]];
}

/** Vector ecuatorial cartesiano de una estrella. */
export function equatorialVector(raHours: number, decDeg: number): [number, number, number] {
  const a = raHours * 15 * DEG, d = decDeg * DEG;
  return [Math.cos(d) * Math.cos(a), Math.cos(d) * Math.sin(a), Math.sin(d)];
}

/** Constelación más cercana a una dirección de mundo, o null si no hay ninguna a menos de `maxDeg`. */
export function constellationAt(dir: readonly [number, number, number], lstHours: number, latDeg: number, maxDeg = 9) {
  let best: Star | null = null, bestDot = Math.cos(maxDeg * DEG);
  for (const s of STARS) {
    const w = equatorialToWorld(s.ra, s.dec, lstHours, latDeg);
    if (w[1] < 0.02) continue;
    const dot = w[0] * dir[0] + w[1] * dir[1] + w[2] * dir[2];
    if (dot > bestDot) { bestDot = dot; best = s; }
  }
  if (!best) return null;
  const members = STARS.filter((s) => s.con === best!.con);
  return { name: best.con, stars: members.length, brightest: Math.min(...members.map((s) => s.mag)) };
}
