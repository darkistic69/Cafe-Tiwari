(() => {
  'use strict';

  const $ = (selector) => document.querySelector(selector);
  const state = {
    config: null,
    cart: readCart(),
    order: null,
    busy: false,
  };

  function readCart() {
    try {
      const parsed = JSON.parse(localStorage.getItem('nova_cart') || '{}');
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeCart() {
    try {
      localStorage.setItem('nova_cart', JSON.stringify(state.cart));
    } catch {
      /* storage unavailable — cart still works for this session */
    }
  }

  function rupees(paise) {
    return `₹${(paise / 100).toFixed(paise % 100 === 0 ? 0 : 2)}`;
  }

  function toast(message, isError = false) {
    const node = $('#toast');
    node.textContent = message;
    node.classList.toggle('is-error', isError);
    node.hidden = false;
    clearTimeout(toast.timer);
    toast.timer = setTimeout(() => { node.hidden = true; }, 4200);
  }

  function locked(locked) {
    document.body.style.overflow = locked ? 'hidden' : '';
  }

  function localISODate(offsetDays = 0) {
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // ------------------------------- boot ----------------------------------
  async function boot() {
    const started = Date.now();
    const percent = $('#loaderPct');
    let progress = 0;
    const timer = setInterval(() => {
      progress = Math.min(96, progress + Math.random() * 18);
      percent.textContent = String(Math.floor(progress)).padStart(2, '0');
    }, 110);

    try {
      const response = await fetch('/api/config');
      if (!response.ok) throw new Error('Could not load site configuration.');
      state.config = await response.json();
      normalizeCart();
      applyBrand();
      renderMenu();
      renderCart();
      prepareForm();
    } catch (error) {
      toast(error.message || 'Could not start the site.', true);
    } finally {
      const wait = Math.max(0, 1100 - (Date.now() - started));
      setTimeout(() => {
        clearInterval(timer);
        percent.textContent = '100';
        $('#loader').classList.add('is-done');
      }, wait);
    }
  }

  function normalizeCart() {
    const valid = new Set(state.config.menu.map((item) => item.id));
    const clean = {};
    for (const [id, qty] of Object.entries(state.cart)) {
      const n = Number(qty);
      if (valid.has(id) && Number.isInteger(n) && n > 0) clean[id] = Math.min(n, 20);
    }
    state.cart = clean;
    writeCart();
  }

  function applyBrand() {
    const { brand } = state.config;
    $('#brandName').textContent = brand.name;
    $('#footerBrand').textContent = brand.name;
    $('#footerAddress').textContent = brand.address;
    $('#footerPhone').textContent = brand.phone;
    $('#footerPhone').href = `tel:${brand.phone.replace(/[^+\d]/g, '')}`;
    document.title = `${brand.name} — ₹1 menu`;
  }

  // -------------------------------- menu ---------------------------------
  function renderMenu() {
    const grid = $('#menuGrid');
    grid.replaceChildren();
    state.config.menu.forEach((item, index) => {
      const card = document.createElement('article');
      card.className = 'menu-card';

      const top = document.createElement('div');
      top.className = 'menu-card__top';
      const tag = document.createElement('span');
      tag.className = 'menu-card__tag';
      tag.textContent = item.tag || `ITEM / ${String(index + 1).padStart(2, '0')}`;
      const price = document.createElement('span');
      price.className = 'menu-card__price';
      price.textContent = rupees(item.pricePaise);
      top.append(tag, price);

      const title = document.createElement('h3');
      title.textContent = item.name;
      const desc = document.createElement('p');
      desc.textContent = item.desc;

      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'menu-card__add';
      add.dataset.add = item.id;
      add.textContent = '+ ADD TO CART';

      card.append(top, title, desc, add);
      grid.appendChild(card);
    });
  }

  // -------------------------------- cart ---------------------------------
  function clientQuote() {
    const promo = state.config?.promo || { buy: 5, get: 1 };
    const entries = Object.entries(state.cart)
      .map(([id, qty]) => ({ id, qty, item: state.config.menu.find((m) => m.id === id) }))
      .filter((entry) => entry.item);
    const count = entries.reduce((sum, entry) => sum + entry.qty, 0);
    const freeCount = Math.floor(count / promo.buy) * promo.get;
    const amount = count * 100;
    return { entries, count, freeCount, amount, freeValue: freeCount * 100 };
  }

  function renderCart() {
    const quote = clientQuote();
    $('#cartCount').textContent = String(quote.count);

    const body = $('#cartBody');
    body.replaceChildren();

    if (quote.entries.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'cart-empty';
      empty.textContent = '// NO ITEMS SELECTED';
      body.appendChild(empty);
    } else {
      quote.entries.forEach(({ id, qty, item }) => {
        const line = document.createElement('div');
        line.className = 'cart-line';

        const left = document.createElement('div');
        const name = document.createElement('div');
        name.className = 'cart-line__name';
        name.textContent = item.name;
        const rate = document.createElement('div');
        rate.className = 'cart-line__rate';
        rate.textContent = `${rupees(item.pricePaise)} EACH`;
        const qtyRow = document.createElement('div');
        qtyRow.className = 'qty';
        const minus = document.createElement('button');
        minus.type = 'button';
        minus.dataset.qty = id;
        minus.dataset.delta = '-1';
        minus.setAttribute('aria-label', `Remove one ${item.name}`);
        minus.textContent = '−';
        const number = document.createElement('span');
        number.textContent = String(qty);
        const plus = document.createElement('button');
        plus.type = 'button';
        plus.dataset.qty = id;
        plus.dataset.delta = '1';
        plus.setAttribute('aria-label', `Add one ${item.name}`);
        plus.textContent = '+';
        qtyRow.append(minus, number, plus);
        left.append(name, rate, qtyRow);

        const total = document.createElement('div');
        total.className = 'cart-line__total';
        total.textContent = rupees(item.pricePaise * qty);

        line.append(left, total);
        body.appendChild(line);
      });
    }

    if (quote.freeCount > 0) {
      const free = document.createElement('div');
      free.className = 'cart-free';
      free.textContent = `PROMO UNLOCKED // ${quote.freeCount} FREE DRINK${quote.freeCount > 1 ? 'S' : ''} (${rupees(0)})`;
      body.appendChild(free);
    }

    const summary = $('#cartSummary');
    summary.replaceChildren();
    summary.append(
      summaryRow('PAID ITEMS', String(quote.count)),
      summaryRow('FREE DRINKS', String(quote.freeCount), quote.freeCount > 0),
      summaryRow('FREE VALUE', rupees(quote.freeValue), quote.freeCount > 0),
      summaryRow('TOTAL', rupees(quote.amount), false, true),
    );
    $('#checkoutButton').disabled = quote.count === 0;
  }

  function summaryRow(label, value, isFree = false, isTotal = false) {
    const row = document.createElement('div');
    row.className = `summary__row${isFree ? ' summary__row--free' : ''}${isTotal ? ' summary__row--total' : ''}`;
    const left = document.createElement('span');
    left.textContent = label;
    const right = document.createElement('span');
    right.textContent = value;
    row.append(left, right);
    return row;
  }

  function openCart() {
    $('#cartBackdrop').hidden = false;
    $('#cartDrawer').classList.add('is-open');
    $('#cartDrawer').setAttribute('aria-hidden', 'false');
    locked(true);
  }

  function closeCart() {
    $('#cartBackdrop').hidden = true;
    $('#cartDrawer').classList.remove('is-open');
    $('#cartDrawer').setAttribute('aria-hidden', 'true');
    if ($('#checkoutModal').hidden) locked(false);
  }

  // ------------------------------ checkout -------------------------------
  function prepareForm() {
    const date = $('[name="deliveryDate"]');
    date.min = localISODate(0);
    date.max = localISODate(14);
    date.value = localISODate(0);

    const slots = $('#slotSelect');
    slots.replaceChildren();
    state.config.slots.forEach((slot) => {
      const option = document.createElement('option');
      option.value = slot;
      option.textContent = slot;
      slots.appendChild(option);
    });

    const drinks = $('#drinkSelect');
    drinks.replaceChildren();
    state.config.freeDrinks.forEach((drink) => {
      const option = document.createElement('option');
      option.value = drink.id;
      option.textContent = drink.name;
      drinks.appendChild(option);
    });
  }

  function openCheckout() {
    const quote = clientQuote();
    if (quote.count === 0) return;
    closeCart();
    state.order = null;
    $('#deliveryForm').reset();
    $('[name="deliveryDate"]').value = localISODate(0);
    $('#slotSelect').value = state.config.slots[0];
    $('#drinkField').hidden = quote.freeCount === 0;
    $('#formError').hidden = true;
    showCheckoutStep(1);
    $('#checkoutModal').hidden = false;
    locked(true);
  }

  function showCheckoutStep(step) {
    $('#checkoutStepOne').hidden = step !== 1;
    $('#checkoutStepTwo').hidden = step !== 2;
    $('#checkoutSuccess').hidden = step !== 3;
    $('#checkoutStepLabel').textContent = step === 1 ? '// STEP 01 OF 02' : step === 2 ? '// STEP 02 OF 02' : '// COMPLETE';
    $('#checkoutTitle').textContent = step === 1 ? 'DELIVERY DETAILS' : step === 2 ? 'CONFIRM & PAY' : 'DONE';
  }

  function closeCheckout() {
    if (state.busy) return;
    $('#checkoutModal').hidden = true;
    locked(false);
    state.order = null;
  }

  function formError(message) {
    const node = $('#formError');
    node.textContent = message;
    node.hidden = false;
  }

  async function submitDelivery(event) {
    event.preventDefault();
    if (state.busy) return;

    const form = event.currentTarget;
    if (!form.checkValidity()) {
      formError('Please complete every required field.');
      return;
    }
    const data = new FormData(form);
    const customer = Object.fromEntries(data.entries());
    if (!/^[6-9]\d{9}$/.test(customer.phone)) return formError('Enter a valid 10-digit mobile number.');
    if (!/^\d{6}$/.test(customer.pincode)) return formError('Enter a valid 6-digit PIN code.');

    const quote = clientQuote();
    state.busy = true;
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;

    try {
      const response = await fetch('/api/orders', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          cart: quote.entries.map(({ id, qty }) => ({ id, qty })),
          flavor: quote.freeCount > 0 ? customer.freeDrinkFlavor : null,
          customer: {
            name: customer.name,
            phone: customer.phone,
            email: customer.email,
            addressLine1: customer.addressLine1,
            addressLine2: customer.addressLine2,
            city: customer.city,
            pincode: customer.pincode,
            landmark: customer.landmark,
            instructions: customer.instructions,
            deliveryDate: customer.deliveryDate,
            deliverySlot: customer.deliverySlot,
          },
        }),
      });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error || 'Could not create the order.');

      state.order = { ...body, customer };
      renderPaySummary();
      showCheckoutStep(2);
    } catch (error) {
      formError(error.message || 'Could not save the order. Please try again.');
    } finally {
      state.busy = false;
      button.disabled = false;
    }
  }

  function renderPaySummary() {
    const quote = clientQuote();
    const order = state.order;
    const summary = $('#paySummary');
    summary.replaceChildren();
    summary.append(
      summaryRow('ORDER', order.orderId),
      summaryRow('PAID ITEMS', String(quote.count)),
      summaryRow('FREE DRINKS', String(quote.freeCount), quote.freeCount > 0),
      summaryRow('DELIVERY', `${order.customer.deliveryDate} · ${order.customer.deliverySlot}`),
      summaryRow('AMOUNT', rupees(order.amountPaise), false, true),
    );

    const demo = order.mode === 'demo';
    $('#payAmount').textContent = rupees(order.amountPaise);
    $('#payButton').firstChild.textContent = demo ? 'SIMULATE PAYMENT (DEMO) ' : 'PAY ';
    $('#payFinePrint').textContent = demo
      ? 'DEMO MODE — no real charge will be made. Add Razorpay keys to accept live payments.'
      : 'Cards and UPI only. Never share your card PIN or OTP with anyone.';
  }

  function loadRazorpay() {
    return new Promise((resolve, reject) => {
      if (window.Razorpay) return resolve();
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve();
      script.onerror = () => reject(new Error('Could not load the payment gateway. Check your connection.'));
      document.head.appendChild(script);
    });
  }

  async function pay() {
    if (state.busy || !state.order) return;
    state.busy = true;
    const button = $('#payButton');
    button.disabled = true;

    try {
      if (state.order.mode === 'demo') {
        await confirmPayment({ demo: true });
        return;
      }

      await loadRazorpay();
      const options = {
        key: state.config.payments.keyId,
        amount: state.order.amountPaise,
        currency: 'INR',
        name: state.config.brand.name,
        description: `Order ${state.order.orderId}`,
        order_id: state.order.providerOrderId,
        prefill: {
          name: state.order.customer.name,
          email: state.order.customer.email,
          contact: state.order.customer.phone,
        },
        notes: { local_order_id: state.order.orderId },
        theme: { color: '#7df9ff' },
        config: {
          display: {
            blocks: {
              card: { name: 'CARD', instruments: [{ method: 'card' }] },
              upi: { name: 'UPI', instruments: [{ method: 'upi' }] },
            },
            sequence: ['block.card', 'block.upi'],
            preferences: { show_default_blocks: false },
          },
        },
        handler: async (response) => {
          try {
            await confirmPayment({
              razorpay_order_id: response.razorpay_order_id,
              razorpay_payment_id: response.razorpay_payment_id,
              razorpay_signature: response.razorpay_signature,
            });
          } catch (error) {
            toast(error.message || 'Payment could not be confirmed.', true);
          }
        },
        modal: {
          ondismiss: () => {
            state.busy = false;
            button.disabled = false;
          },
        },
      };
      new window.Razorpay(options).open();
    } catch (error) {
      toast(error.message || 'Payment could not be started.', true);
      state.busy = false;
      button.disabled = false;
    }
  }

  async function confirmPayment(payload) {
    const orderId = state.order.orderId;
    const response = await fetch(`/api/orders/${encodeURIComponent(orderId)}/verify`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const body = await response.json();
    if (!response.ok || !body.ok) throw new Error(body.error || 'Payment verification failed.');

    state.cart = {};
    writeCart();
    renderCart();
    const alertNote = state.config.emailConfigured
      ? 'A summary email has been sent to the owner.'
      : 'The owner alert has been recorded in the ops console.';
    $('#successCopy').textContent =
      `Order ${orderId} is confirmed for ${rupees(body.amountPaise || state.order.amountPaise)}. ` +
      `Delivery details are with the kitchen. ${alertNote}`;
    showCheckoutStep(3);
    state.busy = false;
    $('#payButton').disabled = false;
  }

  // -------------------------------- events --------------------------------
  document.addEventListener('click', (event) => {
    const add = event.target.closest('[data-add]');
    if (add) {
      const id = add.dataset.add;
      state.cart[id] = Math.min(20, (state.cart[id] || 0) + 1);
      writeCart();
      renderCart();
      toast(`${state.config.menu.find((item) => item.id === id)?.name || 'Item'} added.`);
      return;
    }

    const qty = event.target.closest('[data-qty]');
    if (qty) {
      const id = qty.dataset.qty;
      const next = (state.cart[id] || 0) + Number(qty.dataset.delta);
      if (next <= 0) delete state.cart[id];
      else state.cart[id] = Math.min(20, next);
      writeCart();
      renderCart();
    }
  });

  $('#cartButton').addEventListener('click', openCart);
  $('#closeCart').addEventListener('click', closeCart);
  $('#cartBackdrop').addEventListener('click', closeCart);
  $('#checkoutButton').addEventListener('click', openCheckout);
  $('#closeCheckout').addEventListener('click', closeCheckout);
  $('#successClose').addEventListener('click', closeCheckout);
  $('#deliveryForm').addEventListener('submit', submitDelivery);
  $('#payButton').addEventListener('click', pay);
  $('#opsLink').addEventListener('click', () => { window.location.href = '/admin'; });

  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    if (!$('#checkoutModal').hidden) closeCheckout();
    else if ($('#cartDrawer').classList.contains('is-open')) closeCart();
  });

  boot();
})();
