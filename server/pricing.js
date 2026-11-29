import { MENU, FREE_DRINKS, PROMO } from './config.js';
import { ValidationError } from './validation.js';

const menuById = new Map(MENU.map((item) => [item.id, item]));

/**
 * Prices are always computed here. The browser sends only item ids and
 * quantities, never an amount.
 */
export function buildQuote(rawCart, rawFlavor) {
  if (!Array.isArray(rawCart) || rawCart.length === 0) {
    throw new ValidationError('Your cart is empty.');
  }
  if (rawCart.length > MENU.length) {
    throw new ValidationError('Too many lines in the cart.');
  }

  const seen = new Set();
  const lines = [];
  let paidCount = 0;

  for (const entry of rawCart) {
    const id = typeof entry?.id === 'string' ? entry.id : '';
    const qty = Number(entry?.qty);
    const item = menuById.get(id);

    if (!item) throw new ValidationError(`Unknown menu item: ${id || '(missing)'}.`);
    if (seen.has(id)) throw new ValidationError(`Duplicate menu item: ${item.name}.`);
    if (!Number.isInteger(qty) || qty < 1 || qty > 20) {
      throw new ValidationError(`Invalid quantity for ${item.name}.`);
    }

    seen.add(id);
    paidCount += qty;
    lines.push({
      id: item.id,
      name: item.name,
      qty,
      unitPaise: item.pricePaise,
      linePaise: item.pricePaise * qty,
    });
  }

  if (paidCount > 50) throw new ValidationError('A single order can contain at most 50 items.');

  const freeCount = Math.floor(paidCount / PROMO.buy) * PROMO.get;
  const flavor = FREE_DRINKS.some((drink) => drink.id === rawFlavor)
    ? rawFlavor
    : freeCount > 0
      ? FREE_DRINKS[0].id
      : null;
  const flavorName = FREE_DRINKS.find((drink) => drink.id === flavor)?.name || null;

  const itemPaise = lines.reduce((sum, line) => sum + line.linePaise, 0);
  const freeValuePaise = freeCount * 100;

  return {
    lines,
    paidCount,
    freeCount,
    flavor,
    flavorName,
    itemPaise,
    amountPaise: itemPaise,
    freeValuePaise,
    promo: { ...PROMO },
  };
}

export function rupees(paise) {
  return `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;
}
