import { randomBytes } from 'node:crypto';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';

import { BRAND, MENU, FREE_DRINKS, PROMO, config, startupWarnings } from './config.js';
import { buildQuote, rupees } from './pricing.js';
import { normalizeCustomer, availableSlots } from './validation.js';
import { initStore, mutate, allOrders, getOrder, findByProviderOrder } from './store.js';
import {
  createOrder,
  verifyPaymentSignature,
  verifyWebhookSignature,
  fetchPayment,
} from './razorpay.js';
import { notifyOwner, emailConfigured } from './mailer.js';
import { checkPassword, setAdminCookie, clearAdminCookie, requireAdmin } from './auth.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const publicDir = join(root, 'public');
const app = express();
app.disable('x-powered-by');

app.use((req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self' https://checkout.razorpay.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: https://checkout.razorpay.com; font-src 'self' data:; connect-src 'self' https://api.razorpay.com https://checkout.razorpay.com; frame-src https://checkout.razorpay.com https://api.razorpay.com; object-src 'none'; base-uri 'self'; form-action 'self'",
  );
  next();
});

// Razorpay sends a raw JSON body that must be signed byte-for-byte.
app.post('/api/webhooks/razorpay', express.raw({ type: 'application/json', limit: '1mb' }), webhookHandler);

app.use(express.json({ limit: '32kb' }));

const attempts = new Map();
function limiter(name, max, windowMs) {
  return (req, res, next) => {
    const key = `${name}:${req.ip || 'unknown'}`;
    const now = Date.now();
    let record = attempts.get(key);
    if (!record || now > record.reset) {
      record = { count: 0, reset: now + windowMs };
    }
    record.count += 1;
    attempts.set(key, record);
    if (attempts.size > 5000) {
      for (const [k, value] of attempts) if (now > value.reset) attempts.delete(k);
    }
    if (record.count > max) {
      return res.status(429).json({ error: 'Too many attempts. Please try again shortly.' });
    }
    return next();
  };
}

function makeOrderId() {
  const date = new Date().toISOString().slice(0, 10).replaceAll('-', '');
  return `NV-${date}-${randomBytes(3).toString('hex').toUpperCase()}`;
}

async function updateOrder(id, updater) {
  return mutate((list) => {
    const order = list.find((item) => item.id === id);
    if (!order) throw new Error(`Order ${id} not found.`);
    updater(order);
    order.updatedAt = new Date().toISOString();
    return order;
  });
}

async function markPaid(order, paymentInfo) {
  let changed = false;
  await updateOrder(order.id, (current) => {
    if (current.status === 'paid') return;
    if (current.status !== 'awaiting_payment') {
      throw new Error(`Order ${current.id} cannot be paid from status ${current.status}.`);
    }
    current.status = 'paid';
    current.paidAt = new Date().toISOString();
    current.payment = { ...current.payment, ...paymentInfo };
    current.timeline.push({
      at: current.paidAt,
      event: 'payment_confirmed',
      detail: `${paymentInfo.method || 'payment'} confirmed for ${rupees(current.totals.amountPaise)}.`,
    });
    changed = true;
  });

  if (changed) {
    await notifyOwner(getOrder(order.id));
  }
  return getOrder(order.id);
}

async function markFailed(order, reason) {
  await updateOrder(order.id, (current) => {
    if (current.status === 'paid' || current.status === 'failed') return;
    current.status = 'failed';
    current.timeline.push({ at: new Date().toISOString(), event: 'payment_failed', detail: String(reason).slice(0, 300) });
  });
  return getOrder(order.id);
}

