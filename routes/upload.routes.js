const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { body } = require('express-validator');
const validate = require('../middlewares/validate');
const { protect } = require('../controllers/auth.controller');
const asyncHandler = require('express-async-handler');
const directUpload = require('../services/directUpload');

const limiter = rateLimit({
  windowMs: 15 * 60 * 1000, max: 120, standardHeaders: true, legacyHeaders: false,
  message: { success: false, message: 'Too many uploads, try again later' },
});

// POST /api/uploads/sign  { folder: 'products'|'categories', ext: 'jpg' }
router.post(
  '/sign',
  protect,
  limiter,
  body('folder').isString().isLength({ max: 30 }),
  body('ext').isString().isLength({ max: 6 }),
  validate,
  asyncHandler(async (req, res) => {
    res.json({ success: true, data: directUpload.sign(req.user, req.body) });
  })
);

module.exports = router;
