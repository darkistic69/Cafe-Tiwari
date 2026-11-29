import { createHash, createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { config } from './config.js';

const COOKIE = 'nova_admin';
const MAX_AGE_MS = 12 * 60 * 60 * 1000;

function digest(value) {
  return createHash('sha256').update(String(value)).digest();
}

function safeEqual(a, b) {
  const left = Buffer.isBuffer(a) ? a : Buffer.from(String(a));
  const right = Buffer.isBuffer(b) ? b : Buffer.from(String(b));
  return left.length === right.length && timingSafeEqual(left, right);
}

function sign(body) {
  return createHmac('sha256', config.admin.sessionSecret).update(body).digest('base64url');
}

function issueToken() {
  const payload = Buffer.from(
    JSON.stringify({ exp: Date.now() + MAX_AGE_MS, nonce: randomBytes(12).toString('hex') }),
  ).toString('base64url');
  return `${payload}.${sign(payload)}`;
}

function readToken(req) {
  const cookie = req.headers.cookie || '';
  const match = cookie.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE}=`));
  return match ? decodeURIComponent(match.slice(COOKIE.length + 1)) : '';
}

function validToken(token) {
  const [payload, signature] = String(token).split('.');
  if (!payload || !signature || !safeEqual(signature, sign(payload))) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return Number(parsed.exp) > Date.now();
  } catch {
    return false;
  }
}

export function checkPassword(password) {
  return safeEqual(digest(password || ''), digest(config.admin.password));
}

export function setAdminCookie(res) {
  const parts = [
    `${COOKIE}=${issueToken()}`,
    'HttpOnly',
    'SameSite=Strict',
    'Path=/',
    `Max-Age=${Math.floor(MAX_AGE_MS / 1000)}`,
  ];
  if (config.publicUrl.startsWith('https://')) parts.push('Secure');
  res.setHeader('Set-Cookie', parts.join('; '));
}

export function clearAdminCookie(res) {
  res.setHeader('Set-Cookie', `${COOKIE}=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0`);
}

export function requireAdmin(req, res, next) {
  if (validToken(readToken(req))) return next();
  return res.status(401).json({ error: 'Not authenticated.' });
}
