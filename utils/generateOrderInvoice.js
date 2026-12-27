
// pdfkit is loaded only when an invoice is generated (it needs Node 20.19+/22.12+ because of fontkit), so the API still starts on any Node
const path = require('path');

const FONT_REGULAR = path.join(__dirname, '../assets/fonts/Amiri-Regular.ttf');
const FONT_BOLD = path.join(__dirname, '../assets/fonts/Amiri-Bold.ttf');

const PAGE_WIDTH = 595.28;
const LEFT = 42;
const RIGHT = PAGE_WIDTH - 42;
const CONTENT_WIDTH = RIGHT - LEFT;

const money = (piasters, currency = 'EGP') =>
  `${(Number(piasters || 0) / 100).toFixed(2)} ${currency}`;

const localized = (value) =>
  value && (value.ar || value.en) ? (value.ar || value.en) : '-';

const hasArabic = (value) => /[\u0600-\u06FF]/.test(String(value || ''));

module.exports = (order, store = {}) =>
  new Promise((resolve, reject) => {
    const doc = new (require('pdfkit'))({
      size: 'A4',
      margins: { top: 38, bottom: 42, left: LEFT, right: 42 },
      bufferPages: true,
    });

    const chunks = [];
    const amount = (piasters) => money(piasters, store.currency); // the store currency comes from the environment

    doc.on('data', (chunk) => chunks.push(chunk));
    doc.on('error', reject);
    doc.on('end', () => resolve(Buffer.concat(chunks)));

    doc.registerFont('Amiri', FONT_REGULAR);
    doc.registerFont('Amiri-Bold', FONT_BOLD);

    // Arabic only: let PDFKit handle Arabic shaping and RTL.
    const rtlText = (value, x, y, width, options = {}) => {
      const { bold, size, color, align, ...rest } = options;

      doc
        .font(bold ? 'Amiri-Bold' : 'Amiri')
        .fontSize(size || 11)
        .fillColor(color || '#20252b')
        .text(String(value ?? '-'), x, y, {
          width,
          align: align || 'right',
          lineGap: 2,
          features: ['rtla', 'rlig', 'calt', 'kern', 'liga'],
          ...rest,
        });
    };

    // English, email, codes, dates and prices: always LTR.
    const ltrText = (value, x, y, width, options = {}) => {
      const { bold, size, color, align, ...rest } = options;

      doc
        .font(bold ? 'Amiri-Bold' : 'Amiri')
        .fontSize(size || 10)
        .fillColor(color || '#20252b')
        .text(String(value ?? '-'), x, y, {
          width,
          align: align || 'left',
          lineGap: 2,
          ...rest,
        });
    };

    // Draw a localized product/name value using its actual writing direction.
    const valueText = (value, x, y, width, options = {}) => {
      if (hasArabic(value)) {
        rtlText(value, x, y, width, options);
      } else {
        ltrText(value, x, y, width, options);
      }
    };

    const customer = order.shippingAddress || {};
    const date = new Date(order.createdAt || Date.now()).toLocaleString(
      'en-GB',
      { timeZone: 'Africa/Cairo' }
    );

    // Header
    doc.roundedRect(LEFT, 36, CONTENT_WIDTH, 88, 9).fill('#f3f5f7');

    // Store name
    valueText(store.name || 'Store', LEFT + 14, 47, CONTENT_WIDTH - 28, { size: 21, bold: true, color: '#17212b' });

    rtlText('فاتورة طلب شراء', LEFT + 14, 78, CONTENT_WIDTH - 28, {
      size: 15,
      bold: true,
      color: '#526171',
    });

    // Order number: separate from Arabic label
    rtlText('رقم الطلب:', 330, 101, 175, { size: 10 });
    ltrText(order.orderNumber, LEFT + 10, 101, 240, { size: 10 });

    let y = 142;

    rtlText('بيانات العميل', LEFT, y, CONTENT_WIDTH, {
      size: 14,
      bold: true,
    });

    y += 25;

    // Customer information: Arabic labels and separate values.
    const customerRows = [
      { label: 'الاسم:', value: customer.fullName },
      { label: 'رقم الهاتف:', value: customer.phone },
      { label: 'تاريخ الطلب:', value: date },
      {
        label: 'العنوان:',
        value: [
          customer.governorate,
          customer.city,
          customer.street,
          customer.details,
          customer.landmark,
        ].filter(Boolean).join(' - ') || '-',
      },
    ];

    customerRows.forEach((row) => {
      rtlText(row.label, 330, y, 175, { size: 10 });
      valueText(row.value, LEFT + 10, y, 240, { size: 10 });
      y += 20;
    });

    // Email on its own LTR line.
    rtlText('البريد الإلكتروني:', 330, y, 175, { size: 10 });
    ltrText(order.user?.email || '-', LEFT + 10, y, 240, { size: 10 });

    y += 30;

    rtlText('تفاصيل المنتجات', LEFT, y, CONTENT_WIDTH, {
      size: 14,
      bold: true,
    });

    y += 25;

    const drawTableHeader = () => {
      doc.roundedRect(LEFT, y, CONTENT_WIDTH, 27, 4).fill('#e9edf1');

      rtlText('المنتج', 330, y + 4, 180, {
        size: 10,
        bold: true,
      });

      ltrText('SKU', 260, y + 4, 65, {
        size: 9,
        bold: true,
        align: 'center',
      });

      rtlText('الكمية', 205, y + 4, 50, {
        size: 10,
        bold: true,
        align: 'center',
      });

      ltrText('Unit Price', 125, y + 4, 75, {
        size: 8,
        bold: true,
        align: 'center',
      });

      ltrText('Total', 48, y + 4, 72, {
        size: 8,
        bold: true,
        align: 'center',
      });

      y += 34;
    };

    drawTableHeader();

    (order.items || []).forEach((item) => {
      const rowHeight = 34;

      if (y + rowHeight > 735) {
        doc.addPage();
        y = 42;
        drawTableHeader();
      }

      doc
        .moveTo(LEFT, y + rowHeight - 2)
        .lineTo(RIGHT, y + rowHeight - 2)
        .strokeColor('#e5e8eb')
        .stroke();

      valueText(localized(item.name), 330, y, 180, { size: 10 });

      ltrText(item.sku, 260, y, 65, {
        size: 9,
        align: 'center',
      });

      ltrText(item.quantity, 205, y, 50, {
        size: 10,
        align: 'center',
      });

      ltrText(amount(item.unitPrice), 125, y, 75, {
        size: 8,
        align: 'center',
      });

      ltrText(amount(item.lineTotal), 48, y, 72, {
        size: 8,
        align: 'center',
      });

      y += rowHeight;
    });

    // Totals
    y += 14;

    const totals = [
      ['الإجمالي قبل الشحن', amount(order.subtotal)],
      ['الشحن', amount(order.shippingFee)],
    ];
    totals.forEach(([label, amount]) => {
      rtlText(label, 300, y, 205, { size: 11 });
      ltrText(amount, LEFT, y, 230, { size: 10 });
      y += 22;
    });

    doc.roundedRect(LEFT, y, CONTENT_WIDTH, 34, 5).fill('#17212b');

    rtlText('الإجمالي النهائي', 300, y + 5, 205, {
      size: 14,
      bold: true,
      color: '#ffffff',
    });

    ltrText(amount(order.total), LEFT, y + 5, 230, {
      size: 13,
      bold: true,
      color: '#ffffff',
    });

    y += 52;

    // Payment information
    rtlText('طريقة الدفع:', 330, y, 175, { size: 10 });
    rtlText(
      order.paymentMethod === 'cash_on_delivery'
        ? 'الدفع عند الاستلام'
        : String(order.paymentMethod || '-'),
      LEFT + 10,
      y,
      240,
      { size: 10 }
    );

    y += 20;

    rtlText('حالة الدفع:', 330, y, 175, { size: 10 });
    rtlText(
      order.paymentStatus === 'paid' ? 'تم الدفع' : 'غير مدفوع',
      LEFT + 10,
      y,
      240,
      { size: 10 }
    );

    y += 20;

    if (order.paymentStatus === 'paid') {
      rtlText('المبلغ المدفوع:', 330, y, 175, { size: 10 });
      ltrText(amount(order.paidAmount), LEFT + 10, y, 240, {
        size: 10,
      });
      y += 22;
    }

    if (order.notes) {
      rtlText('ملاحظات الطلب:', 330, y, 175, { size: 10 });
      valueText(order.notes, LEFT + 10, y, 240, { size: 10 });
      y += 25;
    }

    rtlText('شكرًا لثقتكم بنا', LEFT, y, CONTENT_WIDTH, {
      size: 14,
      bold: true,
      color: '#526171',
    });

    y += 25;

    // Store contact information, each in its own direction.
    if (store.phone) {
      ltrText(`Phone: ${store.phone}`, LEFT, y, CONTENT_WIDTH, {
        size: 8,
        color: '#697582',
      });
      y += 15;
    }

    if (store.email) {
      ltrText(`Email: ${store.email}`, LEFT, y, CONTENT_WIDTH, {
        size: 8,
        color: '#697582',
      });
      y += 15;
    }

    if (store.address && (store.address.ar || store.address.en)) {
      valueText(localized(store.address), LEFT, y, CONTENT_WIDTH, {
        size: 8,
        color: '#697582',
      });
    }

    doc.end();
  });
