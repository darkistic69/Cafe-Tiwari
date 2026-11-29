import { appendFile, mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
// Vercel serverless functions have a read-only project directory. Use /tmp there.
// Orders in /tmp are temporary and disappear when the function restarts.
const isServerless = Boolean(process.env.VERCEL || process.env.VERCEL_ENV);
const dataDir = isServerless ? join(process.env.TMPDIR || '/tmp', 'nova-kitchen-data') : join(root, 'data');
const ordersFile = join(dataDir, 'orders.json');
const notificationLog = join(dataDir, 'notifications.log');

let orders = [];
let queue = Promise.resolve();

export async function initStore() {
  await mkdir(dataDir, { recursive: true });
  try {
    const parsed = JSON.parse(await readFile(ordersFile, 'utf8'));
    orders = Array.isArray(parsed?.orders) ? parsed.orders : [];
  } catch (error) {
    if (error?.code !== 'ENOENT') console.error('[store] Could not read orders.json:', error.message);
    orders = [];
  }
}

async function persist() {
  const tmp = `${ordersFile}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify({ orders }, null, 2), 'utf8');
  await rename(tmp, ordersFile);
}

/** Serialize all writes so concurrent orders cannot overwrite each other. */
export function mutate(fn) {
  const run = async () => {
    const result = await fn(orders);
    await persist();
    return result;
  };
  const next = queue.then(run, run);
  queue = next.catch(() => {});
  return next;
}

export function allOrders() {
  return orders.slice().sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function getOrder(id) {
  return orders.find((order) => order.id === id) || null;
}

export function findByProviderOrder(providerOrderId) {
  return orders.find((order) => order.payment?.providerOrderId === providerOrderId) || null;
}

export async function logNotification(order, channel, status, detail) {
  const entry = {
    at: new Date().toISOString(),
    orderId: order.id,
    channel,
    status,
    detail,
  };
  try {
    await appendFile(notificationLog, `${JSON.stringify(entry)}\n`, 'utf8');
  } catch (error) {
    console.error('[store] Could not write notification log:', error.message);
  }
  await mutate((list) => {
    const target = list.find((item) => item.id === order.id);
    if (target) {
      if (!Array.isArray(target.notifications)) target.notifications = [];
      target.notifications.push(entry);
    }
    return entry;
  });
  return entry;
}
