import crypto from 'node:crypto';
import {
  getHeader,
  getRawBody,
  getSupabaseAdmin,
  isPlaceholder,
  json,
  normaliseMembershipStatus,
  recordPaymentEvent,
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

  const webhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET;
  const supabase = getSupabaseAdmin();

  if (isPlaceholder(webhookSecret) || !supabase) {
    return json(503, { error: 'Razorpay webhook secret or Supabase admin configuration is missing.' });
  }

  const signature = getHeader(event, 'x-razorpay-signature');
  if (!signature) {
    return json(400, { error: 'Missing x-razorpay-signature header.' });
  }

  const rawBody = getRawBody(event);
  const expectedSignature = crypto
    .createHmac('sha256', webhookSecret)
    .update(rawBody)
    .digest('hex');

  if (!timingSafeHexEqual(expectedSignature, String(signature))) {
    return json(400, { error: 'Invalid Razorpay webhook signature.' });
  }

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json(400, { error: 'Invalid JSON webhook payload.' });
  }

  const eventType = payload?.event || 'unknown';
  const subscriptionEntity = payload?.payload?.subscription?.entity || null;
  const paymentEntity = payload?.payload?.payment?.entity || null;
  const headerEventId = getHeader(event, 'x-razorpay-event-id');
  const fallbackEventId = `${eventType}:${subscriptionEntity?.id || paymentEntity?.id || payload?.created_at || Date.now()}`;
  const providerEventId = headerEventId || fallbackEventId;

  try {
    const { duplicate } = await recordPaymentEvent(
      supabase,
      'razorpay',
      providerEventId,
      eventType,
      payload
    );

    if (duplicate) {
      return json(200, { received: true, duplicate: true });
    }

    if (subscriptionEntity && eventType.startsWith('subscription.')) {
      const notes = subscriptionEntity.notes || {};
      let userId = notes.user_id || null;
      let planCode = notes.plan_code || null;
      let billingPeriod = notes.billing_period || null;

      if (!userId || !planCode || !billingPeriod) {
        const { data: existing } = await supabase
          .from('memberships')
          .select('user_id, plan_code, billing_period')
          .eq('provider_subscription_id', subscriptionEntity.id)
          .maybeSingle();

        if (existing) {
          userId = userId || existing.user_id;
          planCode = planCode || existing.plan_code;
          billingPeriod = billingPeriod || existing.billing_period;
        }
      }

      if (userId) {
        await upsertMembership(supabase, {
          user_id: userId,
          provider: 'razorpay',
          plan_code: planCode || 'essentials',
          billing_period: billingPeriod || 'monthly',
          provider_customer_id: subscriptionEntity.customer_id || null,
          provider_subscription_id: subscriptionEntity.id,
          status: normaliseMembershipStatus(
            subscriptionEntity.status || eventType.split('.')[1]
          ),
          current_period_start: toIsoFromUnix(
            subscriptionEntity.current_start || subscriptionEntity.start_at
          ),
          current_period_end: toIsoFromUnix(
            subscriptionEntity.current_end || subscriptionEntity.charge_at
          ),
          cancel_at_period_end: eventType === 'subscription.cancelled'
        });
      }
    } else if (eventType === 'payment.failed' && paymentEntity?.subscription_id) {
      await supabase
        .from('memberships')
        .update({ status: 'past_due' })
        .eq('provider_subscription_id', paymentEntity.subscription_id);
    }

    return json(200, { received: true });
  } catch (err) {
    console.error('Razorpay webhook processing error:', err);
    return json(500, { error: 'Failed to process Razorpay webhook event.' });
  }
}
