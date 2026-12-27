const { Schema, model } = require('mongoose');
const { localizedSchema, money } = require('./shared');

const STATUSES = ['pending', 'confirmed', 'processing', 'out_for_delivery', 'delivered', 'cancelled'];

// A frozen copy of what the customer bought. It never follows later product changes
const itemSchema = new Schema(
  {
    product: { type: Schema.Types.ObjectId, ref: 'Product', required: true },
    name: { type: localizedSchema, required: true },
    sku: { type: String, required: true },
    image: String,
    quantity: { type: Number, required: true, min: 1, validate: { validator: Number.isInteger, message: 'Quantity must be a whole number' } },
    originalPrice: money({ required: true, min: 0 }), // piasters
    unitPrice: money({ required: true, min: 0 }), // what the customer paid for one piece
    lineTotal: money({ required: true, min: 0 }),
  },
  { _id: false }
);

const addressSchema = new Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 80 },
    phone: { type: String, required: true, trim: true },
    governorate: { type: String, required: true, trim: true, maxlength: 50 },
    city: { type: String, required: true, trim: true, maxlength: 50 },
    street: { type: String, required: true, trim: true, maxlength: 150 },
    details: { type: String, trim: true, maxlength: 200 },
    landmark: { type: String, trim: true, maxlength: 100 },
  },
  { _id: false }
);

const historySchema = new Schema(
  {
    status: { type: String, enum: STATUSES, required: true },
    at: { type: Date, default: Date.now },
    by: { type: Schema.Types.ObjectId, ref: 'User' },
    note: { type: String, trim: true, maxlength: 300 },
  },
  { _id: false }
);

const orderSchema = new Schema(
  {
    orderNumber: { type: String, required: true, unique: true },
    user: { type: Schema.Types.ObjectId, ref: 'User', required: true },

    items: { type: [itemSchema], validate: [(items) => items.length > 0, 'An order needs at least one item'] },
    shippingAddress: { type: addressSchema, required: true },
    notes: { type: String, trim: true, maxlength: 500 },

    // Money (piasters). total = subtotal + shippingFee
    subtotal: money({ required: true, min: 0 }),
    shippingFee: money({ required: true, min: 0, default: 0 }),
    total: money({ required: true, min: 0 }),

    status: { type: String, enum: STATUSES, default: 'pending' },
    statusHistory: [historySchema],

    // Invoice email is sent once, after the admin records that the cash was collected.
    // The claim fields make sure two requests never send it twice, and a failed email can be retried
    invoiceEmailStatus: { type: String, enum: ['pending', 'sending', 'sent', 'failed'], default: 'pending' },
    invoiceEmailSentAt: Date,
    invoiceEmailAttempts: { type: Number, default: 0, min: 0 },
    invoiceEmailClaimedAt: Date,
    invoiceEmailError: { type: String, maxlength: 500, select: false },

    // Cash on delivery. "paid" only when the admin records that the cash was collected
    paymentMethod: { type: String, enum: ['cash_on_delivery'], default: 'cash_on_delivery' },
    paymentStatus: { type: String, enum: ['unpaid', 'paid'], default: 'unpaid' },
    paidAt: Date,
    paidAmount: money({ min: 0 }),
    collectedBy: { type: Schema.Types.ObjectId, ref: 'User' },

    deliveredAt: Date,
    cancelledAt: Date,
    cancelledBy: { type: String, enum: ['customer', 'admin'] },
    cancelReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, id: false, toJSON: { virtuals: true, versionKey: false } }
);

orderSchema.index({ user: 1, createdAt: -1 });
orderSchema.index({ status: 1, createdAt: -1 });
orderSchema.index({ paymentStatus: 1, status: 1 });

// Delivered and paid = finished
orderSchema.virtual('isCompleted').get(function () {
  return this.status === 'delivered' && this.paymentStatus === 'paid';
});

// The totals are recalculated from the items, so a wrong total can never be saved
orderSchema.pre('validate', function () {
  const itemsTotal = this.items.reduce((sum, item) => sum + item.lineTotal, 0);
  if (itemsTotal !== this.subtotal) this.invalidate('subtotal', 'Subtotal does not match the items');
  if (this.total !== this.subtotal + this.shippingFee) {
    this.invalidate('total', 'Total does not match subtotal and shipping');
  }
});

module.exports = model('Order', orderSchema);
module.exports.STATUSES = STATUSES;
