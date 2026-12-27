const { body, query } = require('express-validator');
const { phone, requiredString } = require('./common');

const STATUSES = ['pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled'];
const NEXT_STATUSES = ['confirmed', 'processing', 'out_for_delivery', 'delivered'];

exports.checkoutRules = [
  body('shippingAddress').isObject().withMessage('shippingAddress is required'),
  requiredString('shippingAddress.fullName', 'Full name')
    .trim().isLength({ min: 2, max: 80 }).withMessage('Full name must be 2 to 80 characters'),
  phone('shippingAddress.phone'),
  requiredString('shippingAddress.governorate', 'Governorate')
    .trim().isLength({ min: 2, max: 50 }).withMessage('Governorate must be 2 to 50 characters'),
  requiredString('shippingAddress.city', 'City')
    .trim().isLength({ min: 2, max: 50 }).withMessage('City must be 2 to 50 characters'),
  requiredString('shippingAddress.street', 'Street')
    .trim().isLength({ min: 2, max: 150 }).withMessage('Street must be 2 to 150 characters'),
  body('shippingAddress.details').optional({ values: 'falsy' }).isString().trim().isLength({ max: 200 })
    .withMessage('details must be up to 200 characters'),
  body('shippingAddress.landmark').optional({ values: 'falsy' }).isString().trim().isLength({ max: 100 })
    .withMessage('landmark must be up to 100 characters'),
  body('notes').optional({ values: 'falsy' }).isString().trim().isLength({ max: 500 })
    .withMessage('notes must be up to 500 characters'),
];

exports.cancelRules = [
  body('reason').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 })
    .withMessage('reason must be up to 300 characters'),
];

exports.statusRules = [
  body('status').isIn(NEXT_STATUSES).withMessage(`status must be one of: ${NEXT_STATUSES.join(', ')}`),
  body('note').optional({ values: 'falsy' }).isString().trim().isLength({ max: 300 })
    .withMessage('note must be up to 300 characters'),
];

const listQuery = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be 1 or more'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('limit must be 1 to 50'),
  query('status').optional().isIn(STATUSES).withMessage(`status must be one of: ${STATUSES.join(', ')}`),
];

exports.myOrdersRules = listQuery;

exports.adminListRules = [
  ...listQuery,
  query('paymentStatus').optional().isIn(['unpaid', 'paid']).withMessage('paymentStatus must be unpaid or paid'),
  query('q').optional().isString().isLength({ max: 50 }).withMessage('q must be up to 50 characters'),
  query('from').optional().isISO8601().withMessage('from must be a valid date'),
  query('to').optional().isISO8601().withMessage('to must be a valid date'),
];