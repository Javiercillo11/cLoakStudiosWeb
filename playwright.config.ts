import { defineConfig } from '@playwright/test';

const PORT = 4331;
const gpu = ['--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];

export default defineConfig({
  testDir: 'tests',
  outputDir: 'test-results',
  fullyParallel: true,
  // El 3D se renderiza por software en las pruebas: un reintento absorbe los picos de carga.
  retries: 1,
  reporter: [['list']],
  timeout: 45_000,
  use: {
    baseURL: `http://localhost:${PORT}/`,
    launchOptions: { args: gpu },
  },
  webServer: {
    command: `npm run build && npx astro preview --ignore-lock --port ${PORT}`,
    url: `http://localhost:${PORT}/`,
    // Claves ficticias: las pruebas del formulario interceptan los dos destinos y nunca envían nada.
    env: { PUBLIC_WEB3FORMS_ACCESS_KEY: 'clave-de-prueba', PUBLIC_SUPABASE_URL: 'https://supabase.test', PUBLIC_SUPABASE_ANON_KEY: 'anon-de-prueba' },
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
