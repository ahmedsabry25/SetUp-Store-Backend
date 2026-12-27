const { requiredString, phone, password } = require('./common');

const email = (field = 'email') =>
  requiredString(field, 'Email')
    .trim()
    .toLowerCase()
    .isEmail().withMessage('Invalid email address')
    .isLength({ max: 120 }).withMessage('Email is too long');

exports.signupRules = [
  requiredString('name', 'Name')
    .trim()
    .isLength({ min: 2, max: 80 }).withMessage('Name must be 2 to 80 characters'),
  email(),
  phone(),
  password(),
  requiredString('confirmPassword', 'Password confirmation')
    .custom((value, { req }) => value === req.body.password)
    .withMessage('Passwords do not match'),
];

exports.loginRules = [
  email(),
  requiredString('password', 'Password'),
];

exports.changePasswordRules = [
  requiredString('currentPassword', 'Current password'),
  password('newPassword')
    .custom((value, { req }) => value !== req.body.currentPassword)
    .withMessage('New password must be different from the current one'),
];

exports.forgotPasswordRules = [email()];

exports.verifyResetCodeRules = [
  email(),
  requiredString('resetCode', 'Reset code')
    .trim()
    .matches(/^\d{6}$/).withMessage('Reset code must be 6 digits'),
];

exports.resetPasswordRules = [
  email(),
  password('newPassword'),
];