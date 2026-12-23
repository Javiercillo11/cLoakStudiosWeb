import { defineConfig } from 'astro/config';

// Publicación en GitHub Pages con dominio propio (public/CNAME).
export default defineConfig({
  site: 'https://cloakstudios.app',
  base: '/',
  trailingSlash: 'always',
  build: { inlineStylesheets: 'auto' },
  devToolbar: { enabled: false },
});
