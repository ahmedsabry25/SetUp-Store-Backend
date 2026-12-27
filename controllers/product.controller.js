const asyncHandler = require('express-async-handler');
const Product = require('../models/Product');
const Category = require('../models/ProductCategory');
const AppError = require('../utils/AppError');
const pick = require('../utils/pick');
const slugify = require('../utils/slugify');
const { getPagination, meta, escapeRegex } = require('../utils/pagination');
const { uploadImages, removeFile } = require('../services/storage');
const direct = require('../services/directUpload');

const MAX_IMAGES = 10;

// Fields only the admin needs. The visitors never see them
const PUBLIC_HIDE = '-deletedAt -salesCount';

// Only these fields can be set from the request body
const FIELDS = [
  'name', 'slug', 'sku', 'description', 'category',
  'price', 'discountPrice', 'discountStartsAt', 'discountEndsAt',
  'stock', 'status', 'maxQtyPerOrder', 'specifications', 'dimensions',
  'materials', 'finishes', 'components', 'isFeatured',
];

const SORTS = { newest: '-createdAt', price_asc: 'price', price_desc: '-price', name: 'name.ar' };

// Admin sees everything. Visitors only see active categories
const ADMIN_POPULATE = [{ path: 'category', select: 'name slug isActive' }];
const PUBLIC_POPULATE = [{ path: 'category', select: 'name slug' }];

const findProduct = async (id) => {
  const product = await Product.findOne({ _id: id, deletedAt: null });
  if (!product) throw new AppError('Product not found', 404);
  return product;
};

// Makes sure the category really exists
const checkRefs = async (body) => {
  if (body.category !== undefined && !(await Category.exists({ _id: body.category }))) {
    throw new AppError('Category not found', 400);
  }
};

// Builds the search / filter conditions. Same function for visitors and admin
const buildFilter = async (q, { admin }) => {
  const filter = { deletedAt: null };

  if (admin) {
    if (q.status) filter.status = String(q.status);
    if (q.category) filter.category = String(q.category);
  } else {
    filter.status = 'active';

    // Products of inactive categories are hidden. ?category=<slug> narrows it to one
    const categoryIds = await Category.find({
      isActive: true,
      ...(q.category && { slug: String(q.category).toLowerCase() }),
    }).distinct('_id');
    filter.category = { $in: categoryIds };

    if (q.inStock === 'true') filter.stock = { $gt: 0 };
    if (q.featured === 'true') filter.isFeatured = true;
    // On sale = has a discount that is valid right now (inside its dates)
    if (q.onSale === 'true') {
      const now = new Date();
      filter.$and = [
        { discountPrice: { $ne: null } },
        { $expr: { $lt: ['$discountPrice', '$price'] } },
        { $or: [{ discountStartsAt: null }, { discountStartsAt: { $lte: now } }] },
        { $or: [{ discountEndsAt: null }, { discountEndsAt: { $gte: now } }] },
      ];
    }
  }

  if (q.q) {
    const regex = new RegExp(escapeRegex(q.q), 'i');
    filter.$or = [{ 'name.ar': regex }, { 'name.en': regex }, ...(admin ? [{ sku: regex }] : [])];
  }

  // Note: price filters use the original price, not the discounted one
  if (q.minPrice || q.maxPrice) {
    filter.price = {};
    if (q.minPrice) filter.price.$gte = Number(q.minPrice);
    if (q.maxPrice) filter.price.$lte = Number(q.maxPrice);
  }

  return filter;
};

const listHandler = (admin) =>
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = getPagination(req.query);
    const filter = await buildFilter(req.query, { admin });
    const sort = `${SORTS[req.query.sort] || SORTS.newest} _id`;

    const [items, total] = await Promise.all([
      Product.find(filter)
        .select(admin ? '' : PUBLIC_HIDE)
        .populate(admin ? ADMIN_POPULATE : PUBLIC_POPULATE)
        .sort(sort)
        .skip(skip)
        .limit(limit),
      Product.countDocuments(filter),
    ]);

    res.json({ success: true, count: items.length, data: items, meta: meta(page, limit, total) });
  });

// GET /api/products (public)
// Query: page, limit, q, category (slug), minPrice, maxPrice, inStock, featured, onSale, sort
exports.listPublic = listHandler(false);

