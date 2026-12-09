# FitPilot

Full-stack responsive fitness membership website built with a static HTML/CSS/vanilla JavaScript frontend, Supabase Auth & PostgreSQL (with Row-Level Security), Stripe test-mode international checkout, Razorpay test-mode Indian subscription checkout, and Netlify Functions.

> **First-version notice:** This release is **test-mode only** and uses placeholder keys where external credentials are required. All local features (assessment, programme filtering, workout player, exercise swaps, rest timer, and local progress storage) work out of the box without backend keys.

---

## 1. Project Overview

FitPilot helps beginners, busy professionals, and home or gym exercisers choose an appropriate training plan, follow guided sessions with built-in exercise swaps and rest timing, book coaching consultations, and subscribe to membership plans.

- **Guest mode:** Visitors can take the fitness assessment, filter programmes, run workouts, use the rest timer, and save progress & notes in `localStorage`.
- **Authenticated member mode:** Signing in via Supabase Auth syncs workout progress and notes to PostgreSQL, enables consultation booking/cancellation, and unlocks Stripe & Razorpay test-mode subscription checkout.

---

## 2. Features

- **Responsive Marketing Site:** Mobile-first layout tested across `360px`, `390px`, `430px`, `768px`, `1024px`, and `1440px` viewports with desktop navigation and mobile drawer.
- **Member Dashboard Cards:** Live counters for Exercises Completed, Workouts Completed, Minutes Trained, and Membership Status.
- **Fitness Assessment:** Six-question form (primary goal, experience level, training location, equipment, time per workout, days per week) recommending the best-fitting programme.
- **Programme Library & Search:** 6 structured programmes (`Start Moving`, `Beginner Strength`, `Express Fitness`, `Mobility Reset`, `Strong Foundation`, `Conditioning Builder`) with live search, goal/level/location filters, and a Programme Details Modal.
- **Interactive Workout Player:**
  - Exercise completion toggles and live progress percentage bar
  - Exercise swap buttons (toggles between primary movement and built-in alternative)
  - Focus button to highlight an exercise and cue the rest timer
  - Built-in rest timer with `30s`, `45s`, `60s`, and `90s` presets plus Start, Pause, Reset, and completion toast
  - Workout completion lock (requires all exercises complete before logging a workout)
  - Restart current workout, reset all progress, and per-programme workout notes
- **Coaching Consultation Booking:** Authenticated booking form rejecting past dates, persisted in Supabase `bookings`, with user-scoped listing and cancellation.
- **Subscriptions & Billing:** Monthly/Annual pricing toggle (`Essentials`, `Plus`, and consultation-led `Coaching`), Checkout Modal with Stripe (international) and Razorpay (India), plus webhook & signature verification.
- **FAQ & Legal Modals:** Expandable FAQ accordion and footer legal modals (Privacy Policy, Terms of Service, Refund & Cancellation, Health & Exercise Disclaimer).

---

## 3. Tech Stack

- **Frontend:** HTML5, CSS3, Vanilla JavaScript, Google Fonts (`Space Grotesk`, `Inter`)
- **Frontend SDKs (CDN):** `@supabase/supabase-js` v2, Razorpay Checkout (`checkout.razorpay.com/v1/checkout.js`)
- **Backend / Serverless:** Netlify Functions (Node.js ES modules bundled with `esbuild`)
- **Database & Auth:** Supabase PostgreSQL, Supabase Auth, Row-Level Security (RLS)
- **Payments (Test Mode):** `stripe` Node SDK (`^17.7.0`), `razorpay` Node SDK (`^2.9.6`)
- **Hosting:** Netlify static hosting + `/api/*` redirects to `/.netlify/functions/*`

---

## 4. File Structure

```text
fitpilot/
├── index.html
├── backend.js
├── package.json
├── netlify.toml
├── .env.example
├── .gitignore
├── README.md
├── supabase/
│   └── schema.sql
└── netlify/
    └── functions/
        ├── _helpers.mjs
        ├── stripe-checkout.mjs
        ├── stripe-webhook.mjs
        ├── razorpay-subscription.mjs
        ├── razorpay-verify.mjs
        └── razorpay-webhook.mjs
```

---

## 5. Supabase Setup

