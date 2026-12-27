const cloudinary = require('../config/cloudinary');
const store = require('../config/store');

// Sends one in-memory file to Cloudinary
const send = (file, options) =>
  new Promise((resolve, reject) => {
    const stream = cloudinary.uploader.upload_stream(options, (err, result) =>
      err ? reject(err) : resolve(result)
    );
    stream.end(file.buffer);
  });

// Deletes a file from Cloudinary (ignores the error if it is already gone)
const removeFile = async (key) => {
  try {
    await cloudinary.uploader.destroy(key, { resource_type: 'image' });
  } catch (err) {
    // nothing to delete
  }
};

// Uploads one image and returns the shape we store in MongoDB
const uploadImage = async (file, folder) => {
  const result = await send(file, { folder: `${store.uploadFolder}/${folder}`, resource_type: 'image' });
  return {
    key: result.public_id, // used later to delete the image
    url: result.secure_url,
    mimeType: file.mimetype,
    size: file.size,
    originalName: file.originalname,
  };
};

// Uploads many images. All or nothing: if one fails, the ones already uploaded are deleted
const uploadImages = async (files, folder) => {
  const results = await Promise.allSettled(files.map((file) => uploadImage(file, folder)));
  const uploaded = results.filter((r) => r.status === 'fulfilled').map((r) => r.value);
  const failed = results.find((r) => r.status === 'rejected');

  if (failed) {
    await Promise.all(uploaded.map((image) => removeFile(image.key)));
    throw failed.reason;
  }
  return uploaded;
};

module.exports = { uploadImage, uploadImages, removeFile };
