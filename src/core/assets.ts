/** Ruta de un recurso de /public/assets respetando BASE_PATH. */
export const asset = (path: string) => `${import.meta.env.BASE_URL}assets/${path}`;

export async function fetchBytes(path: string): Promise<Uint8Array> {
  const r = await fetch(asset(path));
  if (!r.ok) throw new Error(`No se pudo cargar ${path}: ${r.status}`);
  return new Uint8Array(await r.arrayBuffer());
}
