const mongoose = require('mongoose');
const Cart = require('../models/Cart');
const Product = require('../models/Product');
const Category = require('../models/ProductCategory');
const Order = require('../models/Order');
const Counter = require('../models/Counter');
const AppError = require('../utils/AppError');
const store = require('../config/store');
const { sendOrderInvoice } = require('./orderInvoice.service');

const UNAVAILABLE = 'Some items in your cart are no longer available. Review your cart and try again';

// The only allowed next status (no skipping). Cancelling has its own function
const NEXT_STATUS = {
  pending: 'confirmed',
  confirmed: 'processing',
  processing: 'out_for_delivery',
  out_for_delivery: 'delivered',
};

// Who can cancel, and from which statuses. An order that was paid can never be cancelled
const CANCELLABLE = {
  customer: ['pending'],
  admin: ['pending', 'confirmed', 'processing', 'out_for_delivery'],
};

// ---------- create the order (checkout) ----------
// Everything happens in ONE transaction: if anything fails, nothing is changed
exports.createOrder = async (userId, { shippingAddress, notes }) => {
  const year = new Date().getFullYear();
  const orderNumber = `ORD-${year}-${String(await Counter.next(`order-${year}`)).padStart(6, '0')}`;
  const orderId = new mongoose.Types.ObjectId(); // known before saving

  return mongoose.connection.transaction(async (session) => {
    // 1) The cart
    const cart = await Cart.findOne({ user: userId }).session(session);
    if (!cart || !cart.items.length) throw new AppError('Your cart is empty', 400);

    // 2) The products, read inside the transaction (prices and stock are the real ones)
    const products = await Product.find({ _id: { $in: cart.items.map((line) => line.product) } }).session(session);
    const activeCategories = new Set(
      (await Category.find({ _id: { $in: products.map((p) => p.category) }, isActive: true }).session(session).select('_id'))
        .map((c) => String(c._id))
    );
    const byId = new Map(products.map((p) => [String(p._id), p]));

    // 3) Build the order items. Prices come from the products, never from the client
    const items = cart.items.map((line) => {
      const product = byId.get(String(line.product));
      const visible =
        product && product.status === 'active' && !product.deletedAt && activeCategories.has(String(product.category));
      if (!visible) throw new AppError(UNAVAILABLE, 409);
      if (line.quantity > Math.min(product.stock, product.maxQtyPerOrder)) {
        throw new AppError(`"${product.name.ar}" is not available in this quantity. Review your cart and try again`, 409);
      }

      const unitPrice = product.getEffectivePrice();
      return {
        product: product._id,
        name: { ar: product.name.ar, en: product.name.en },
        sku: product.sku,
        image: product.images.length ? product.images[0].url : undefined,
        quantity: line.quantity,
        originalPrice: product.price,
        unitPrice,
        lineTotal: unitPrice * line.quantity,
      };
    });

    // 4) Take the stock. One atomic update per product: it only works if the stock is still enough,
    //    so two customers can never buy the same last piece
    for (const item of items) {
      const result = await Product.updateOne(
        { _id: item.product, status: 'active', deletedAt: null, stock: { $gte: item.quantity } },
        { $inc: { stock: -item.quantity } },
        { session }
      );
      if (result.modifiedCount !== 1) throw new AppError(`Not enough stock for "${item.name.ar}"`, 409);
    }

    // 5) Totals: products + shipping
    const subtotal = items.reduce((sum, item) => sum + item.lineTotal, 0);
    const shippingFee = store.shippingFee;
    const total = subtotal + shippingFee;

    // 6) Save the order and empty the cart
    const [order] = await Order.create(
      [
        {
          _id: orderId,
          orderNumber,
          user: userId,
          items,
          shippingAddress,
          notes,
          subtotal,
          shippingFee,
          total,
          statusHistory: [{ status: 'pending', by: userId }],
        },
      ],
      { session }
    );

    await Cart.updateOne({ _id: cart._id }, { $set: { items: [] } }, { session });
    return order;
  });
};