// GET /api/products/admin (admin): includes inactive products and the sku search
// Query: same as above + status. category takes an id here
exports.listAdmin = listHandler(true);

// GET /api/products/:slug (public)
exports.getBySlug = asyncHandler(async (req, res) => {
  const product = await Product.findOne({
    slug: req.params.slug.toLowerCase(),
    status: 'active',
    deletedAt: null,
  })
    .select(PUBLIC_HIDE)
    .populate({ path: 'category', select: 'name slug isActive' });

  // A product of an inactive category is hidden too
  if (!product || !product.category || !product.category.isActive) {
    throw new AppError('Product not found', 404);
  }
  res.json({ success: true, data: product });
});

// GET /api/products/admin/:id (admin)
exports.getOne = asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.id);
  await product.populate(ADMIN_POPULATE);
  res.json({ success: true, data: product });
});

// POST /api/products (admin)
// The images come in the SAME request: body.uploads = the files the browser already sent to Cloudinary.
// We check each one with Cloudinary, then save the product WITH its images in one write (no second call to /images).
// If the save fails (for example the SKU already exists) the files are kept, so the admin can fix the form and send again
exports.create = asyncHandler(async (req, res) => {
  const body = pick(req.body, FIELDS);
  await checkRefs(body);
  if (!body.slug) body.slug = slugify(`${body.name.ar} ${body.sku}`);

  const count = direct.incomingCount(req);
  if (count > MAX_IMAGES) throw new AppError(`A product can have up to ${MAX_IMAGES} images`, 400);
  if (count) body.images = await direct.verify(req, 'products');

  const product = await Product.create(body);
  res.status(201).json({ success: true, data: product });
});

// PATCH /api/products/:id (admin)
// Note: arrays (materials, finishes, ...) and objects (name, description) are replaced as a whole
exports.update = asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.id);
  const body = pick(req.body, FIELDS);
  await checkRefs(body);

  product.set(body); // slug is kept as it is when the name changes (stable links)
  await product.save();
  res.json({ success: true, data: product });
});

// DELETE /api/products/:id (admin): soft delete, old orders keep pointing to it
exports.remove = asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.id);
  product.deletedAt = new Date();
  product.status = 'inactive';
  await product.save();
  res.json({ success: true, message: 'Product deleted' });
});

// PATCH /api/products/:id/stock (admin)
// Body: { "stock": 20 } sets the number | { "change": -3 } adds or subtracts
exports.updateStock = asyncHandler(async (req, res) => {
  const { stock, change } = req.body;
  await findProduct(req.params.id); // 404 if missing or deleted

  let product;
  if (stock !== undefined) {
    product = await Product.findByIdAndUpdate(req.params.id, { stock }, { new: true });
  } else {
    // One atomic update: the condition stops stock from going below zero even with parallel requests
    product = await Product.findOneAndUpdate(
      { _id: req.params.id, stock: { $gte: -change } },
      { $inc: { stock: change } },
      { new: true }
    );
    if (!product) throw new AppError('Current stock is not enough for this change', 400);
  }
  res.json({ success: true, data: { _id: product._id, sku: product.sku, stock: product.stock } });
});

// POST /api/products/:id/images (admin): up to 10 images in the "images" field
exports.addImages = asyncHandler(async (req, res) => {
  const files = req.files || [];
  const count = direct.incomingCount(req);
  if (!count) throw new AppError('Please upload at least one image', 400);

  // Check the product and the limit BEFORE uploading anything
  const product = await findProduct(req.params.id);
  if (product.images.length + count > MAX_IMAGES) {
    throw new AppError(`A product can have up to ${MAX_IMAGES} images (it has ${product.images.length})`, 400);
  }

  // files sent in the request (small, local) or files the browser already uploaded to Cloudinary ({ uploads: [...] })
  const uploaded = files.length ? await uploadImages(files, 'products') : await direct.verify(req, 'products');
  product.images.push(...uploaded);

  try {
    await product.save();
  } catch (err) {
    await Promise.all(uploaded.map((image) => removeFile(image.key))); // do not leave orphan images
    throw err;
  }

  res.status(201).json({ success: true, data: product.images });
});

