import Razorpay from 'razorpay';
import {
  isPlaceholder,
  json,
  parseJsonBody,
  requireUser
} from './_helpers.mjs';

const RAZORPAY_PLAN_MAP = {
  essentials: {
    monthly: () => process.env.RAZORPAY_PLAN_ESSENTIALS_MONTHLY,
    annual: () => process.env.RAZORPAY_PLAN_ESSENTIALS_ANNUAL
  },
  plus: {
    monthly: () => process.env.RAZORPAY_PLAN_PLUS_MONTHLY,
    annual: () => process.env.RAZORPAY_PLAN_PLUS_ANNUAL
  }
};

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed.' });
  }

  const { user, errorResponse } = await requireUser(event);
  if (errorResponse) return errorResponse;

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (isPlaceholder(keyId) || isPlaceholder(keySecret)) {
    return json(503, {
      error: 'Razorpay is not configured yet. Add RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET, and test plan IDs in Netlify environment variables.'
    });
  }

  const body = parseJsonBody(event);
  if (!body) {
    return json(400, { error: 'Invalid JSON request body.' });
  }

  const plan = String(body.plan || '').toLowerCase().trim();
  const billing = String(body.billing || '').toLowerCase().trim();

  if (!RAZORPAY_PLAN_MAP[plan] || !RAZORPAY_PLAN_MAP[plan][billing]) {
    return json(400, {
      error: 'Invalid plan or billing period. Supported plans: essentials, plus (monthly or annual).'
    });
  }

  const planId = RAZORPAY_PLAN_MAP[plan][billing]();
  if (isPlaceholder(planId)) {
    return json(503, {
      error: `Razorpay plan ID for ${plan} (${billing}) is not configured yet.`
    });
  }

  try {
    const razorpay = new Razorpay({
      key_id: keyId,
      key_secret: keySecret
    });

    const subscription = await razorpay.subscriptions.create({
      plan_id: planId,
      total_count: billing === 'annual' ? 5 : 60,
      customer_notify: 1,
      notes: {
        user_id: user.id,
        user_email: user.email || '',
        user_name: user.user_metadata?.full_name || '',
        plan_code: plan,
        billing_period: billing
      }
    });

    return json(200, {
      keyId,
      subscriptionId: subscription.id,
      email: user.email || '',
      customerEmail: user.email || '',
      name: user.user_metadata?.full_name || ''
    });
  } catch (err) {
    console.error('Razorpay subscription creation failed:', err);
    return json(500, {
      error: err?.error?.description || err?.message || 'Unable to create Razorpay subscription.'
    });
  }
}
