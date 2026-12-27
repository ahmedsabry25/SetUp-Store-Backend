const asyncHandler = require('express-async-handler');
const Product = require('../models/Product');
const ProductCategory = require('../models/ProductCategory');
const AppError = require('../utils/AppError');

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// GET /api/sitemap.xml: pages that search engines should know (the public ones only)
exports.sitemap = asyncHandler(async (req, res) => {
  // The public address of the storefront. It is never hardcoded: every deployment sets its own
  const site = (process.env.SITE_URL || '').replace(/\/$/, '');
  if (!site) throw new AppError('SITE_URL is not configured', 500);

  const [products, categories] = await Promise.all([
    Product.find({ status: 'active', deletedAt: null }).select('slug updatedAt').lean(),
    ProductCategory.find({ isActive: true }).select('slug updatedAt').lean(),
  ]);

  const urls = [
    { path: '/', priority: '1.0' },
    { path: '/store', priority: '0.9' },
    { path: '/offers', priority: '0.8' },
    { path: '/featured', priority: '0.7' },
    { path: '/contact', priority: '0.5' },
    ...categories.map((c) => ({ path: `/category/${c.slug}`, priority: '0.8', date: c.updatedAt })),
    ...products.map((p) => ({ path: `/product/${p.slug}`, priority: '0.7', date: p.updatedAt })),
  ];

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    urls
      .map((u) => `  <url><loc>${esc(site + u.path)}</loc>${u.date ? `<lastmod>${new Date(u.date).toISOString()}</lastmod>` : ''}<priority>${u.priority}</priority></url>`)
      .join('\n') +
    '\n</urlset>';

  res.set('Content-Type', 'application/xml; charset=utf-8');
  res.set('Cache-Control', 'public, max-age=3600, s-maxage=3600');
  res.send(xml);
});
