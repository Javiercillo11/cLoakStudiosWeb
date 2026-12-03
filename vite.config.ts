import { defineConfig, type Plugin } from 'vite';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { telemetry } from './src/data/Telemetry.ts';
import { CONTACT_PROMPT, STATIONS, SHOTS } from './src/world/journey.ts';

const SITE_URL = (process.env.SITE_URL || 'https://cloakstudios.app').replace(/\/$/, '');
const BASE = process.env.BASE_PATH || '/';
const EMAIL = 'cloakstudiosapp@gmail.com';

const meters = (m: number) => { const v = Math.round(m / 10) * 10; return (v >= 1000 ? `${Math.floor(v / 1000)}.${String(v % 1000).padStart(3, '0')}` : String(v)) + ' m'; };
const dec = (v: number, d = 1) => v.toFixed(d).replace('.', ',').replace('-', '−');

/**
 * HTML real para lectores de pantalla, buscadores y la versión estática: las seis frases, el contacto
 * y la tabla de datos de cada estación. Sale de las mismas funciones que usa la experiencia 3D.
 */
function staticContent(): Plugin {
  return {
    name: 'espiral-static-content',
    // En desarrollo, las páginas legales de /public se sirven también por su carpeta (como hará GitHub Pages).
    configureServer(server) {
      server.middlewares.use((req, _res, next) => {
        if (req.url && /^\/(privacidad|aviso-legal)\/?(\?.*)?$/.test(req.url)) req.url = req.url.replace(/\/?(\?.*)?$/, '/index.html');
        next();
      });
    },
    transformIndexHtml(html) {
      const rows = STATIONS.map((s) => {
        const p = (s.from + s.to) / 2, t = telemetry(p), shot = SHOTS.find((x) => x.id === s.shot)!;
        return `<tr><th scope="row">${shot.name}</th><td>${meters(t.altitude)}</td><td>${t.hourText}</td><td>${dec(t.temperature)} °C</td><td>${Math.round(t.pressure)} hPa</td><td>${Math.round(t.oxygen)} %</td><td>${dec(t.boiling)} °C</td><td>${Math.round(t.humidity)} %</td><td>${Math.round(t.wind)} km/h</td></tr>`;
      }).join('\n            ');
      const phrases = STATIONS.map((s) => `<li><p>${s.phrase}</p><span>${s.service}</span></li>`).join('\n          ');
      const body = `
      <header>
        <p class="brand">cLoak <span>Studios</span></p>
        <h1>Páginas web a medida</h1>
        <p class="lead">Un proyecto web es un descenso: de la visión de conjunto, en la cumbre, al detalle que se pisa cada día, en el valle. Lo acompañamos entero y, cuando termina, volvemos a empezar.</p>
      </header>
      <section aria-labelledby="st-camino">
        <h2 id="st-camino">El camino</h2>
        <ol class="stations">
          ${phrases}
        </ol>
      </section>
      <section aria-labelledby="st-contacto" class="contact">
        <h2 id="st-contacto">Contacto</h2>
        <p><a href="mailto:${EMAIL}">${EMAIL}</a></p>
        <p>${CONTACT_PROMPT}</p>
        <p><a href="${BASE}privacidad/">Política de privacidad</a> · <a href="${BASE}aviso-legal/">Aviso legal</a></p>
      </section>
      <section aria-labelledby="st-datos">
        <h2 id="st-datos">Datos del descenso</h2>
        <div class="table">
          <table>
            <caption>Valores modelados con rangos típicos de la atmósfera, en el centro de cada estación.</caption>
            <thead><tr><th scope="col">Estación</th><th scope="col">Altitud</th><th scope="col">Hora</th><th scope="col">Temperatura</th><th scope="col">Presión</th><th scope="col">Oxígeno</th><th scope="col">Ebullición</th><th scope="col">Humedad</th><th scope="col">Viento</th></tr></thead>
            <tbody>
            ${rows}
            </tbody>
          </table>
        </div>
      </section>`;
      return html
        .replace('<!--espiral:static-->', body)
        .replaceAll('%SITE_URL%', SITE_URL + BASE.replace(/\/$/, ''))
        .replaceAll('%BASE%', BASE);
    },
  };
}

// BASE_PATH permite servir bajo una subruta (GitHub Pages), igual que el sitio principal.
export default defineConfig({
  base: BASE,
  // PUBLIC_*: claves públicas del formulario (Supabase y Web3Forms), las mismas variables que usaba la web anterior
  envPrefix: ['VITE_', 'PUBLIC_'],
  plugins: [svelte(), staticContent()],
  build: { target: 'es2022', chunkSizeWarningLimit: 1600 },
  server: { host: true },
});
