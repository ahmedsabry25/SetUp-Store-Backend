// Direct uploads: the browser sends the file straight to Cloudinary (it never passes through our server).
// This is needed on hosts with a small request limit (Vercel: 4.5MB) and it is faster for big files.
// Flow: 1) POST /api/uploads/sign  2) the browser uploads to Cloudinary  3) the browser sends only the file ids
// to our API, 4) we ASK Cloudinary about each file (owner, folder, type, size) before we trust it.
const crypto = require('crypto');
const cloudinary = require('../config/cloudinary');
const AppError = require('../utils/AppError');
const store = require('../config/store');
const { removeFile } = require('./storage');

const IMAGE_EXT = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp' };
const IMAGE_MAX = 5 * 1024 * 1024;

// folder -> who may upload there
const FOLDERS = {
  products: { roles: ['admin'] },
  categories: { roles: ['admin'] },
};

const ownerTag = (userId) => `u_${userId}`;

// Step 1: parameters the browser needs to upload ONE image
exports.sign = (user, { folder, ext }) => {
  const rule = FOLDERS[folder];
  if (!rule) throw new AppError('Upload folder is not allowed', 400);
  if (!rule.roles.includes(user.role)) throw new AppError('You are not allowed to upload here', 403);

  const extension = String(ext || '').toLowerCase().replace('.', '');
  if (!IMAGE_EXT[extension]) throw new AppError('Only JPG, PNG and WEBP images are allowed', 400);

  const params = {
    folder: `${store.uploadFolder}/${folder}`,
    public_id: crypto.randomBytes(12).toString('hex'),
    tags: ownerTag(user._id),
    timestamp: Math.round(Date.now() / 1000),
    allowed_formats: 'jpg,png,webp',
  };

  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${process.env.CLOUDINARY_CLOUD_NAME}/image/upload`,
    apiKey: process.env.CLOUDINARY_API_KEY,
    signature: cloudinary.utils.api_sign_request(params, process.env.CLOUDINARY_API_SECRET),
    params, // the browser must send exactly these fields
    maxBytes: IMAGE_MAX,
  };
};

// How many files the request announces (multipart files or the JSON list)
const readList = (req) => {
  let list = req.body && req.body.uploads;
  if (typeof list === 'string') {
    try { list = JSON.parse(list); } catch { list = null; }
  }
  return Array.isArray(list) ? list : [];
};

// One image (category image): the multipart file, or the first uploaded id
exports.hasSingle = (req) => !!req.file || readList(req).length > 0;
exports.single = async (req, folder, uploadFile) => {
  if (req.file) return uploadFile(req.file, folder);
  const [uploaded] = await exports.verify({ ...req, body: { uploads: readList(req).slice(0, 1) } }, folder);
  return uploaded;
};

exports.incomingCount = (req) => (req.files && req.files.length) || readList(req).length;

// Step 4: checks every announced file with Cloudinary and returns the shape we store in MongoDB.
// Anything that does not pass is deleted from Cloudinary.
exports.verify = async (req, folder) => {
  const list = readList(req).slice(0, 10);
  const results = [];

  for (const item of list) {
    const publicId = item && typeof item.publicId === 'string' ? item.publicId : '';
    const bad = async (message) => {
      if (publicId.startsWith(`${store.uploadFolder}/${folder}/`)) await removeFile(publicId);
      throw new AppError(message, 400);
    };

    if (!publicId.startsWith(`${store.uploadFolder}/${folder}/`)) throw new AppError('Invalid uploaded file', 400);

    let asset;
    try {
      asset = await cloudinary.api.resource(publicId, { resource_type: 'image' });
    } catch {
      throw new AppError('Uploaded file was not found. Please upload it again', 400);
    }
    // the file must have been signed for THIS user
    if (!(asset.tags || []).includes(ownerTag(req.user._id))) throw new AppError('Invalid uploaded file', 403);

    const ext = String(asset.format || publicId.split('.').pop() || '').toLowerCase();
    if (!IMAGE_EXT[ext]) await bad('Only JPG, PNG and WEBP images are allowed');
    if (asset.bytes > IMAGE_MAX) await bad('Image is larger than 5MB');

    results.push({
      key: asset.public_id,
      url: asset.secure_url,
      mimeType: IMAGE_EXT[ext],
      size: asset.bytes,
      originalName: String((item && item.originalName) || 'image').slice(0, 150),
    });
  }
  return results;
};