// ---------- move the order to its next status (admin) ----------
exports.advanceStatus = async (orderId, to, { actorId, note }) => {
  const order = await Order.findById(orderId).select('status');
  if (!order) throw new AppError('Order not found', 404);

  if (NEXT_STATUS[order.status] !== to) {
    throw new AppError(
      `An order that is "${order.status}" ${NEXT_STATUS[order.status] ? `can only move to "${NEXT_STATUS[order.status]}"` : 'cannot change its status'}`,
      409
    );
  }

  const set = { status: to };
  if (to === 'delivered') set.deliveredAt = new Date();

  // The condition on "status" makes sure nobody changed it between the read and this write
  const updated = await Order.findOneAndUpdate(
    { _id: orderId, status: order.status },
    { $set: set, $push: { statusHistory: { status: to, by: actorId, ...(note && { note }) } } },
    { new: true }
  );
  if (!updated) throw new AppError('The order changed while you were updating it. Reload and try again', 409);

  // Best sellers: count the sold quantities once, when the order is delivered
  if (to === 'delivered') {
    await Product.bulkWrite(
      updated.items.map((item) => ({
        updateOne: { filter: { _id: item.product }, update: { $inc: { salesCount: item.quantity } } },
      }))
    );
  }

  return updated;
};

// ---------- the cash was collected (admin) ----------
exports.collectPayment = async (orderId, actorId) => {
  const order = await Order.findById(orderId).select('status paymentStatus total');

  if (!order) throw new AppError('Order not found', 404);

  if (order.paymentStatus === 'paid') {
    throw new AppError('This order is already paid', 409);
  }

  if (!['out_for_delivery', 'delivered'].includes(order.status)) {
    throw new AppError('Cash can only be collected when the order is out for delivery or delivered', 409);
  }

  // Record the payment first. The payment must stay saved even if the email fails.
  const updated = await Order.findOneAndUpdate(
    {
      _id: orderId,
      paymentStatus: 'unpaid',
      status: { $in: ['out_for_delivery', 'delivered'] },
    },
    {
      $set: {
        paymentStatus: 'paid',
        paidAt: new Date(),
        paidAmount: order.total,
        collectedBy: actorId,
      },
    },
    { new: true }
  );

  if (!updated) {
    throw new AppError('The order changed while you were updating it. Reload and try again', 409);
  }

  // Send the invoice only after the payment has been recorded. Email failure must never undo the payment
  try {
    await sendOrderInvoice(updated._id);
  } catch (err) {
    console.error(`Could not start invoice email for order ${updated._id}:`, err.message);
  }

  // Return the latest invoice email status too
  return Order.findById(updated._id).select('+invoiceEmailError').populate('collectedBy', 'name');
};

// ---------- cancel the order (customer or admin) ----------
// Gives the stock back, in the same transaction
// by: "customer" | "admin" | ownerId: only the owner can cancel his order (customers)
const cancelInTransaction = async (orderId, { by, actorId, reason, ownerId }) =>
  mongoose.connection.transaction(async (session) => {
    const set = { status: 'cancelled', cancelledAt: new Date(), cancelledBy: by };
    if (reason) set.cancelReason = reason;

    // One conditional update: a second cancel finds nothing to update, so stock is never returned twice
    const order = await Order.findOneAndUpdate(
      {
        _id: orderId,
        status: { $in: CANCELLABLE[by] },
        paymentStatus: 'unpaid',
        ...(ownerId && { user: ownerId }),
      },
      { $set: set, $push: { statusHistory: { status: 'cancelled', by: actorId, ...(reason && { note: reason }) } } },
      { new: true, session }
    );

    if (!order) {
      const existing = await Order.findOne({ _id: orderId, ...(ownerId && { user: ownerId }) })
        .select('status paymentStatus')
        .session(session);
      if (!existing) throw new AppError('Order not found', 404);
      if (existing.paymentStatus === 'paid') throw new AppError('A paid order cannot be cancelled', 409);
      throw new AppError(
        by === 'customer'
          ? 'You can only cancel an order while it is pending. Please contact us'
          : `An order that is "${existing.status}" cannot be cancelled`,
        409
      );
    }

    // Give the stock back
    await Product.bulkWrite(
      order.items.map((item) => ({
        updateOne: { filter: { _id: item.product }, update: { $inc: { stock: item.quantity } } },
      })),
      { session }
    );

    return order;
  });

exports.cancelOrder = async (orderId, options) => cancelInTransaction(orderId, options);
