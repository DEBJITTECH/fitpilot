import crypto from 'node:crypto';
import Razorpay from 'razorpay';
import {
  isPlaceholder,
  json,
  normaliseMembershipStatus,
  parseJsonBody,
  requireUser,
  toIsoFromUnix,
  upsertMembership
} from './_helpers.mjs';

function timingSafeHexEqual(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  return crypto.timingSafeEqual(Buffer.from(a, 'utf8'), Buffer.from(b, 'utf8'));
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed.' });
  }

  const { user, supabase, errorResponse } = await requireUser(event);
  if (errorResponse) return errorResponse;

  const keyId = process.env.RAZORPAY_KEY_ID;
  const keySecret = process.env.RAZORPAY_KEY_SECRET;

  if (isPlaceholder(keyId) || isPlaceholder(keySecret)) {
    return json(503, { error: 'Razorpay credentials are not configured on the server.' });
  }

  const body = parseJsonBody(event);
  if (!body) {
    return json(400, { error: 'Invalid JSON request body.' });
  }

  const {
    razorpay_payment_id: paymentId,
    razorpay_subscription_id: subscriptionId,
    razorpay_signature: signature
  } = body;

  if (!paymentId || !subscriptionId || !signature) {
    return json(400, {
      error: 'Missing Razorpay verification fields (razorpay_payment_id, razorpay_subscription_id, razorpay_signature).'
    });
  }

  const expectedSignature = crypto
    .createHmac('sha256', keySecret)
    .update(`${paymentId}|${subscriptionId}`)
    .digest('hex');

  if (!timingSafeHexEqual(expectedSignature, String(signature))) {
    return json(400, { error: 'Invalid Razorpay payment signature.' });
  }

  try {
    const razorpay = new Razorpay({
      key_id: keyId,
      key_secret: keySecret
    });

    const subscription = await razorpay.subscriptions.fetch(subscriptionId);
    const notes = subscription?.notes || {};

    if (notes.user_id !== user.id) {
      return json(403, {
        error: 'Subscription ownership mismatch. This subscription does not belong to the signed-in user.'
      });
    }

    const normalised = normaliseMembershipStatus(subscription.status);
    const status = normalised === 'pending' ? 'active' : normalised;

    await upsertMembership(supabase, {
      user_id: user.id,
      provider: 'razorpay',
      plan_code: notes.plan_code || 'essentials',
      billing_period: notes.billing_period || 'monthly',
      provider_customer_id: subscription.customer_id || null,
      provider_subscription_id: subscription.id,
      status,
      current_period_start: toIsoFromUnix(subscription.current_start || subscription.start_at),
      current_period_end: toIsoFromUnix(subscription.current_end || subscription.charge_at),
      cancel_at_period_end: false
    });

    return json(200, {
      verified: true,
      subscriptionId: subscription.id,
      status,
      planCode: notes.plan_code || 'essentials',
      billingPeriod: notes.billing_period || 'monthly'
    });
  } catch (err) {
    console.error('Razorpay verification failed:', err);
    return json(500, {
      error: err?.error?.description || err?.message || 'Failed to verify Razorpay subscription.'
    });
  }
}
