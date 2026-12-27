const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const mongoSanitize = require('@exortek/express-mongo-sanitize');
const AppError = require('./utils/AppError');
const errorHandler = require('./middlewares/error');

const authRoutes = require('./routes/auth.routes');
const categoryRoutes = require('./routes/category.routes');
const productRoutes = require('./routes/product.routes');
const cartRoutes = require('./routes/cart.routes');
const orderRoutes = require('./routes/order.routes');
const userRoutes = require('./routes/user.routes');

const { optionalAuth } = require('./controllers/auth.controller');
const blockSellers = require('./middlewares/blockSellers');

const app = express();

// Behind a proxy (hosting), use the real client IP (needed for rate limiting)
if (process.env.NODE_ENV === 'production') app.set('trust proxy', 1);

app.use(helmet());

// Only the listed frontend origins can call the API from a browser
const origins = (process.env.CORS_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
app.use(cors({ origin: origins.length ? origins : false }));

app.use(express.json({ limit: '1mb' }));
app.use(mongoSanitize());

// Staff (employee role) cannot use the customer side. Checked here, once, before the routes
app.use(['/api/cart', '/api/orders'], optionalAuth, blockSellers);

app.get('/api/sitemap.xml', require('./controllers/seo.controller').sitemap);
app.get('/api/health', (req, res) => {
  res.json({ success: true, message: 'Server is running' });
});

// Public data is cached on the CDN: fresh for 60s, then served old while it refreshes.
// Exact paths only, so admin routes are never cached
app.get(['/api/categories', '/api/products'], (req, res, next) => {
  if (!req.headers.authorization) {
    res.set('Cache-Control', 'public, max-age=0, s-maxage=60, stale-while-revalidate=300');
  }
  next();
});

app.use('/api/auth', authRoutes);
app.use('/api/categories', categoryRoutes);
app.use('/api/uploads', require('./routes/upload.routes'));
app.use('/api/products', productRoutes);
app.use('/api/cart', cartRoutes);
app.use('/api/orders', orderRoutes);
app.use('/api/users', userRoutes);
app.use((req, res, next) => next(new AppError('Route not found', 404)));
app.use(errorHandler);

module.exports = app;
