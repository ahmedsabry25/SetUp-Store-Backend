const AppError = require('../utils/AppError');

// The employee role is for staff accounts: they work in the admin area, they do not shop.
// Without this guard an employee account could still fill a cart and place customer orders
module.exports = (req, res, next) => {
  if (req.user && req.user.role === 'employee') {
    return next(new AppError('Staff accounts cannot shop. Use a customer account', 403));
  }
  next();
};