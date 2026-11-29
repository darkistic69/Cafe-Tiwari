import { createHmac, timingSafeEqual } from 'node:crypto';
import Razorpay from 'razorpay';
import { config } from './config.js';

const { keyId, keySecret, webhookSecret } = config.payments;
const client = keyId && keySecret ? new Razorpay({ key_id: keyId, key_secret: keySecret }) : null;

function hmacSha256(secret, data) {
  return createHmac('sha256', secret).update(data).digest('hex');
}

function matches(expected, received) {
  const a = Buffer.from(String(expected || ''));
  const b = Buffer.from(String(received || ''));
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function createOrder({ amountPaise, receipt, notes }) {
  if (!client) throw new Error('Razorpay is not configured.');
  return client.orders.create({
    amount: amountPaise,
    currency: 'INR',
    receipt,
    notes,
  });
}

export function verifyPaymentSignature({ razorpayOrderId, razorpayPaymentId, signature }) {
  if (!keySecret) return false;
  const body = `${razorpayOrderId}|${razorpayPaymentId}`;
  return matches(hmacSha256(keySecret, body), signature);
}

export function verifyWebhookSignature(rawBody, signature) {
  if (!webhookSecret || !signature) return false;
  return matches(hmacSha256(webhookSecret, rawBody), signature);
}

export async function fetchPayment(paymentId) {
  if (!client) throw new Error('Razorpay is not configured.');
  return client.payments.fetch(paymentId);
}
