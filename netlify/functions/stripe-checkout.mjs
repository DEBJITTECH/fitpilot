import Stripe from 'stripe';
import {
  getSiteUrl,
  isPlaceholder,
  json,
  parseJsonBody,
  requireUser
} from './_helpers.mjs';

const STRIPE_PRICE_MAP = {
  essentials: {
    monthly: () => process.env.STRIPE_PRICE_ESSENTIALS_MONTHLY,
    annual: () => process.env.STRIPE_PRICE_ESSENTIALS_ANNUAL
  },
  plus: {
    monthly: () => process.env.STRIPE_PRICE_PLUS_MONTHLY,
    annual: () => process.env.STRIPE_PRICE_PLUS_ANNUAL
  }
};

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed.' });
  }

  const { user, errorResponse } = await requireUser(event);
  if (errorResponse) return errorResponse;

  const secretKey = process.env.STRIPE_SECRET_KEY;
  if (isPlaceholder(secretKey)) {
    return json(503, {
      error: 'Stripe is not configured yet. Add STRIPE_SECRET_KEY and test price IDs in Netlify environment variables.'
    });
  }

  const body = parseJsonBody(event);
  if (!body) {
    return json(400, { error: 'Invalid JSON request body.' });
  }

  const plan = String(body.plan || '').toLowerCase().trim();
  const billing = String(body.billing || '').toLowerCase().trim();

  if (!STRIPE_PRICE_MAP[plan] || !STRIPE_PRICE_MAP[plan][billing]) {
    return json(400, {
      error: 'Invalid plan or billing period. Supported plans: essentials, plus (monthly or annual).'
    });
  }

  const priceId = STRIPE_PRICE_MAP[plan][billing]();
  if (isPlaceholder(priceId)) {
    return json(503, {
      error: `Stripe price ID for ${plan} (${billing}) is not configured yet.`
    });
  }

  try {
    const stripe = new Stripe(secretKey);
    const siteUrl = getSiteUrl(event);

    const session = await stripe.checkout.sessions.create({
      mode: 'subscription',
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: user.email || undefined,
      client_reference_id: user.id,
      metadata: {
        user_id: user.id,
        plan_code: plan,
        billing_period: billing
      },
      subscription_data: {
        metadata: {
          user_id: user.id,
          plan_code: plan,
          billing_period: billing
        }
      },
      success_url: `${siteUrl}/?checkout=success&provider=stripe&session_id={CHECKOUT_SESSION_ID}#pricing`,
      cancel_url: `${siteUrl}/?checkout=cancelled&provider=stripe#pricing`
    });

    return json(200, {
      url: session.url,
      sessionId: session.id
    });
  } catch (err) {
    console.error('Stripe checkout creation failed:', err);
    return json(500, {
      error: err?.message || 'Unable to create Stripe Checkout session.'
    });
  }
}