1. Go to [https://supabase.com/](https://supabase.com/) and create a new project named `fitpilot`.
2. Copy your **Project URL**, **Public anon key**, and **Service role key**.
3. Open **SQL Editor** in Supabase and run the entire contents of [`supabase/schema.sql`](supabase/schema.sql).
4. Go to **Authentication -> Providers** and enable **Email**.
5. Go to **Authentication -> URL Configuration** and set:
   - **Site URL:** `https://YOUR-NETLIFY-SITE.netlify.app`
   - **Redirect URLs:**
     - `http://localhost:8888/**`
     - `https://YOUR-NETLIFY-SITE.netlify.app/**`
6. Add `SUPABASE_URL` and `SUPABASE_ANON_KEY` in `backend.js` (public client config) and add `SUPABASE_URL`, `SUPABASE_ANON_KEY`, and `SUPABASE_SERVICE_ROLE_KEY` to your `.env` / Netlify environment variables.

---

## 6. Stripe Setup (Test Mode)

1. Create or log into a [Stripe](https://dashboard.stripe.com/) account and switch on **Test mode**.
2. Create product **FitPilot Essentials** with two recurring prices:
   - Monthly: `₹799/month`
   - Annual: `₹7,990/year`
3. Create product **FitPilot Plus** with two recurring prices:
   - Monthly: `₹1,499/month`
   - Annual: `₹14,990/year`
4. Copy all four `price_...` IDs and your `sk_test_...` secret key.
5. Create a Stripe webhook endpoint pointing to:
   `https://YOUR-NETLIFY-SITE.netlify.app/api/stripe-webhook`
6. Select these events:
   - `checkout.session.completed`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
7. Copy the webhook signing secret (`whsec_...`) into `STRIPE_WEBHOOK_SECRET`.

---

## 7. Razorpay Setup (Test Mode)

1. Create or log into a [Razorpay](https://dashboard.razorpay.com/) account and switch on **Test Mode**.
2. Copy your test **Key ID** (`rzp_test_...`) and **Key Secret**.
3. Under **Subscriptions -> Plans**, create four plans:
   - `Essentials Monthly` (`₹799/month`)
   - `Essentials Annual` (`₹7,990/year`)
   - `Plus Monthly` (`₹1,499/month`)
   - `Plus Annual` (`₹14,990/year`)
4. Copy all four `plan_...` IDs into your environment variables.
5. Create a Razorpay webhook pointing to:
   `https://YOUR-NETLIFY-SITE.netlify.app/api/razorpay-webhook`
6. Enable these events:
   - `subscription.authenticated`
   - `subscription.activated`
   - `subscription.charged`
   - `subscription.pending`
   - `subscription.halted`
   - `subscription.paused`
   - `subscription.resumed`
   - `subscription.cancelled`
   - `subscription.completed`
   - `payment.failed`
7. Set a strong webhook secret and save it in `RAZORPAY_WEBHOOK_SECRET`.

---

## 8. Netlify Setup

1. Push all files in this repository to GitHub (`DEBJITTECH/fitpilot`).
2. Go to [https://app.netlify.com/](https://app.netlify.com/), click **Add new site -> Import an existing project**, and connect GitHub.
3. Select `DEBJITTECH/fitpilot`.
4. Confirm build settings (also defined in `netlify.toml`):
   - **Build command:** `npm install`
   - **Publish directory:** `.`
   - **Functions directory:** `netlify/functions`
5. Add all environment variables listed below in **Site configuration -> Environment variables**.
6. Deploy the site, copy the live `https://YOUR-NETLIFY-SITE.netlify.app` URL, and update:
   - Supabase Auth Site URL & Redirect URLs
   - Stripe webhook URL
   - Razorpay webhook URL
   - `PUBLIC_SITE_URL` environment variable

---

## 9. Local Development

```bash
git clone https://github.com/DEBJITTECH/fitpilot.git
cd fitpilot
cp .env.example .env
npm install
npm run dev
```

Open `http://localhost:8888`.

If the `netlify` command is not installed globally, you can either run `npx netlify dev` / `npm run dev`, or install globally:

```bash
npm install -g netlify-cli
netlify login
netlify dev
```

---

## 10. Environment Variables

See [`.env.example`](.env.example) for the complete template:

| Variable | Scope | Description |
| --- | --- | --- |
| `PUBLIC_SITE_URL` | Server | Base URL for Stripe redirect callbacks (`http://localhost:8888` locally) |
| `SUPABASE_URL` | Client & Server | Your Supabase project URL |
| `SUPABASE_ANON_KEY` | Client & Server | Public Supabase anon key (safe in browser `backend.js`) |
| `SUPABASE_SERVICE_ROLE_KEY` | **Server only** | Private Supabase service-role key used inside Netlify Functions |
| `STRIPE_SECRET_KEY` | **Server only** | Stripe test secret key (`sk_test_...`) |
| `STRIPE_WEBHOOK_SECRET` | **Server only** | Stripe webhook signing secret (`whsec_...`) |
| `STRIPE_PRICE_ESSENTIALS_MONTHLY` | Server | Stripe Price ID for Essentials Monthly |
| `STRIPE_PRICE_ESSENTIALS_ANNUAL` | Server | Stripe Price ID for Essentials Annual |
| `STRIPE_PRICE_PLUS_MONTHLY` | Server | Stripe Price ID for Plus Monthly |
| `STRIPE_PRICE_PLUS_ANNUAL` | Server | Stripe Price ID for Plus Annual |
| `RAZORPAY_KEY_ID` | Server / Returned to Checkout | Razorpay Test Key ID (`rzp_test_...`) |
| `RAZORPAY_KEY_SECRET` | **Server only** | Razorpay Test Key Secret |
| `RAZORPAY_WEBHOOK_SECRET` | **Server only** | Razorpay Webhook Secret |
| `RAZORPAY_PLAN_ESSENTIALS_MONTHLY` | Server | Razorpay Plan ID for Essentials Monthly |
| `RAZORPAY_PLAN_ESSENTIALS_ANNUAL` | Server | Razorpay Plan ID for Essentials Annual |
| `RAZORPAY_PLAN_PLUS_MONTHLY` | Server | Razorpay Plan ID for Plus Monthly |
| `RAZORPAY_PLAN_PLUS_ANNUAL` | Server | Razorpay Plan ID for Plus Annual |

---

## 11. Testing Checklist

### Frontend
- [ ] Homepage opens
- [ ] Mobile navigation opens and closes
- [ ] Assessment gives recommendation
- [ ] Programme search works
- [ ] Programme filters work
- [ ] Programme details modal opens
- [ ] Start programme works
- [ ] Exercise complete button works
- [ ] Exercise swap button works
- [ ] Exercise focus button works
- [ ] Workout progress bar updates
- [ ] Complete workout works only after all exercises are complete
- [ ] Restart workout works
- [ ] Reset all progress works
- [ ] Notes save locally
- [ ] Timer 30s, 45s, 60s, 90s presets work
- [ ] Timer pause and reset work
- [ ] Pricing toggle changes prices
- [ ] FAQ accordion works

### Authentication & Supabase
- [ ] Sign up works and creates row in `public.profiles`
- [ ] Login works and persists session after page refresh
- [ ] Logout works and user name/email updates in nav
- [ ] Booking and checkout require login
- [ ] Workout progress and notes save to Supabase and reload after refresh
- [ ] Booking saves to Supabase and can be cancelled
- [ ] RLS prevents one user from reading or editing another user's data

### Stripe & Razorpay (Test Mode)
- [ ] Stripe Checkout opens for Essentials Monthly/Annual and Plus Monthly/Annual
- [ ] Stripe redirects back to site and webhook updates `memberships` & dashboard status
- [ ] Razorpay Checkout opens for Essentials Monthly/Annual and Plus Monthly/Annual
- [ ] Razorpay payment signature verifies server-side via `/api/razorpay-verify`
- [ ] Razorpay webhook updates subscription status in `memberships`

### Responsive Breakpoints
- [ ] `360px`
- [ ] `390px`
- [ ] `430px`
- [ ] `768px`
- [ ] `1024px`
- [ ] `1440px`

---

## 12. Production Security Checklist

Before launching with real users and live payments:
- Replace all Stripe, Razorpay, and Supabase test keys with live production keys.
- Enable Supabase email confirmation and CAPTCHA on Supabase Auth.
- Keep `SUPABASE_SERVICE_ROLE_KEY`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` strictly in Netlify server environment variables.
- Publish complete, reviewed Privacy Policy, Terms of Service, Refund & Cancellation Policy, and Health & Exercise Disclaimer pages.
- Complete KYC/account verification on Razorpay and Stripe.
- Test webhook duplicate-event idempotency (`payment_events.provider_event_id`).
- Enable automated database backups and error monitoring.
- Never collect raw card details inside your own HTML forms.

---

## 13. Known Limitations (First Version)

This initial test-mode release intentionally excludes:
- Trainer admin dashboard
- Email reminders
- Calendar integration
- Video uploads and exercise video storage
- Nutrition tracking
- Community features
- Push notifications
- Refund dashboard
- Self-serve membership cancellation UI
