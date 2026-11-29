# NOVA // KITCHEN

A minimal, sci-fi restaurant website with:

- 10 menu items, each **₹1**
- **Buy 5, get 1 free drink** (one free drink per complete set of 5 items; flavour chosen at checkout)
- Customer delivery details collected **before** payment
- **Card + UPI only** payments through Razorpay
- Email alert + a password-protected ops console with every order's full data
- Demo payment mode so you can test everything before going live

---

## 1. Run it

```bash
cd nova-kitchen
npm install
cp .env.example .env
npm run dev
```

Open:

- Customer site: <http://localhost:3000>
- Owner console: <http://localhost:3000/admin> (password from `ADMIN_PASSWORD` in `.env`)

It starts in **demo payment mode**, so no real money moves. Click through the whole flow to see orders land in `/admin` and in `data/orders.json`.

---

## 2. Payment mode — what is actually free

I chose **Razorpay** because it is the lowest-friction India option:

| Item | Razorpay standard plan |
| --- | --- |
| Setup fee | ₹0 |
| Annual maintenance | ₹0 |
| Sandbox/test mode | Free, unlimited testing |
| Live fee | 2% + 18% GST on the fee, per successful payment |
| Settlement | To your bank account (T+1/T+2 as per your account) |

There is no genuinely free live card/UPI gateway — the free part is setup, sandbox and no monthly fee. Razorpay's test keys cost nothing, which is why the project starts in demo mode and can then be switched to test keys before live keys.

> **Important for ₹1 items:** at 2% + GST the fee on a ₹1 payment is about ₹0.024, but gateways and banks often have minimum payout/handling economics that make very low-ticket orders impractical at scale. The site is built exactly as requested; please confirm live viability with Razorpay before launch.

### What you need to provide (all entered by you, not stored in this code)

1. Create a Razorpay account and complete KYC.
2. In **Razorpay Dashboard → Settings → Bank accounts**, add the bank account where money should be credited (account number, IFSC, account type). This never goes into the website code.
3. In **Settings → API Keys**, copy the key ID and key secret into `.env`:
   ```env
   DEMO_PAYMENTS=false
   RAZORPAY_KEY_ID=rzp_test_xxxx
   RAZORPAY_KEY_SECRET=xxxx
   ```
   Use test keys first. Replace with live keys when ready.
4. In **Settings → Webhooks**, add:
   - URL: `https://your-domain.example/api/webhooks/razorpay`
   - Events: `payment.captured`, `order.paid`, `payment.failed`
   - Copy the webhook secret into `.env` as `RAZORPAY_WEBHOOK_SECRET`.

Cards and UPI are enforced in two places: the checkout UI only renders CARD and UPI blocks, and the server rejects any payment whose gateway method is not `card` or `upi`.

Card numbers, CVV and OTP never touch this server — Razorpay's hosted checkout handles them. The server only verifies Razorpay's signature.

---

## 3. Owner notifications

Every confirmed order sends one uniform summary to `OWNER_EMAIL` containing:

- Order ID, time, status and amount
- Customer name, phone and email
- Full address, landmark, delivery date, time slot and instructions
- Item lines with quantities and rates
- Free drink count and chosen flavour
- Payment mode, method, provider order ID, payment ID and signature

Set any SMTP provider in `.env`. Free options include a Gmail App Password (needs 2FA) or a free Resend/Brevo SMTP account:

```env
OWNER_EMAIL=you@yourdomain.com
SMTP_HOST=smtp.resend.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=resend
SMTP_PASS=re_xxxx
SMTP_FROM="NOVA // KITCHEN <orders@yourdomain.com>"
```

If SMTP is not configured, alerts are written to `data/notifications.log`, printed to the server console, and shown in each order's audit trail in the admin console. Nothing is silently lost.

---

## 4. Admin console

`/admin` shows:

- Stats: paid orders, revenue, awaiting payment, failed, free drinks given
- Filterable order table with status and payment method
- Click any row for the full, arranged record: customer, delivery, items, totals, payment IDs, timeline and notification status
- CSV export of all order data
- Auto-refresh every 20 seconds

Change these before exposing the site publicly:

```env
ADMIN_PASSWORD=a-strong-password
SESSION_SECRET=a-long-random-string
```

The session cookie is `HttpOnly`, `SameSite=Strict`, and becomes `Secure` automatically when `PUBLIC_URL` starts with `https://`.

---

## 5. Files

| Path | Purpose |
| --- | --- |
| `api/index.js` | Vercel serverless entry point |
| `vercel.json` | Vercel routing and static asset inclusion |
| `server/index.js` | API, payment verification, webhook, admin auth |
| `server/config.js` | Brand, menu, promo and environment config |
| `server/pricing.js` | Server-side price and free-drink calculation |
| `server/validation.js` | Delivery detail validation |
| `server/store.js` | Atomic JSON order storage + notification log |
| `server/razorpay.js` | Razorpay order creation and signature checks |
| `server/mailer.js` | Uniform owner email formatting and delivery |
| `public/` | Customer site, admin console and styles |
| `data/orders.json` | Created at runtime; all orders |
| `data/notifications.log` | Created at runtime; alert history |

Change the brand name, address and phone in `server/config.js` or override them in `.env` with `BRAND_NAME`, `BRAND_ADDRESS` and `BRAND_PHONE`.

---

## 6. Deploy on Vercel

The project includes `vercel.json` and `api/index.js`, so it can be deployed directly from a GitHub repository.

1. Push the repository to GitHub (do **not** commit `.env`, `data/` or `node_modules/`).
2. In Vercel, click **Add New → Project** and import that GitHub repo.
3. Vercel auto-detects the Node project. Set these environment variables in **Settings → Environment Variables**:
   ```env
   DEMO_PAYMENTS=true
   ADMIN_PASSWORD=your-strong-password
   SESSION_SECRET=a-long-random-string
   OWNER_EMAIL=your-email@example.com
   SMTP_HOST=smtp.gmail.com
   SMTP_PORT=587
   SMTP_SECURE=false
   SMTP_USER=your-email@gmail.com
   SMTP_PASS=your-gmail-app-password
   SMTP_FROM="NOVA // KITCHEN <your-email@gmail.com>"
   BRAND_NAME=YOUR RESTAURANT NAME
   BRAND_ADDRESS=YOUR ADDRESS
   BRAND_PHONE=YOUR PHONE
   ```
   `PUBLIC_URL` is optional on Vercel; the site uses `VERCEL_URL` automatically.
4. Click **Deploy**. Your site will be at `https://<project>.vercel.app` and admin at `/admin`.

> **Vercel storage warning:** Vercel serverless functions cannot write to the project folder, so this build stores orders in `/tmp`. That works for preview/demo testing, but `/tmp` is temporary and orders can disappear when a function restarts. For a real restaurant with permanent orders, use a host with a persistent disk (Render/Railway/VPS), or add Vercel KV/Postgres for durable order storage before enabling live payments.

---

## 7. Production checklist

- Run behind HTTPS (required for `Secure` cookies and safe payments).
- Set `DEMO_PAYMENTS=false` and use live Razorpay keys only after test orders work.
- Configure the webhook secret; it protects order confirmation if a customer closes the browser.
- Use a real SMTP account so you get emails immediately.
- Keep `.env`, `data/` and `node_modules/` out of version control (already in `.gitignore`).
- Restrict/admin-protect the CSV export by keeping the admin cookie secret strong.
