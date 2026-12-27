// Creates the first admin account (or promotes an existing user to admin).
//
// The values come from the environment only, so no password is ever written in this file:
//   ADMIN_NAME       the admin's display name
//   ADMIN_PHONE      the admin's mobile number
//   ADMIN_EMAIL      the admin's email
//   ADMIN_PASSWORD   the password to set (8 characters or more)
//   MONGODB_URI      the database to connect to
//
// Run it after putting those variables in .env (or in the shell):
//   npm run create:admin
require('dotenv').config();
const bcrypt = require('bcryptjs');
const mongoose = require('mongoose');
const User = require('../models/User');
const { normalizePhone } = require('../utils/phone');

(async () => {
  const { ADMIN_NAME, ADMIN_PHONE, ADMIN_EMAIL, ADMIN_PASSWORD } = process.env;
  if (!ADMIN_NAME || !ADMIN_PHONE || !ADMIN_EMAIL || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) {
    console.error('Set ADMIN_NAME, ADMIN_PHONE, ADMIN_EMAIL and ADMIN_PASSWORD (8+ characters)');
    process.exit(1);
  }
  await mongoose.connect(process.env.MONGODB_URI);
  const phone = normalizePhone(ADMIN_PHONE);
  const passwordHash = await bcrypt.hash(ADMIN_PASSWORD, 12);
  let user = await User.findOne({ phone });
  if (user) {
    user.role = 'admin';
    user.passwordHash = passwordHash;
    await user.save();
    console.log('Existing user promoted to admin:', phone);
  } else {
    await User.create({ name: ADMIN_NAME, phone, email: ADMIN_EMAIL, passwordHash, role: 'admin' });
    console.log('Admin created:', phone);
  }
  await mongoose.disconnect();
})().catch((e) => { console.error(e.message); process.exit(1); });
