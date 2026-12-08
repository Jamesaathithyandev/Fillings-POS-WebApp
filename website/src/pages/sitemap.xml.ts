import type { APIRoute } from 'astro';
import { SITE_URL } from '../data/cafe';
import { loadStorefrontCatalog } from '../lib/supabaseMenu';

export const GET: APIRoute = async () => {
  const catalog = await loadStorefrontCatalog();
  const today = new Date().toISOString().slice(0, 10);

  const staticPaths = [
    { path: '/', changefreq: 'daily', priority: '1.0' },
    { path: '/menu', changefreq: 'daily', priority: '0.95' },
    { path: '/offers', changefreq: 'daily', priority: '0.9' },
    { path: '/order', changefreq: 'weekly', priority: '0.9' },
    { path: '/gallery', changefreq: 'weekly', priority: '0.7' },
    { path: '/about', changefreq: 'monthly', priority: '0.7' },
    { path: '/catering', changefreq: 'monthly', priority: '0.8' },
    { path: '/contact', changefreq: 'monthly', priority: '0.85' },
    { path: '/faq', changefreq: 'monthly', priority: '0.8' },
    { path: '/privacy', changefreq: 'yearly', priority: '0.3' },
  ];

  // Dynamically include active DB categories with at least 1 published item
  const dynamicCategories = catalog.categories
    .filter((c) => c.itemCount > 0)
    .map((c) => ({
      path: `/menu/${c.slug}`,
      changefreq: 'daily',
      priority: '0.88',
    }));

  const entries = [...staticPaths, ...dynamicCategories];

  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries
  .map(
    (entry) => `  <url>
    <loc>${entry.path === '/' ? SITE_URL : `${SITE_URL}${entry.path}`}</loc>
    <lastmod>${today}</lastmod>
    <changefreq>${entry.changefreq}</changefreq>
    <priority>${entry.priority}</priority>
  </url>`,
  )
  .join('\n')}
</urlset>
`;

  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/xml; charset=utf-8',
      'Cache-Control': 'public, max-age=300, s-maxage=300, stale-while-revalidate=600',
    },
  });
};
