const router = require('express').Router();

const user = require('../controllers/user.controller');
const validate = require('../middlewares/validate');
const { protect, allowedTo } = require('../controllers/auth.controller');
const { mongoIdParam } = require('../validators/common');
const { listUsersRules, setStatusRules, resetPasswordRules } = require('../validators/admin.validator');

// Every route here is admin only
router.use(protect, allowedTo('admin'));

router.get('/', listUsersRules, validate, user.list);
router.get('/:id', mongoIdParam(), validate, user.getOne);
router.patch('/:id/status', mongoIdParam(), setStatusRules, validate, user.setStatus);
router.post('/:id/reset-password', mongoIdParam(), resetPasswordRules, validate, user.resetPassword);

module.exports = router;