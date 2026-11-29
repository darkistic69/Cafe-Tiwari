import dotenv from 'dotenv';
import { createHash } from 'node:crypto';

dotenv.config();

const env = process.env;
const vercelUrl = env.VERCEL_URL ? `https://${env.VERCEL_URL}` : '';
const hasRazorpayKeys = Boolean(env.RAZORPAY_KEY_ID && env.RAZORPAY_KEY_SECRET);
const demoRequested = String(env.DEMO_PAYMENTS ?? '').toLowerCase() === 'true';

export const BRAND = {
  name: env.BRAND_NAME || 'NOVA // KITCHEN',
  short: 'NOVA',
  tagline: 'FUEL FOR THE NEXT WORLD.',
  address: env.BRAND_ADDRESS || 'Sector 0, Orbital District, Earth',
  phone: env.BRAND_PHONE || '+91 00000 00000',
  email: 'orders@novakitchen.example',
};

// Ten paid items. Every item costs exactly one rupee.
export const MENU = [
  { id: 'ion-noodles',      name: 'ION NOODLES',       tag: 'GRAIN / 01', desc: 'Wok-tossed noodles, electric garlic, crisp greens.' },
  { id: 'quantum-curry',    name: 'QUANTUM CURRY',     tag: 'CURRY / 02', desc: 'Slow-simmered gravy with a warm, lingering spice.' },
  { id: 'nebula-biryani',   name: 'NEBULA BIRYANI',    tag: 'RICE / 03',  desc: 'Layered rice, saffron haze, cooling raita.' },
  { id: 'photon-pav-bhaji', name: 'PHOTON PAV BHAJI',  tag: 'CLASSIC / 04', desc: 'Buttery, hash-brown comfort with a soft pav.' },
  { id: 'orbit-dosai',      name: 'ORBIT DOSAI',       tag: 'CRISP / 05', desc: 'Golden fermented crepe, three chutneys.' },
  { id: 'plasma-paneer',    name: 'PLASMA PANEER',     tag: 'PROTEIN / 06', desc: 'Charred cubes in a bright tomato-cashew field.' },
  { id: 'comet-fried-rice', name: 'COMET FRIED RICE',  tag: 'RICE / 07',  desc: 'Smoky grains, egg, spring onion, quiet heat.' },
  { id: 'signal-samosas',   name: 'SIGNAL SAMOSAS',    tag: 'BITES / 08', desc: 'Two sharp triangles, flaky shell, spiced core.' },
  { id: 'halo-burger',      name: 'HALO BURGER',       tag: 'GRAIN / 09', desc: 'Toasted bun, crisp patty, signature sauce.' },
  { id: 'void-vada-pav',    name: 'VOID VADA PAV',     tag: 'CLASSIC / 10', desc: 'Mumbai staple, bold chutney, soft pav.' },
].map((item) => ({ ...item, pricePaise: 100 }));

export const FREE_DRINKS = [
  { id: 'ion-fizz',   name: 'ION FIZZ' },
  { id: 'cosmic-cola', name: 'COSMIC COLA' },
  { id: 'stellar-spritz', name: 'STELLAR SPRITZ' },
];

export const PROMO = { buy: 5, get: 1 };

export const config = {
  port: Number(env.PORT || 3000),
  publicUrl: env.PUBLIC_URL || vercelUrl || `http://localhost:${env.PORT || 3000}`,

  payments: {
    mode: demoRequested || !hasRazorpayKeys ? 'demo' : 'razorpay',
    keyId: env.RAZORPAY_KEY_ID || '',
    keySecret: env.RAZORPAY_KEY_SECRET || '',
    webhookSecret: env.RAZORPAY_WEBHOOK_SECRET || '',
  },

  mail: {
    ownerEmail: env.OWNER_EMAIL || '',
    host: env.SMTP_HOST || '',
    port: Number(env.SMTP_PORT || 587),
    secure: String(env.SMTP_SECURE || '').toLowerCase() === 'true',
    user: env.SMTP_USER || '',
    pass: env.SMTP_PASS || '',
    from: env.SMTP_FROM || '',
  },

  admin: {
    password: env.ADMIN_PASSWORD || 'change-this-admin-password',
    sessionSecret:
      env.SESSION_SECRET ||
      createHash('sha256').update(`${env.ADMIN_PASSWORD || 'change-this-admin-password'}:nova-session`).digest('hex'),
  },
};

export function startupWarnings() {
  const warnings = [];
  if (config.payments.mode === 'demo') {
    warnings.push('DEMO PAYMENTS ON — no real money will be charged. Set DEMO_PAYMENTS=false and add Razorpay keys to go live.');
  }
  if (!config.mail.host || !config.mail.user || !config.mail.pass || !config.mail.ownerEmail) {
    warnings.push('SMTP is not configured — owner alerts will be written to data/notifications.log and shown in the admin dashboard.');
  }
  if (config.admin.password === 'change-this-admin-password') {
    warnings.push('ADMIN_PASSWORD is still the default. Change it before exposing the site.');
  }
  if (config.payments.mode === 'razorpay' && !config.payments.webhookSecret) {
    warnings.push('RAZORPAY_WEBHOOK_SECRET is empty — webhook confirmations will be rejected. Add it in .env.');
  }
  return warnings;
}
