/** Parámetros de URL para depuración y verificación automática. */
const q = new URLSearchParams(location.search);
const num = (k: string) => (q.has(k) && q.get(k) !== '' && !Number.isNaN(Number(q.get(k))) ? Number(q.get(k)) : null);

export const params = {
  /** ?p=0.31 congela el progreso en ese punto (capturas deterministas). */
  p: num('p'),
  /** ?t=12 congela el reloj del viento en ese segundo. */
  t: num('t'),
  /** ?quality=high|medium|low fuerza el nivel de calidad. */
  quality: q.get('quality') as 'high' | 'medium' | 'low' | null,
  /** ?webgl fuerza el backend WebGL 2. */
  webgl: q.has('webgl'),
  /** ?static fuerza la versión estática (equivale a prefers-reduced-motion). */
  static: q.has('static'),
  /** ?noenter quita la portada de carga sin fundido (verificación automática). */
  noenter: q.has('noenter') || num('p') !== null || q.has('manual'),
  /** ?nohud oculta la interfaz para capturar solo el paisaje. */
  nohud: q.has('nohud'),
  /** ?view=cloud|depth|... vistas de depuración del compositor. */
  view: q.get('view'),
  /** ?cam=x,y,z,tx,ty,tz cámara libre para revisar el modelo. */
  cam: q.get('cam')?.split(',').map(Number) ?? null,
  /** ?manual no arranca el bucle: los frames se avanzan con __espiral.step(n) (verificación con la ventana oculta). */
  manual: q.has('manual'),
  /** ?rock=0 fuerza la roca a una sola escala; ?aniso=n fija la anisotropía de sus texturas; ?ss=n fija el supersampling (perfilado). */
  rock: num('rock'),
  aniso: num('aniso'),
  ss: num('ss'),
  /** ?pixels=8.3 fija el tope de píxeles renderizados en millones (8,3 = 4K nativo; solo para GPU potentes). */
  pixels: num('pixels'),
  /** ?bake=2048|4096 fija el lado de las texturas horneadas del material. */
  bake: num('bake'),
  /** ?stub=noise sustituye el ruido procedural del material por constantes (perfilado). */
  stub: q.get('stub'),
  /** ?prepass=0 desactiva el pase previo de profundidad de la montaña. */
  prepass: num('prepass'),
  /** ?lite=0 dibuja la escena completa también bajo los tramos prerrenderizados (para comparar). */
  lite: num('lite'),
  /** ?noclouds apaga las tres capas de nubes para revisar la montaña sola. */
  noclouds: q.has('noclouds'),
  /** Aspecto. Por defecto, luz natural con el cielo cubierto: sol físico (color y fuerza según su altura), pero cielo,
   *  luz ambiente y bruma sin azul; la imagen queda en blanco (nieve y nubes) y oscuro (roca).
   *  ?look=arctic: cielo blanco, luz neutra e imagen monocroma (Arctic White).
   *  ?look=blue: cielo físico azul y etalonaje naturalista (la variante natural anterior). */
  arctic: q.get('look') === 'arctic',
  overcast: q.get('look') !== 'arctic' && q.get('look') !== 'blue',
  /** ?prerender=0 quita la secuencia prerrenderizada de la cima: todo el recorrido en tiempo real. */
  prerender: q.get('prerender') !== '0',
  debug: location.hash.includes('debug'),
};
