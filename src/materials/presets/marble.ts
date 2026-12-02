/**
 * Preset: mármol negro (plan §4.2, §13.5). Material de lanzamiento.
 * Valores iniciales; se ajustan bajo el HDRI de estudio aprobado.
 */
export const marble = {
  name: 'Mármol negro',
  baseDark: [0.010, 0.010, 0.011] as [number, number, number],
  baseGraphite: [0.034, 0.034, 0.037] as [number, number, number],
  gold: [0.78, 0.55, 0.27] as [number, number, number], // oro cálido, sin amarillo saturado
  polishedRoughness: 0.1, // rango 0.08–0.22
  rawRoughness: 0.72, // rango 0.55–0.85
  innerRoughness: 0.82, // caras interiores 0.65–0.9
  goldRoughness: 0.26, // 0.18–0.35
  veinScale: 0.9,
  veinWidth: 0.028,
  crackColor: [1.0, 0.52, 0.16] as [number, number, number],
  crackIntensity: 7,
};
export type StonePreset = typeof marble;
