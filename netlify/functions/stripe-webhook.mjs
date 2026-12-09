import Stripe from 'stripe';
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

async function syncStripeSubscription(supabase, stripe, subscriptionId, fallbackMeta = {}) {
  if (!subscriptionId) return;

  const subscription =
    typeof subscriptionId === 'string'
      ? await stripe.subscriptions.retrieve(subscriptionId)
      : subscriptionId;

  const metadata = { ...fallbackMeta, ...(subscription.metadata || {}) };
  let userId = metadata.user_id || null;
  let planCode = metadata.plan_code || null;
  let billingPeriod = metadata.billing_period || null;

  if (!userId || !planCode || !billingPeriod) {
    const { data: existing } = await supabase
      .from('memberships')
      .select('user_id, plan_code, billing_period')
      .eq('provider_subscription_id', subscription.id)
      .maybeSingle();

    if (existing) {
      userId = userId || existing.user_id;
      planCode = planCode || existing.plan_code;
      billingPeriod = billingPeriod || existing.billing_period;
    }
  }

  if (!userId) {
    console.warn(`Skipping Stripe subscription ${subscription.id}: missing user_id metadata.`);
    return;
  }

  const interval = subscription.items?.data?.[0]?.price?.recurring?.interval;
  const resolvedBilling =
    billingPeriod || (interval === 'year' ? 'annual' : 'monthly');

  await upsertMembership(supabase, {
    user_id: userId,
    provider: 'stripe',
    plan_code: planCode || 'essentials',
    billing_period: resolvedBilling,
    provider_customer_id:
      typeof subscription.customer === 'string'
        ? subscription.customer
        : subscription.customer?.id || null,
    provider_subscription_id: subscription.id,
    status: normaliseMembershipStatus(subscription.status),
    current_period_start: toIsoFromUnix(subscription.current_period_start),
    current_period_end: toIsoFromUnix(subscription.current_period_end),
    cancel_at_period_end: Boolean(subscription.cancel_at_period_end)
  });
}

export async function handler(event) {
  if (event.httpMethod !== 'POST') {
    return json(405, { error: 'Method not allowed.' });
  }

  const secretKey = process.env.STRIPE_SECRET_KEY;
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  const supabase = getSupabaseAdmin();

  if (isPlaceholder(secretKey) || isPlaceholder(webhookSecret) || !supabase) {
    return json(503, { error: 'Stripe webhook or Supabase admin configuration is missing.' });
  }

  const signature = getHeader(event, 'stripe-signature');
  if (!signature) {
    return json(400, { error: 'Missing stripe-signature header.' });
  }

  const stripe = new Stripe(secretKey);
  const rawBody = getRawBody(event);

  let stripeEvent;
  try {
    stripeEvent = stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error('Stripe webhook signature verification failed:', err.message);
    return json(400, { error: `Webhook signature verification failed: ${err.message}` });
  }

  try {
    const { duplicate } = await recordPaymentEvent(
      supabase,
      'stripe',
      stripeEvent.id,
      stripeEvent.type,
      stripeEvent
    );

    if (duplicate) {
      return json(200, { received: true, duplicate: true });
    }

    switch (stripeEvent.type) {
      case 'checkout.session.completed': {
        const session = stripeEvent.data.object;
        if (session.mode === 'subscription' && session.subscription) {
          await syncStripeSubscription(supabase, stripe, session.subscription, {
            user_id: session.metadata?.user_id || session.client_reference_id,
            plan_code: session.metadata?.plan_code,
            billing_period: session.metadata?.billing_period
          });
        }
        break;
      }
      case 'customer.subscription.created':
      case 'customer.subscription.updated':
      case 'customer.subscription.deleted': {
        const subscription = stripeEvent.data.object;
        await syncStripeSubscription(supabase, stripe, subscription);
        break;
      }
      case 'invoice.paid':
      case 'invoice.payment_failed': {
        const invoice = stripeEvent.data.object;
        if (invoice.subscription) {
          await syncStripeSubscription(supabase, stripe, invoice.subscription);
        }
        break;
      }
      default:
        break;
    }

    return json(200, { received: true });
  } catch (err) {
    console.error('Stripe webhook processing error:', err);
    return json(500, { error: 'Failed to process Stripe webhook event.' });
  }
}
