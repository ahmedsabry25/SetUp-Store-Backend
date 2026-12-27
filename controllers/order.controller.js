const asyncHandler = require('express-async-handler');
const Order = require('../models/Order');
const AppError = require('../utils/AppError');
const pick = require('../utils/pick');
const { getPagination, meta, escapeRegex } = require('../utils/pagination');
const { createOrder, advanceStatus, collectPayment, cancelOrder } = require('../services/order.service');
const { sendOrderInvoice } = require('../services/orderInvoice.service');

const ADDRESS_FIELDS = ['fullName', 'phone', 'governorate', 'city', 'street', 'details', 'landmark'];

// What the customer must not see: who collected the cash and which admin changed each status
const CUSTOMER_HIDE = '-collectedBy -statusHistory';

// ---------- customer ----------

// POST /api/orders (logged in): creates the order from the cart
// Body: { "shippingAddress": { fullName, phone, governorate, city, street, details?, landmark? }, "notes"? }
exports.checkout = asyncHandler(async (req, res) => {
  const order = await createOrder(req.user._id, {
    shippingAddress: pick(req.body.shippingAddress, ADDRESS_FIELDS),
    notes: req.body.notes,
  });
  res.status(201).json({ success: true, data: order });
});

// GET /api/orders (logged in): my orders. Query: page, limit, status
exports.listMine = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const filter = { user: req.user._id };
  if (req.query.status) filter.status = String(req.query.status);

  const [orders, total] = await Promise.all([
    Order.find(filter).select(CUSTOMER_HIDE).sort('-createdAt _id').skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, data: orders, meta: meta(page, limit, total) });
});

// GET /api/orders/:id (logged in): one of my orders. Someone else's order is a 404
exports.getMine = asyncHandler(async (req, res) => {
  const order = await Order.findOne({ _id: req.params.id, user: req.user._id }).select(CUSTOMER_HIDE);
  if (!order) throw new AppError('Order not found', 404);
  res.json({ success: true, data: order });
});

// POST /api/orders/:id/cancel (logged in): only while the order is pending
exports.cancelMine = asyncHandler(async (req, res) => {
  const order = await cancelOrder(req.params.id, {
    by: 'customer',
    actorId: req.user._id,
    ownerId: req.user._id,
    reason: req.body.reason,
  });

  order.statusHistory = undefined;
  order.collectedBy = undefined;

  res.json({ success: true, data: order });
});

// ---------- admin ----------

// GET /api/orders/admin (admin)
// Query: page, limit, status, paymentStatus, q (order number, name or phone), from, to
exports.listAdmin = asyncHandler(async (req, res) => {
  const { page, limit, skip } = getPagination(req.query);
  const { status, paymentStatus, q, from, to } = req.query;

  const filter = {};
  if (status) filter.status = String(status);
  if (paymentStatus) filter.paymentStatus = String(paymentStatus);
  if (q) {
    const regex = new RegExp(escapeRegex(String(q)), 'i');
    filter.$or = [{ orderNumber: regex }, { 'shippingAddress.phone': regex }, { 'shippingAddress.fullName': regex }];
  }
  if (from || to) {
    filter.createdAt = {};
    if (from) filter.createdAt.$gte = new Date(from);
    if (to) filter.createdAt.$lte = new Date(to);
  }

  const [orders, total] = await Promise.all([
    Order.find(filter).select('-statusHistory').populate('user', 'name phone').sort('-createdAt _id').skip(skip).limit(limit),
    Order.countDocuments(filter),
  ]);
  res.json({ success: true, data: orders, meta: meta(page, limit, total) });
});

// GET /api/orders/admin/:id (admin): everything, with the history of who did what
exports.getAdmin = asyncHandler(async (req, res) => {
  const order = await Order.findById(req.params.id)
    .select('+invoiceEmailError')
    .populate('user', 'name phone email')
    .populate('statusHistory.by', 'name role')
    .populate('collectedBy', 'name');
  if (!order) throw new AppError('Order not found', 404);
  res.json({ success: true, data: order });
});

// PATCH /api/orders/admin/:id/status (admin): moves to the NEXT status only
// Body: { "status": "confirmed", "note": "Confirmed by phone" }
exports.updateStatus = asyncHandler(async (req, res) => {
  const order = await advanceStatus(req.params.id, req.body.status, { actorId: req.user._id, note: req.body.note });
  res.json({ success: true, data: order });
});

// POST /api/orders/admin/:id/invoice/resend (admin): retry or manually resend the PDF invoice
exports.resendInvoice = asyncHandler(async (req, res) => {
  const existing = await Order.findById(req.params.id).select('paymentStatus');

  if (!existing) {
    throw new AppError('Order not found', 404);
  }

  if (existing.paymentStatus !== 'paid') {
    throw new AppError('The invoice can only be sent after payment has been collected', 409);
  }

  const result = await sendOrderInvoice(req.params.id, { force: true });

  const order = await Order.findById(req.params.id).select(
    'orderNumber status paymentStatus invoiceEmailStatus invoiceEmailSentAt invoiceEmailAttempts +invoiceEmailError'
  );

  res.json({ success: true, data: { order, email: result } });
});

// POST /api/orders/admin/:id/collect-payment (admin): the cash was collected from the customer
exports.collectPayment = asyncHandler(async (req, res) => {
  const order = await collectPayment(req.params.id, req.user._id);
  res.json({ success: true, data: order });
});

// POST /api/orders/admin/:id/cancel (admin): before delivery, and only if the cash was not collected
exports.cancelAdmin = asyncHandler(async (req, res) => {
  const order = await cancelOrder(req.params.id, { by: 'admin', actorId: req.user._id, reason: req.body.reason });
  res.json({ success: true, data: order });
});
