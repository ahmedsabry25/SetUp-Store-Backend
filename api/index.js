// Vercel serverless entry: the Express app, with the database connected once per warm instance
require('dotenv').config();
const mongoose = require('mongoose');

// Faster cold starts: do not build indexes on every start (run `npm run sync:indexes` once, and after changing indexes)
mongoose.set('autoIndex', false);

const app = require('../app');

let ready;
const connect = () => {
  if (mongoose.connection.readyState === 1) return Promise.resolve();
  ready = ready || mongoose.connect(process.env.MONGODB_URI, { serverSelectionTimeoutMS: 8000, maxPoolSize: 5, maxIdleTimeMS: 60000 }).catch((e) => { ready = null; throw e; });
  return ready;
};

module.exports = async (req, res) => {
  try {
    await connect();
  } catch (err) {
    console.error('DB connection failed:', err.message);
    return res.status(503).json({ success: false, message: 'Service unavailable' });
  }
  return app(req, res);
};