async function webhookHandler(req, res) {
  const raw = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
  if (!verifyWebhookSignature(raw, req.headers['x-razorpay-signature'])) {
    return res.status(401).json({ error: 'Invalid webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(raw);
  } catch {
    return res.status(400).json({ error: 'Invalid JSON.' });
  }

  const event = payload.event || '';
  const payment = payload?.payload?.payment?.entity;
  if (!payment?.order_id) return res.json({ received: true, ignored: true });

  const order = findByProviderOrder(payment.order_id);
  if (!order) return res.json({ received: true, ignored: true });

  if (event === 'payment.captured' || event === 'order.paid') {
    if (!['card', 'upi'].includes(payment.method)) {
      await markFailed(order, `Unsupported payment method from webhook: ${payment.method}`);
      return res.json({ received: true, rejected: 'unsupported_method' });
    }
    if (Number(payment.amount) !== order.totals.amountPaise) {
      await markFailed(order, `Amount mismatch from webhook: ${payment.amount}`);
      return res.json({ received: true, rejected: 'amount_mismatch' });
    }
    await markPaid(order, {
      paymentId: payment.id,
      method: payment.method,
      signature: null,
      amountPaise: Number(payment.amount),
      source: 'webhook',
    });
  } else if (event === 'payment.failed') {
    await markFailed(order, payment.error_description || payment.description || 'Payment failed.');
  }

  return res.json({ received: true });
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

app.get('/api/config', (req, res) => {
  res.json({
    brand: BRAND,
    menu: MENU,
    freeDrinks: FREE_DRINKS,
    promo: PROMO,
    slots: availableSlots(),
    payments: {
      mode: config.payments.mode,
      keyId: config.payments.keyId,
    },
    emailConfigured: emailConfigured(),
  });
});

app.post('/api/orders', limiter('orders', 25, 10 * 60 * 1000), async (req, res, next) => {
  try {
    const quote = buildQuote(req.body?.cart, req.body?.flavor);
    const customer = normalizeCustomer(req.body?.customer);
    const order = {
      id: makeOrderId(),
      status: 'awaiting_payment',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      paidAt: null,
      items: quote.lines,
      freeDrinks: {
        count: quote.freeCount,
        flavor: quote.flavor,
        name: quote.flavorName,
      },
      totals: {
        itemPaise: quote.itemPaise,
        freeValuePaise: quote.freeValuePaise,
        amountPaise: quote.amountPaise,
        paidCount: quote.paidCount,
        promo: quote.promo,
      },
      customer,
      payment: {
        mode: config.payments.mode,
        providerOrderId: null,
        paymentId: null,
        signature: null,
        method: null,
        amountPaise: quote.amountPaise,
      },
      timeline: [
        { at: new Date().toISOString(), event: 'created', detail: 'Delivery details saved. Awaiting payment.' },
      ],
      notifications: [],
    };

    await mutate((list) => {
      list.push(order);
      return order;
    });

    if (config.payments.mode === 'demo') {
      const providerOrderId = `demo_${order.id}`;
      await updateOrder(order.id, (current) => {
        current.payment.providerOrderId = providerOrderId;
      });
      return res.status(201).json({
        orderId: order.id,
        amountPaise: order.totals.amountPaise,
        mode: 'demo',
        providerOrderId,
        keyId: '',
      });
    }

    try {
      const providerOrder = await createOrder({
        amountPaise: order.totals.amountPaise,
        receipt: order.id,
        notes: {
          local_order_id: order.id,
          customer_phone: customer.phone,
        },
      });
      await updateOrder(order.id, (current) => {
        current.payment.providerOrderId = providerOrder.id;
      });
      return res.status(201).json({
        orderId: order.id,
        amountPaise: order.totals.amountPaise,
        mode: 'razorpay',
        providerOrderId: providerOrder.id,
        keyId: config.payments.keyId,
      });
    } catch (error) {
      await markFailed(order, `Could not create payment order: ${error.message}`);
      return res.status(502).json({ error: 'Payment gateway is unavailable. Please try again.' });
    }
  } catch (error) {
    return next(error);
  }
});

app.post('/api/orders/:id/verify', limiter('verify', 25, 10 * 60 * 1000), async (req, res, next) => {
  try {
    const order = getOrder(req.params.id);
    if (!order) return res.status(404).json({ error: 'Order not found.' });
    if (order.status === 'paid') {
      return res.json({ ok: true, alreadyPaid: true, orderId: order.id });
    }
    if (order.status !== 'awaiting_payment') {
      return res.status(409).json({ error: 'This order can no longer be paid.' });
    }

    if (config.payments.mode === 'demo') {
      if (req.body?.demo !== true) {
        return res.status(400).json({ error: 'Demo confirmation required.' });
      }
      const paid = await markPaid(order, {
        paymentId: `demo_${order.id}`,
        method: 'demo',
        signature: null,
        amountPaise: order.totals.amountPaise,
        source: 'demo',
      });
      return res.json({ ok: true, orderId: paid.id, amountPaise: paid.totals.amountPaise });
    }

    const { razorpay_order_id, razorpay_payment_id, razorpay_signature } = req.body || {};
    if (
      razorpay_order_id !== order.payment.providerOrderId ||
      !razorpay_payment_id ||
      !verifyPaymentSignature({ razorpayOrderId: razorpay_order_id, razorpayPaymentId: razorpay_payment_id, signature: razorpay_signature })
    ) {
      await markFailed(order, 'Payment signature verification failed.');
      return res.status(400).json({ error: 'Payment verification failed.' });
    }

    const payment = await fetchPayment(razorpay_payment_id);
    if (payment.order_id !== order.payment.providerOrderId || Number(payment.amount) !== order.totals.amountPaise) {
      await markFailed(order, 'Payment details did not match the order.');
      return res.status(400).json({ error: 'Payment details did not match the order.' });
    }
    if (!['card', 'upi'].includes(payment.method)) {
      await markFailed(order, `Unsupported payment method: ${payment.method}`);
      return res.status(400).json({ error: 'Only card and UPI payments are accepted.' });
    }
    if (!['captured', 'authorized'].includes(payment.status)) {
      await markFailed(order, `Payment not confirmed: ${payment.status}`);
      return res.status(400).json({ error: 'Payment was not confirmed by the gateway.' });
    }

    const paid = await markPaid(order, {
      paymentId: payment.id,
      method: payment.method,
      signature: razorpay_signature,
      amountPaise: Number(payment.amount),
      source: 'checkout',
    });
    return res.json({ ok: true, orderId: paid.id, amountPaise: paid.totals.amountPaise });
  } catch (error) {
    return next(error);
  }
});

app.get('/api/orders/:id', (req, res) => {
  const order = getOrder(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  return res.json({
    id: order.id,
    status: order.status,
    createdAt: order.createdAt,
    paidAt: order.paidAt,
    totals: order.totals,
    items: order.items,
    freeDrinks: order.freeDrinks,
    payment: { mode: order.payment.mode, method: order.payment.method },
  });
});

// ---------------------------------------------------------------------------
// Admin API
// ---------------------------------------------------------------------------

app.post('/api/admin/login', limiter('login', 6, 15 * 60 * 1000), (req, res) => {
  if (!checkPassword(req.body?.password)) {
    return res.status(401).json({ error: 'Incorrect password.' });
  }
  setAdminCookie(res);
  return res.json({ ok: true });
});

app.post('/api/admin/logout', (req, res) => {
  clearAdminCookie(res);
  return res.json({ ok: true });
});

app.get('/api/admin/session', requireAdmin, (req, res) => res.json({ ok: true }));

app.get('/api/admin/orders', requireAdmin, (req, res) => {
  res.json({ orders: allOrders(), emailConfigured: emailConfigured() });
});

function csvCell(value) {
  return `"${String(value ?? '').replaceAll('"', '""')}"`;
}

app.get('/api/admin/orders.csv', requireAdmin, (req, res) => {
  const header = [
    'Order ID', 'Created', 'Status', 'Paid At', 'Name', 'Phone', 'Email',
    'Address', 'City', 'PIN', 'Delivery Date', 'Slot', 'Instructions',
    'Paid Items', 'Free Drinks', 'Free Flavor', 'Amount (INR)',
    'Payment Mode', 'Payment Method', 'Payment ID',
  ];
  const rows = allOrders().map((order) => [
    order.id, order.createdAt, order.status, order.paidAt,
    order.customer.name, order.customer.phone, order.customer.email,
    [order.customer.addressLine1, order.customer.addressLine2, order.customer.landmark].filter(Boolean).join(' '),
    order.customer.city, order.customer.pincode, order.customer.deliveryDate, order.customer.deliverySlot,
    order.customer.instructions, order.totals.paidCount, order.freeDrinks.count, order.freeDrinks.name,
    (order.totals.amountPaise / 100).toFixed(2), order.payment.mode, order.payment.method, order.payment.paymentId,
  ]);
  const csv = [header, ...rows].map((row) => row.map(csvCell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', 'attachment; filename="nova-orders.csv"');
  res.send(`\uFEFF${csv}`);
});

app.use('/api', (req, res) => res.status(404).json({ error: 'Not found.' }));

// ---------------------------------------------------------------------------
// Pages
// ---------------------------------------------------------------------------

app.get('/', (req, res) => res.sendFile(join(publicDir, 'index.html')));
app.get('/admin', (req, res) => res.sendFile(join(publicDir, 'admin.html')));
app.use(express.static(publicDir, { index: false, maxAge: 0 }));

app.use((error, req, res, next) => {
  console.error('[error]', error);
  if (res.headersSent) return next(error);
  const status = error.status || 500;
  return res.status(status).json({
    error: status === 500 ? 'Something went wrong. Please try again.' : error.message,
  });
});

await initStore();

// Export the Express app so it can be used by Vercel's serverless handler.
export { app };

const isMain = process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  app.listen(config.port, () => {
    console.log(`\n${BRAND.name} running at ${config.publicUrl}`);
    console.log(`Admin console: ${config.publicUrl}/admin`);
    for (const warning of startupWarnings()) console.warn(`[setup] ${warning}`);
  });
}
