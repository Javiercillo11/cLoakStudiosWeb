import type { APIRoute } from 'astro';
import { servicePages } from '../data/services';

// La portada y las páginas de servicio: el sitemap se genera con la URL final (site + base) sin dependencias.
export const GET: APIRoute = ({ site }) => {
  const url = new URL(import.meta.env.BASE_URL.replace(/\/?$/, '/'), site).href;
  const body = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
  <url><loc>${url}</loc><changefreq>monthly</changefreq><priority>1.0</priority></url>
${servicePages.map((p) => `  <url><loc>${url}${p.slug}/</loc><changefreq>monthly</changefreq><priority>0.8</priority></url>`).join('\n')}
</urlset>
`;
  return new Response(body, { headers: { 'Content-Type': 'application/xml; charset=utf-8' } });
};
