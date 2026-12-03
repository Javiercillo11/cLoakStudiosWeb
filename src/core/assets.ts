/** Ruta de un recurso de /public/assets respetando BASE_PATH. */
export const asset = (path: string) => `${import.meta.env.BASE_URL}assets/${path}`;

/** Reintenta una descarga que falla (corte de red, conexión reiniciada): hasta `tries` intentos, con espera creciente. */
export async function retry<T>(load: () => Promise<T>, tries = 3): Promise<T> {
  for (let i = 1; ; i++) {
    try { return await load(); } catch (e) {
      if (i >= tries) throw e;
      await new Promise((r) => setTimeout(r, 400 * i));
    }
  }
}

export function fetchBytes(path: string): Promise<Uint8Array> {
  return retry(async () => {
    const r = await fetch(asset(path));
    if (!r.ok) throw new Error(`No se pudo cargar ${path}: ${r.status}`);
    return new Uint8Array(await r.arrayBuffer());
  });
}
