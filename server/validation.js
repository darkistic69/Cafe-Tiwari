const NAME_RE = /^[\p{L}\p{M} .'-]{2,80}$/u;
const PHONE_RE = /^[6-9]\d{9}$/;
const PINCODE_RE = /^\d{6}$/;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const SLOTS = [
  '12:00 - 13:00',
  '13:00 - 14:00',
  '18:00 - 19:00',
  '19:00 - 20:00',
  '20:00 - 21:00',
  'ASAP',
];

function clean(value, max = 200) {
  return typeof value === 'string' ? value.trim().slice(0, max) : '';
}

export class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
    this.status = 400;
  }
}

function fail(message) {
  throw new ValidationError(message);
}

export function normalizeCustomer(raw) {
  if (!raw || typeof raw !== 'object') fail('Delivery details are required.');

  const customer = {
    name: clean(raw.name, 80),
    phone: clean(raw.phone, 15).replace(/[\s-]/g, ''),
    email: clean(raw.email, 120).toLowerCase(),
    addressLine1: clean(raw.addressLine1, 160),
    addressLine2: clean(raw.addressLine2, 160),
    city: clean(raw.city, 80),
    pincode: clean(raw.pincode, 6),
    landmark: clean(raw.landmark, 120),
    instructions: clean(raw.instructions, 500),
    deliveryDate: clean(raw.deliveryDate, 10),
    deliverySlot: clean(raw.deliverySlot, 20),
  };

  if (!NAME_RE.test(customer.name)) fail('Enter a valid full name (2-80 letters).');
  if (!PHONE_RE.test(customer.phone)) fail('Enter a valid 10-digit Indian mobile number.');
  if (!EMAIL_RE.test(customer.email)) fail('Enter a valid email address.');
  if (customer.addressLine1.length < 5) fail('Enter a complete street address.');
  if (customer.city.length < 2) fail('Enter a city.');
  if (!PINCODE_RE.test(customer.pincode)) fail('Enter a valid 6-digit PIN code.');

  if (!DATE_RE.test(customer.deliveryDate)) fail('Choose a delivery date.');
  const chosen = new Date(`${customer.deliveryDate}T00:00:00Z`);
  if (Number.isNaN(chosen.getTime())) fail('Choose a valid delivery date.');
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const maxDate = new Date(today.getTime() + 14 * 24 * 60 * 60 * 1000);
  if (chosen < today || chosen > maxDate) fail('Choose a delivery date within the next 14 days.');

  if (!SLOTS.includes(customer.deliverySlot)) fail('Choose a valid delivery time slot.');

  return customer;
}

export function availableSlots() {
  return SLOTS.slice();
}
