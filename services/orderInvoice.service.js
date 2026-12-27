const Order = require('../models/Order');
const store = require('../config/store');
const sendEmail = require('../utils/sendEmail');
const generateOrderInvoice = require('../utils/generateOrderInvoice');

// The invoice email is claimed atomically so two requests cannot send it twice.
const STALE_SENDING_MS = 5 * 60 * 1000; // a "sending" invoice older than this is considered stuck

exports.sendOrderInvoice = async (orderId, { force = false } = {}) => {
  const stale = new Date(Date.now() - STALE_SENDING_MS);

  // force (admin resend): anything except a fresh "sending". Normal: pending, failed or stuck
  const canClaim = force
    ? { $or: [{ invoiceEmailStatus: { $ne: 'sending' } }, { invoiceEmailClaimedAt: { $exists: false } }, { invoiceEmailClaimedAt: { $lt: stale } }] }
    : { $or: [
        { invoiceEmailStatus: { $in: ['pending', 'failed'] } },
        { invoiceEmailStatus: { $exists: false } },
        { invoiceEmailStatus: 'sending', invoiceEmailClaimedAt: { $lt: stale } },
      ] };

  const order = await Order.findOneAndUpdate(
    { _id: orderId, paymentStatus: 'paid', ...canClaim },
    {
      $set: { invoiceEmailStatus: 'sending', invoiceEmailClaimedAt: new Date(), invoiceEmailError: null },
      $inc: { invoiceEmailAttempts: 1 },
    },
    { new: true }
  ).populate('user', 'name email');

  if (!order) {
    const current = await Order.findById(orderId).select('status invoiceEmailStatus invoiceEmailSentAt');
    return { sent: false, skipped: true, status: current ? current.invoiceEmailStatus : null };
  }

  try {
    if (!order.user || !order.user.email) throw new Error('Customer email is missing');

    const pdf = await generateOrderInvoice(order, store);
    const emailResult = await sendEmail({
      email: order.user.email,
      subject: `فاتورة طلب الشراء رقم ${order.orderNumber}`,
      message: `مرحبًا ${order.shippingAddress.fullName}\n\nتم استلام دفعك لطلبك رقم ${order.orderNumber}. تجد الفاتورة مرفقة بصيغة PDF.\n\nشكرًا لثقتك بنا.`,
      html: `<div dir="rtl" style="font-family:Arial,sans-serif;line-height:1.8"><h2>مرحبًا ${escapeHtml(order.shippingAddress.fullName)}</h2><p>تم استلام دفعك لطلبك رقم <strong>${escapeHtml(order.orderNumber)}</strong>.</p><p>تجد الفاتورة مرفقة بصيغة PDF.</p><p>شكرًا لثقتك بنا.</p></div>`,
      attachments: [{
        filename: `invoice-${order.orderNumber}.pdf`,
        content: pdf,
        contentType: 'application/pdf',
      }],
    });
    if (!emailResult || emailResult.skipped) throw new Error('SMTP is not configured; the invoice email was not sent');

    await Order.updateOne(
      { _id: order._id, invoiceEmailStatus: 'sending' },
      { $set: { invoiceEmailStatus: 'sent', invoiceEmailSentAt: new Date(), invoiceEmailError: null } }
    );
    return { sent: true, email: order.user.email };
  } catch (err) {
    await Order.updateOne(
      { _id: order._id, invoiceEmailStatus: 'sending' },
      { $set: { invoiceEmailStatus: 'failed', invoiceEmailError: String(err.message || 'Invoice email failed').slice(0, 500) } }
    );
    console.error(`Order invoice email failed for ${order.orderNumber}:`, err.message);
    return { sent: false, error: err.message };
  }
};

function escapeHtml(value) {
  return String(value || '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[char]));
}
