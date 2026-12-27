// Prevent admin accounts from using the customer-only shopping actions.
// Guests remain allowed on routes that use optionalAuth.
module.exports = (req, res, next) => {
  if (req.user && req.user.role === 'admin') {
    return res.status(403).json({
      success: false,
      message: 'Admins cannot use the customer shopping features',
    });
  }
  next();
};
