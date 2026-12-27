const { Schema, model } = require('mongoose');

const counterSchema = new Schema({
  key: { type: String, required: true, unique: true },
  seq: { type: Number, default: 0 },
});

// Atomic next number for a key (used for order numbers: ORD-2026-000001)
counterSchema.statics.next = async function (key) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      const doc = await this.findOneAndUpdate({ key }, { $inc: { seq: 1 } }, { upsert: true, new: true });
      return doc.seq;
    } catch (err) {
      // two very first requests at the same moment: try again
      if (err.code !== 11000) throw err;
    }
  }
  throw new Error('Could not generate the next number');
};

module.exports = model('Counter', counterSchema);