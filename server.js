require('dotenv').config(); // must be the first line: the other files can read the environment

const app = require('./app');
const connectDB = require('./config/db');

// Every model with a unique or special index must be listed here: its indexes are built before the first request
const models = [
  require('./models/Order'),
  require('./models/Counter'),
  require('./models/Product'),
  require('./models/Cart'),
];

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or shorter than 32 characters');
  process.exit(1);
}

const PORT = Number(process.env.PORT) || 5000;

connectDB().then(async () => {
  // On Vercel do not wait for the indexes on every cold start (Mongoose still builds them in the background)
  if (!process.env.VERCEL) await Promise.all(models.map((model) => model.init()));
  const server = app.listen(PORT, () => console.log(`Server running on port ${PORT}`));

  // Hosting stops the app with SIGTERM: finish the running requests first
  const stop = () => server.close(() => process.exit(0));
  process.on('SIGTERM', stop);
  process.on('SIGINT', stop);
});

process.on('unhandledRejection', (err) => console.error('Unhandled rejection:', err));
