// Finds images in Cloudinary (inside the store's upload folder) that no document in MongoDB uses
// (abandoned uploads) and are older than 24h. Prints them; deletes only with --delete.
// Usage: npm run clean:uploads           (dry run)
//        node scripts/cleanOrphanUploads.js --delete
require('dotenv').config();
const mongoose = require('mongoose');
const cloudinary = require('../config/cloudinary');
const store = require('../config/store');

const DELETE = process.argv.includes('--delete');
const MIN_AGE_MS = 24 * 60 * 60 * 1000;

// Every model that keeps uploaded images: the field that holds them
const sources = [
  ['../models/Product', 'images'],
  ['../models/ProductCategory', 'image'],
];

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const used = new Set();
  for (const [file, field] of sources) {
    const Model = require(file);
    for await (const doc of Model.find({}, field).lean()) {
      const value = doc[field];
      for (const item of Array.isArray(value) ? value : [value]) if (item && item.key) used.add(item.key);
    }
  }
  console.log('Images used in the database:', used.size);

  let orphans = 0;
  let next_cursor;
  do {
    const page = await cloudinary.api.resources({
      type: 'upload',
      resource_type: 'image',
      prefix: `${store.uploadFolder}/`,
      max_results: 500,
      next_cursor,
    });
    for (const r of page.resources) {
      if (used.has(r.public_id) || Date.now() - new Date(r.created_at).getTime() < MIN_AGE_MS) continue;
      orphans++;
      console.log(DELETE ? 'deleting' : 'orphan  ', r.public_id, r.bytes);
      if (DELETE) await cloudinary.uploader.destroy(r.public_id, { resource_type: 'image' });
    }
    next_cursor = page.next_cursor;
  } while (next_cursor);

  console.log(`${orphans} orphan image(s)${DELETE ? ' deleted' : ' found (run with --delete to remove)'}`);
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
