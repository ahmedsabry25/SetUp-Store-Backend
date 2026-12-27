const router = require('express').Router();
const rateLimit = require('express-rate-limit');

const cart = require('../controllers/cart.controller');
const validate = require('../middlewares/validate');
const { protect, optionalAuth } = require('../controllers/auth.controller');
const denyAdminCustomerActions = require('../middlewares/denyAdminCustomerActions');
const { mongoIdParam } = require('../validators/common');
const { addItemRules, updateItemRules } = require('../validators/cart.validator');

// Visitors can create carts without logging in, so we limit how fast they can do it
router.use(
  rateLimit({
    windowMs: 60 * 1000,
    max: 120,
    standardHeaders: true,
    legacyHeaders: false,
    message: { success: false, message: 'Too many requests, slow down' },
  })
);

router.get('/', optionalAuth, denyAdminCustomerActions, cart.get);
router.post('/items', optionalAuth, denyAdminCustomerActions, addItemRules, validate, cart.addItem);
router.patch('/items/:productId', optionalAuth, denyAdminCustomerActions, mongoIdParam('productId'), updateItemRules, validate, cart.updateItem);
router.delete('/items/:productId', optionalAuth, denyAdminCustomerActions, mongoIdParam('productId'), validate, cart.removeItem);
router.delete('/', optionalAuth, denyAdminCustomerActions, cart.clear);

// Logged in only: the visitor cart is moved into the account
router.post('/merge', protect, denyAdminCustomerActions, cart.merge);

module.exports = router;
