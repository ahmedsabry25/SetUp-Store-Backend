const router = require('express').Router();
const rateLimit = require('express-rate-limit');

const order = require('../controllers/order.controller');
const validate = require('../middlewares/validate');
const { protect, allowedTo } = require('../controllers/auth.controller');
const denyAdminCustomerActions = require('../middlewares/denyAdminCustomerActions');
const { mongoIdParam } = require('../validators/common');
const {
  checkoutRules,
  cancelRules,
  statusRules,
  myOrdersRules,
  adminListRules,
} = require('../validators/order.validator');

const adminOnly = [protect, allowedTo('admin')];

// Limit on placing orders: stops scripts from creating orders in a loop
const checkoutLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  standardHeaders: true,
  legacyHeaders: false,
  message: { success: false, message: 'Too many orders, try again later' },
});

// Customer
router.post('/', protect, denyAdminCustomerActions, checkoutLimiter, checkoutRules, validate, order.checkout);
router.get('/', protect, denyAdminCustomerActions, myOrdersRules, validate, order.listMine);

// Admin. Note: '/admin...' paths must come before '/:id'
router.get('/admin', adminOnly, adminListRules, validate, order.listAdmin);
router.get('/admin/:id', adminOnly, mongoIdParam(), validate, order.getAdmin);
router.patch('/admin/:id/status', adminOnly, mongoIdParam(), statusRules, validate, order.updateStatus);
router.post('/admin/:id/invoice/resend', adminOnly, mongoIdParam(), validate, order.resendInvoice);
router.post('/admin/:id/collect-payment', adminOnly, mongoIdParam(), validate, order.collectPayment);
router.post('/admin/:id/cancel', adminOnly, mongoIdParam(), cancelRules, validate, order.cancelAdmin);

// Customer (one order)
router.get('/:id', protect, denyAdminCustomerActions, mongoIdParam(), validate, order.getMine);
router.post('/:id/cancel', protect, denyAdminCustomerActions, mongoIdParam(), cancelRules, validate, order.cancelMine);

module.exports = router;