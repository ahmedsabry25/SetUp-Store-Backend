// Builds the MongoDB indexes of every model. Run once after the first deploy and whenever an index changes:
//   npm run sync:indexes
// (the Vercel entry skips this on purpose so cold starts stay fast)
require('dotenv').config();
const fs = require('fs');
const path = require('path');
const mongoose = require('mongoose');

(async () => {
  await mongoose.connect(process.env.MONGODB_URI);
  const dir = path.join(__dirname, '..', 'models');
  for (const file of fs.readdirSync(dir).filter((f) => f.endsWith('.js') && f !== 'shared.js')) {
    const exported = require(path.join(dir, file));
    if (exported && typeof exported.syncIndexes === 'function') {
      await exported.init();
      console.log('indexes ready:', exported.modelName);
    }
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
