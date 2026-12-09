import { createClient } from '@supabase/supabase-js';

export function isPlaceholder(value) {
  if (!value || typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  return (
    trimmed.includes('YOUR_') ||
    trimmed.includes('xxxxxxxxx') ||
    trimmed === 'changeme'
  );
}

export function json(statusCode, body, extraHeaders = {}) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...extraHeaders
    },
    body: JSON.stringify(body)
  };
}

export function getRawBody(event) {
  if (!event || !event.body) return '';
  if (event.isBase64Encoded) {
    return Buffer.from(event.body, 'base64').toString('utf8');
  }
  return event.body;
}

export function parseJsonBody(event) {
  try {
    const raw = getRawBody(event);
    return raw ? JSON.parse(raw) : {};
  } catch {
    return null;
  }
}

export function getHeader(event, name) {
  const headers = event?.headers || {};
  const target = name.toLowerCase();
  for (const [key, val] of Object.entries(headers)) {
    if (key.toLowerCase() === target) return val;
  }
  return undefined;
}

export function getSupabaseAdmin() {
  const url = process.env.SUPABASE_URL;
  const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (isPlaceholder(url) || isPlaceholder(serviceRoleKey)) {
    return null;
  }

  return createClient(url, serviceRoleKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false
    }
  });
}

export async function requireUser(event) {
  const supabase = getSupabaseAdmin();
  if (!supabase) {
    return {
      user: null,
      supabase: null,
      errorResponse: json(503, {
        error: 'Supabase is not configured on the server. Add SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.'
      })
    };
  }

  const authHeader = getHeader(event, 'authorization');
  if (!authHeader || !authHeader.toLowerCase().startsWith('bearer ')) {
    return {
      user: null,
      supabase,
      errorResponse: json(401, { error: 'Authentication required. Please sign in first.' })
    };
  }

  const token = authHeader.slice(7).trim();
  if (!token) {
    return {
      user: null,
      supabase,
      errorResponse: json(401, { error: 'Invalid bearer token.' })
    };
  }

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    return {
      user: null,
      supabase,
      errorResponse: json(401, { error: 'Session expired or invalid. Please sign in again.' })
    };
  }

  return { user: data.user, supabase, errorResponse: null };
}

export async function recordPaymentEvent(supabase, provider, providerEventId, eventType, payload) {
  if (!supabase) {
    throw new Error('Supabase admin client is required to record payment events.');
  }

  const { error } = await supabase.from('payment_events').insert({
    provider,
    provider_event_id: String(providerEventId),
    event_type: String(eventType),
    payload
  });

  if (error) {
    // 23505 is PostgreSQL unique_violation for already-processed webhook events.
    if (error.code === '23505') {
      return { inserted: false, duplicate: true };
    }
    throw error;
  }

  return { inserted: true, duplicate: false };
}

export function normaliseMembershipStatus(status) {
  const value = String(status || '').toLowerCase().trim();
  switch (value) {
    case 'active':
    case 'trialing':
    case 'authenticated':
    case 'resumed':
    case 'charged':
      return 'active';
    case 'past_due':
    case 'unpaid':
    case 'halted':
    case 'paused':
      return 'past_due';
    case 'canceled':
    case 'cancelled':
      return 'cancelled';
    case 'incomplete_expired':
    case 'expired':
    case 'completed':
      return 'expired';
    case 'created':
    case 'pending':
    case 'incomplete':
    default:
      return 'pending';
  }
}

export function toIsoFromUnix(timestampSeconds) {
  if (!timestampSeconds || Number.isNaN(Number(timestampSeconds))) {
    return null;
  }
  return new Date(Number(timestampSeconds) * 1000).toISOString();
}

export async function upsertMembership(supabase, membershipData) {
  const { error } = await supabase
    .from('memberships')
    .upsert(membershipData, { onConflict: 'provider_subscription_id' });

  if (error) {
    throw error;
  }
}

export function getSiteUrl(event) {
  const configured = process.env.PUBLIC_SITE_URL;
  if (configured && !isPlaceholder(configured)) {
    return configured.replace(/\/+$/, '');
  }
  const host = getHeader(event, 'host');
  const proto = getHeader(event, 'x-forwarded-proto') || 'http';
  if (host) {
    return `${proto}://${host}`;
  }
  return 'http://localhost:8888';
}
