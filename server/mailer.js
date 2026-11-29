import nodemailer from 'nodemailer';
import { BRAND, config } from './config.js';
import { rupees } from './pricing.js';
import { logNotification } from './store.js';

const mail = config.mail;
const transporter =
  mail.host && mail.user && mail.pass
    ? nodemailer.createTransport({
        host: mail.host,
        port: mail.port,
        secure: mail.secure,
        auth: { user: mail.user, pass: mail.pass },
      })
    : null;

export function emailConfigured() {
  return Boolean(transporter && mail.ownerEmail);
}

function esc(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function row(label, value) {
  return `<tr><td class="k">${esc(label)}</td><td class="v">${esc(value || '—')}</td></tr>`;
}

function section(title, rows) {
  return `<h3>${esc(title)}</h3><table class="kv">${rows.join('')}</table>`;
}

function address(order) {
  const c = order.customer;
  return [c.addressLine1, c.addressLine2, c.city, c.pincode, c.landmark && `Near: ${c.landmark}`]
    .filter(Boolean)
    .join(', ');
}

export function formatOrder(order) {
  const subject = `NEW ORDER ${order.id} — ${rupees(order.totals.amountPaise)} — ${order.customer.name}`;

  const text = [
    '='.repeat(64),
    `${BRAND.name}  //  NEW ORDER`,
    '='.repeat(64),
    `Order ID      : ${order.id}`,
    `Placed at     : ${order.createdAt}`,
    `Status        : ${order.status}`,
    `Amount        : ${rupees(order.totals.amountPaise)}`,
    '',
    'CUSTOMER',
    '-'.repeat(64),
    `Name          : ${order.customer.name}`,
    `Phone         : ${order.customer.phone}`,
    `Email         : ${order.customer.email}`,
    '',
    'DELIVERY',
    '-'.repeat(64),
    `Address       : ${address(order)}`,
    `Date          : ${order.customer.deliveryDate}`,
    `Time slot     : ${order.customer.deliverySlot}`,
    `Instructions  : ${order.customer.instructions || '—'}`,
    '',
    'ITEMS',
    '-'.repeat(64),
    ...order.items.map((item) => `${item.qty} x ${item.name} @ ${rupees(item.unitPaise)} = ${rupees(item.linePaise)}`),
    ...(order.freeDrinks.count
      ? [`${order.freeDrinks.count} x FREE ${order.freeDrinks.name} = ${rupees(0)} (promo)`]
      : []),
    `Subtotal      : ${rupees(order.totals.itemPaise)}`,
    `Free value    : ${rupees(order.totals.freeValuePaise)}`,
    `TOTAL PAID    : ${rupees(order.totals.amountPaise)}`,
    '',
    'PAYMENT',
    '-'.repeat(64),
    `Mode          : ${order.payment.mode}`,
    `Method        : ${order.payment.method || '—'}`,
    `Provider order: ${order.payment.providerOrderId || '—'}`,
    `Payment ID    : ${order.payment.paymentId || '—'}`,
    `Signature     : ${order.payment.signature || '—'}`,
    '',
    `Ops console: ${config.publicUrl}/admin`,
  ].join('\n');

  const itemRows = order.items
    .map(
      (item) =>
        `<tr><td>${esc(item.qty)} × ${esc(item.name)}</td><td>${esc(rupees(item.unitPaise))}</td><td>${esc(rupees(item.linePaise))}</td></tr>`,
    )
    .join('');
  const freeRow = order.freeDrinks.count
    ? `<tr class="free"><td>${order.freeDrinks.count} × FREE ${esc(order.freeDrinks.name)}</td><td>${rupees(0)}</td><td>${rupees(0)}</td></tr>`
    : '';

  const html = `<!doctype html>
<html><body style="margin:0;background:#070a0f;color:#dfe9f2;font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;">
<div style="max-width:680px;margin:0 auto;padding:24px;">
  <div style="border:1px solid #1d3440;padding:20px;background:#0b1118;">
    <div style="color:#7df9ff;font-size:13px;letter-spacing:3px;">${esc(BRAND.name)}</div>
    <div style="font-size:26px;margin-top:8px;">NEW ORDER // ${esc(order.id)}</div>
    <div style="color:#8aa0b0;font-size:12px;margin-top:6px;">${esc(order.createdAt)} · ${esc(rupees(order.totals.amountPaise))} · ${esc(order.status)}</div>
  </div>
  <div style="border:1px solid #1d3440;border-top:0;padding:20px;background:#0b1118;">
    ${section('CUSTOMER', [
      row('Name', order.customer.name),
      row('Phone', order.customer.phone),
      row('Email', order.customer.email),
    ])}
    ${section('DELIVERY', [
      row('Address', address(order)),
      row('Date', order.customer.deliveryDate),
      row('Time slot', order.customer.deliverySlot),
      row('Instructions', order.customer.instructions),
    ])}
    <h3>ITEMS</h3>
    <table class="kv" style="width:100%;border-collapse:collapse;">
      <thead><tr><th align="left">Item</th><th align="left">Rate</th><th align="left">Total</th></tr></thead>
      <tbody>${itemRows}${freeRow}</tbody>
    </table>
    ${section('TOTALS', [
      row('Items subtotal', rupees(order.totals.itemPaise)),
      row('Free drink value', rupees(order.totals.freeValuePaise)),
      row('Amount paid', rupees(order.totals.amountPaise)),
    ])}
    ${section('PAYMENT', [
      row('Mode', order.payment.mode),
      row('Method', order.payment.method),
      row('Provider order', order.payment.providerOrderId),
      row('Payment ID', order.payment.paymentId),
      row('Signature', order.payment.signature),
    ])}
    <p style="color:#8aa0b0;font-size:12px;margin-top:24px;">Full order data is also in the ops console: ${esc(config.publicUrl)}/admin</p>
  </div>
</div>
<style>
  h3 { color:#7df9ff;font-size:12px;letter-spacing:2px;margin:22px 0 8px;font-weight:500; }
  .kv { width:100%;border-collapse:collapse;font-size:13px; }
  .kv td { padding:5px 8px;border-bottom:1px solid #16232d;vertical-align:top; }
  .kv .k { color:#7f97a6;width:150px; }
  .kv .v { color:#e7f3fa;word-break:break-word; }
  .free { color:#7df9ff; }
  th { color:#7f97a6;font-size:11px;font-weight:500;border-bottom:1px solid #1d3440;padding:5px 8px; }
</style>
</body></html>`;

  return { subject, text, html };
}

export async function notifyOwner(order) {
  const message = formatOrder(order);
  if (emailConfigured()) {
    try {
      await transporter.sendMail({
        from: mail.from || mail.user,
        to: mail.ownerEmail,
        subject: message.subject,
        text: message.text,
        html: message.html,
      });
      await logNotification(order, 'email', 'sent', mail.ownerEmail);
      return { delivered: true, detail: mail.ownerEmail };
    } catch (error) {
      await logNotification(order, 'email', 'failed', error.message);
      console.error('[mail] Could not send owner alert:', error.message);
      return { delivered: false, detail: error.message };
    }
  }

  console.log(`\n[owner alert — email not configured]\n${message.text}\n`);
  await logNotification(order, 'log', 'written', 'data/notifications.log');
  return { delivered: false, detail: 'Email not configured; written to data/notifications.log' };
}