// DELETE /api/products/:id/images/:imageId (admin)
exports.removeImage = asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.id);
  const image = product.images.id(req.params.imageId);
  if (!image) throw new AppError('Image not found', 404);

  const key = image.key;
  product.images.pull(image._id);
  await product.save();
  await removeFile(key);

  res.json({ success: true, data: product.images });
});

// PATCH /api/products/:id/images/:imageId/main (admin): moves the image to the first place
exports.setMainImage = asyncHandler(async (req, res) => {
  const product = await findProduct(req.params.id);
  const index = product.images.findIndex((image) => String(image._id) === req.params.imageId);
  if (index === -1) throw new AppError('Image not found', 404);

  const [image] = product.images.splice(index, 1);
  product.images.unshift(image);
  await product.save();

  res.json({ success: true, data: product.images });
});

// POST /api/products/category/:id/adjust-prices (admin)
// Body (fixed amount):  { "type": "fixed", "amount": 1000, "includeDiscount": true, "includeInactive": true, "dryRun": false }
// Body (percentage):    { "type": "percent", "percent": 10, "includeDiscount": true, "includeInactive": true, "dryRun": false }
// fixed:   adds "amount" piasters (1000 = 10 EGP, negative = decrease) to the price of EVERY product of the category.
// percent: multiplies the price of EVERY product by (1 + percent/100), rounded to a whole piaster (10 = +10%, -10 = -10%).
// includeDiscount (default true): the discount price moves too (same amount, or same percent), so the discount stays in proportion.
// dryRun: only counts and checks, changes nothing (the admin screen uses it for the confirmation message).
exports.adjustCategoryPrices = asyncHandler(async (req, res) => {
  const { type = 'fixed', amount, percent, includeDiscount = true, includeInactive = true, dryRun = false } = req.body;
  const isPercent = type === 'percent';

  const category = await Category.findById(req.params.id).select('name');
  if (!category) throw new AppError('Category not found', 404);

  const filter = { category: category._id, deletedAt: null, ...(includeInactive ? {} : { status: 'active' }) };

  const count = await Product.countDocuments(filter);
  if (!count) throw new AppError('This category has no products', 400);

  // Builds the MongoDB expression that gives the new value of a price field
  const newValue = (field) => (isPercent
    ? { $round: [{ $divide: [{ $multiply: [field, 100 + percent] }, 100] }, 0] }
    : { $add: [field, amount] });

  // A decrease must never push a price to zero or below: check BEFORE changing anything
  if (isPercent ? percent < 0 : amount < 0) {
    const tooLow = isPercent
      ? await Product.countDocuments({
          ...filter,
          $expr: {
            $or: [
              { $lt: [newValue('$price'), 1] },
              ...(includeDiscount ? [{ $and: [{ $ne: [{ $ifNull: ['$discountPrice', null] }, null] }, { $lt: [newValue('$discountPrice'), 1] }] }] : []),
            ],
          },
        })
      : await Product.countDocuments({
          ...filter,
          $or: [
            { price: { $lte: -amount } },
            ...(includeDiscount ? [{ discountPrice: { $ne: null, $lte: -amount } }] : []),
          ],
        });
    if (tooLow) throw new AppError(`${tooLow} product(s) would get a price of zero or less. Use a smaller ${isPercent ? 'percent' : 'amount'}`, 400);
  }

  const info = isPercent ? { type, percent } : { type, amount };

  if (dryRun) {
    return res.json({ success: true, data: { dryRun: true, matched: count, ...info } });
  }

  // One update for the whole category (an aggregation pipeline, so the new price is calculated inside MongoDB)
  const set = {
    price: newValue('$price'),
    updatedAt: '$$NOW',
  };
  if (includeDiscount) {
    set.discountPrice = { $cond: [{ $ifNull: ['$discountPrice', false] }, newValue('$discountPrice'), '$discountPrice'] };
  }
  const result = await Product.updateMany(filter, [{ $set: set }], { updatePipeline: true });

  res.json({
    success: true,
    message: `Prices updated for ${result.modifiedCount} product(s)`,
    data: { matched: result.matchedCount, modified: result.modifiedCount, ...info },
  });
});
