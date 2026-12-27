const { body, query } = require('express-validator');
const { password } = require('./common');

const paging = [
  query('page').optional().isInt({ min: 1 }).withMessage('page must be 1 or more'),
  query('limit').optional().isInt({ min: 1, max: 50 }).withMessage('limit must be 1 to 50'),
];

// ---------- customers ----------
exports.listUsersRules = [
  ...paging,
  query('q').optional().isString().isLength({ max: 60 }).withMessage('q must be up to 60 characters'),
  query('isActive').optional().isIn(['true', 'false']).withMessage('isActive must be true or false'),
  query('role').optional().isIn(['customer', 'employee']).withMessage('role must be customer or employee'),
];

exports.setStatusRules = [
  body('isActive').isBoolean({ strict: true }).withMessage('isActive must be true or false'),
];

exports.resetPasswordRules = [password('newPassword')];
