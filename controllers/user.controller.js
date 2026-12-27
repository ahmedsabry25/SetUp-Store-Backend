const asyncHandler = require('express-async-handler');
const User = require('../models/User');
const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const { normalizePhone } = require('../utils/phone');
const { getPagination, meta, escapeRegex } = require('../utils/pagination');

// Admin accounts are created with scripts/createAdmin.js. This controller handles customers and staff (employees)
const ROLES = ['customer', 'employee'];
const SELECT = 'name phone email role isActive employeeSince createdAt lastLoginAt';

// GET /api/users (admin). Query: page, limit, q (name, phone or email), isActive, role (customer | employee)
exports.list = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { q, isActive, role } = req.query;

  const filter = { role: role ? String(role) : { $in: ROLES } };
  if (isActive !== undefined) filter.isActive = isActive === 'true';
  if (q) {
    const text = new RegExp(escapeRegex(String(q)), 'i');
    const phone = new RegExp(escapeRegex(normalizePhone(q)));
    filter.$or = [{ name: text }, { email: text }, { phone: text }, { phone }];
  }

  const [users, total] = await Promise.all([
    User.find(filter).select(SELECT).sort('-createdAt _id').skip(skip).limit(limit),
    User.countDocuments(filter),
  ]);
  res.json({ success: true, data: users, meta: meta(page, limit, total) });
});

// GET /api/users/:id (admin): the user and a short summary of his activity as a customer
exports.getOne = asyncHandler(async (req, res) => {
  const user = await User.findOne({ _id: req.params.id, role: { $in: ROLES } }).select(SELECT);
  if (!user) throw new AppError('User not found', 404);

  const orders = await Order.aggregate([
    { $match: { user: user._id } },
    {
      $group: {
        _id: null,
        count: { $sum: 1 },
        delivered: { $sum: { $cond: [{ $eq: ['$status', 'delivered'] }, 1, 0] } },
        cancelled: { $sum: { $cond: [{ $eq: ['$status', 'cancelled'] }, 1, 0] } },
        totalPaid: { $sum: { $ifNull: ['$paidAmount', 0] } }, // piasters
      },
    },
  ]);

  const stats = orders[0] || { count: 0, delivered: 0, cancelled: 0, totalPaid: 0 };
  res.json({
    success: true,
    data: {
      user,
      stats: {
        orders: stats.count,
        deliveredOrders: stats.delivered,
        cancelledOrders: stats.cancelled,
        totalPaid: stats.totalPaid,
      },
    },
  });
});

// PATCH /api/users/:id/status (admin). Body: { "isActive": false }
// Works for customers and staff. The user is locked out at once (every request checks the account)
exports.setStatus = asyncHandler(async (req, res) => {
  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: { $in: ROLES } },
    { $set: { isActive: req.body.isActive } },
    { new: true }
  ).select(SELECT);
  if (!user) throw new AppError('User not found', 404);
  res.json({ success: true, data: user });
});

// POST /api/users/:id/reset-password (admin). Body: { "newPassword": "..." }
// For a user who cannot use the email reset. Tell him the new password by phone
exports.resetPassword = asyncHandler(async (req, res) => {
  const passwordHash = await User.hashPassword(req.body.newPassword);

  const user = await User.findOneAndUpdate(
    { _id: req.params.id, role: { $in: ROLES } },
    {
      $set: {
        passwordHash,
        passwordChangedAt: new Date(Date.now() - 1000), // every old token stops working
        passwordResetAttempts: 0,
      },
      $unset: { passwordResetCode: 1, passwordResetExpires: 1, passwordResetVerified: 1 },
    },
    { new: true }
  ).select(SELECT);
  if (!user) throw new AppError('User not found', 404);

  res.json({
    success: true,
    message: 'Password was reset. Tell the user the new password by phone and ask him to change it after login',
    data: user,
  });
});
