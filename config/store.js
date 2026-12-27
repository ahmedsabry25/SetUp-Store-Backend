// Store identity and money settings.
// Everything comes from the environment, so no deployment-specific value lives in the code.
const piasters = (value, fallback) => {
  const number = Number(value);
  return Number.isFinite(number) && number >= 0 ? Math.round(number) : fallback;
};

module.exports = {
  name: process.env.STORE_NAME || 'Store',
  phone: process.env.STORE_PHONE || '',
  email: process.env.STORE_EMAIL || '',
  address: { ar: process.env.STORE_ADDRESS_AR || '', en: process.env.STORE_ADDRESS_EN || '' },
  currency: process.env.CURRENCY || 'EGP',
  shippingFee: piasters(process.env.SHIPPING_FEE, 0), // piasters: 5000 = 50.00 EGP
  uploadFolder: process.env.CLOUDINARY_FOLDER || 'store', // Cloudinary prefix for every upload
};
