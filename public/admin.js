(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const state = { orders: [], filter: 'all', selectedId: null };

  async function api(path, options = {}) {
    const response = await fetch(path, {
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
      ...options,
    });
    let body = {};
    try { body = await response.json(); } catch { /* empty body */ }
    if (!response.ok) throw new Error(body.error || `Request failed (${response.status}).`);
    return body;
  }

  function toast(message, isError = false) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.toggle('is-error', isError);
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { node.hidden = true; }, 3600);
  }

  function showDashboard() {
    $('#loginView').hidden = true;
    $('#dashboardView').hidden = false;
  }

  async function checkSession() {
    try {
      await api('/api/admin/session');
      showDashboard();
      await loadOrders();
      setInterval(loadOrders, 20000);
    } catch {
      $('#loginView').hidden = false;
      $('#dashboardView').hidden = true;
    }
  }

  async function login(event) {
    event.preventDefault();
    const form = event.currentTarget;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    $('#loginError').hidden = true;
    try {
      await api('/api/admin/login', {
        method: 'POST',
        body: JSON.stringify({ password: new FormData(form).get('password') }),
      });
      form.reset();
      showDashboard();
      await loadOrders();
      setInterval(loadOrders, 20000);
    } catch (error) {
      const node = $('#loginError');
      node.textContent = error.message || 'Could not sign in.';
      node.hidden = false;
    } finally {
      button.disabled = false;
    }
  }

  async function loadOrders() {
    try {
      const data = await api('/api/admin/orders');
      state.orders = data.orders || [];
      $('#syncState').textContent = `● SYNCED ${new Date().toLocaleTimeString('en-IN', { hour12: false })}`;
      $('#syncState').classList.remove('is-stale');
      render();
    } catch (error) {
      $('#syncState').textContent = '● OFFLINE';
      $('#syncState').classList.add('is-stale');
      toast(error.message || 'Could not refresh orders.', true);
    }
  }

  function money(paise) {
    return `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;
  }

  function stamp(value) {
    if (!value) return '—';
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return value;
    return date.toLocaleString('en-IN', { hour12: false, dateStyle: 'medium', timeStyle: 'short' });
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  function renderStats() {
    const paid = state.orders.filter((order) => order.status === 'paid');
    const awaiting = state.orders.filter((order) => order.status === 'awaiting_payment');
    const failed = state.orders.filter((order) => order.status === 'failed');
    const revenue = paid.reduce((sum, order) => sum + order.totals.amountPaise, 0);
    const freeDrinks = paid.reduce((sum, order) => sum + order.freeDrinks.count, 0);

    const stats = [
      ['PAID ORDERS', String(paid.length), false],
      ['REVENUE', money(revenue), true],
      ['AWAITING PAYMENT', String(awaiting.length), false],
      ['FAILED', String(failed.length), false],
      ['FREE DRINKS GIVEN', String(freeDrinks), false],
    ];

    const grid = $('#statGrid');
    grid.replaceChildren();
    stats.forEach(([label, value, accent]) => {
      const card = el('div', `stat${accent ? ' stat--accent' : ''}`);
      card.append(el('div', 'stat__label', label), el('div', 'stat__value', value));
      grid.appendChild(card);
    });
  }

  function renderTable() {
    const body = $('#ordersBody');
    body.replaceChildren();
    const filtered = state.orders.filter((order) => state.filter === 'all' || order.status === state.filter);
    $('#orderTotal').textContent = String(filtered.length);
    $('#emptyState').hidden = filtered.length > 0;

    filtered.forEach((order) => {
      const row = el('tr');
      row.dataset.id = order.id;
      if (state.selectedId === order.id) row.classList.add('is-selected');

      const statusClass = `status status--${order.status}`;
      const cells = [
        el('td', '', order.id),
        el('td', 'muted', stamp(order.createdAt)),
        el('td', '', `${order.customer.name}\n${order.customer.phone}`),
        el('td', '', `${order.totals.paidCount}${order.freeDrinks.count ? ` + ${order.freeDrinks.count} FREE` : ''}`),
        el('td', 'muted', `${order.customer.deliveryDate}\n${order.customer.deliverySlot}`),
        el('td', 'amount', money(order.totals.amountPaise)),
        el('td', 'muted', order.payment.method || order.payment.mode || '—'),
      ];

      cells.forEach((cell) => {
        cell.style.whiteSpace = 'pre-line';
        row.appendChild(cell);
      });

      const statusCell = el('td');
      statusCell.appendChild(el('span', statusClass, order.status.replaceAll('_', ' ').toUpperCase()));
      row.appendChild(statusCell);
      row.appendChild(el('td', 'expand-icon', '↗'));

      row.addEventListener('click', () => {
        state.selectedId = order.id;
        render();
        $('#detailPanel').scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
      body.appendChild(row);
    });
  }

  function detailRow(label, value) {
    const row = el('div', 'detail-row');
    row.append(el('span', '', label), el('span', '', value || '—'));
    return row;
  }

  function detailBlock(title, rows) {
    const block = el('div', 'detail-block');
    block.appendChild(el('h3', '', title));
    const grid = el('div', 'detail-rows');
    rows.forEach(([label, value]) => grid.appendChild(detailRow(label, value)));
    block.appendChild(grid);
    return block;
  }

  function renderDetail() {
    const panel = $('#detailPanel');
    panel.replaceChildren();
    const order = state.orders.find((item) => item.id === state.selectedId);
    if (!order) {
      panel.hidden = true;
      return;
    }
    panel.hidden = false;

    const head = el('div', 'detail-head');
    const heading = el('div');
    heading.append(el('p', 'kicker', '// FULL ORDER RECORD'), el('h2', '', order.id));
    const close = el('button', 'button button--ghost detail-close', 'CLOSE');
    close.type = 'button';
    close.addEventListener('click', () => {
      state.selectedId = null;
      render();
    });
    head.append(heading, close);
    panel.appendChild(head);

    const grid = el('div', 'detail-grid');

    grid.appendChild(detailBlock('CUSTOMER', [
      ['Name', order.customer.name],
      ['Phone', order.customer.phone],
      ['Email', order.customer.email],
    ]));

    grid.appendChild(detailBlock('DELIVERY', [
      ['Address line 1', order.customer.addressLine1],
      ['Address line 2', order.customer.addressLine2],
      ['City / PIN', `${order.customer.city} / ${order.customer.pincode}`],
      ['Landmark', order.customer.landmark],
      ['Date', order.customer.deliveryDate],
      ['Time slot', order.customer.deliverySlot],
      ['Instructions', order.customer.instructions],
    ]));

    const itemsBlock = el('div', 'detail-block');
    itemsBlock.appendChild(el('h3', '', 'ITEMS'));
    const table = el('table', 'detail-items');
    order.items.forEach((item) => {
      const tr = el('tr');
      tr.append(
        el('td', '', `${item.qty} × ${item.name}`),
        el('td', '', money(item.linePaise)),
      );
      table.appendChild(tr);
    });
    if (order.freeDrinks.count) {
      const tr = el('tr');
      tr.append(
        el('td', '', `${order.freeDrinks.count} × FREE ${order.freeDrinks.name}`),
        el('td', '', money(0)),
      );
      table.appendChild(tr);
    }
    itemsBlock.appendChild(table);
    grid.appendChild(itemsBlock);

    grid.appendChild(detailBlock('TOTALS & PAYMENT', [
      ['Placed', stamp(order.createdAt)],
      ['Paid at', stamp(order.paidAt)],
      ['Paid items', String(order.totals.paidCount)],
      ['Free value', money(order.totals.freeValuePaise)],
      ['Amount paid', money(order.totals.amountPaise)],
      ['Gateway', order.payment.mode],
      ['Method', order.payment.method],
      ['Provider order', order.payment.providerOrderId],
      ['Payment ID', order.payment.paymentId],
      ['Signature', order.payment.signature],
    ]));

    const audit = el('div', 'detail-block');
    audit.appendChild(el('h3', '', 'AUDIT TRAIL'));
    const timeline = el('ul', 'timeline');
    (order.timeline || []).forEach((entry) => {
      const li = el('li');
      li.append(el('b', '', `${stamp(entry.at)} · ${entry.event}`), document.createTextNode(`\n${entry.detail}`));
      li.style.whiteSpace = 'pre-line';
      timeline.appendChild(li);
    });
    (order.notifications || []).forEach((entry) => {
      const li = el('li');
      li.append(el('b', '', `${stamp(entry.at)} · ALERT ${entry.status}`), document.createTextNode(`\n${entry.channel}: ${entry.detail}`));
      li.style.whiteSpace = 'pre-line';
      timeline.appendChild(li);
    });
    audit.appendChild(timeline);
    grid.appendChild(audit);

    panel.appendChild(grid);
  }

  function render() {
    renderStats();
    renderTable();
    renderDetail();
  }

  let started = false;
  function init() {
    if (started) return;
    started = true;
    $('#loginForm').addEventListener('submit', login);
    $('#refreshButton').addEventListener('click', loadOrders);
    $('#logoutButton').addEventListener('click', async () => {
      await api('/api/admin/logout', { method: 'POST', body: '{}' });
      window.location.reload();
    });
    document.querySelectorAll('.filter').forEach((button) => {
      button.addEventListener('click', () => {
        state.filter = button.dataset.filter;
        document.querySelectorAll('.filter').forEach((node) => node.classList.toggle('is-active', node === button));
        renderTable();
      });
    });
    checkSession();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
