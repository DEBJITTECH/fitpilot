/* FitPilot Backend & Cloud Sync Client
 * Uses Supabase JS via CDN (loaded in index.html) and Netlify Functions (/api/*).
 * Works cleanly offline or without backend keys using localStorage fallback.
 */
(function (global) {
  'use strict';

  const LOCAL_PROGRESS_KEY = 'fitpilot_workout_progress_v1';

  // Public Supabase client configuration (safe for browser code).
  const DEFAULT_SUPABASE_URL = 'https://ponubuorkvtoskuceaql.supabase.co';
  const DEFAULT_SUPABASE_ANON_KEY = 'sb_publishable_EP1tuXWNvWg3NmL5iVEoTQ_HzGyzXxY';

  let supabaseClient = null;
  let currentSession = null;
  let currentUser = null;
  let authListeners = [];

  function isPlaceholder(value) {
    if (!value || typeof value !== 'string') return true;
    const trimmed = value.trim();
    if (!trimmed) return true;
    return (
      trimmed.includes('YOUR_PROJECT') ||
      trimmed.includes('YOUR_PUBLIC_ANON_KEY') ||
      trimmed.includes('YOUR_') ||
      trimmed.includes('xxxxxxxxx')
    );
  }

  function getConfig() {
    const runtime = global.FITPILOT_CONFIG || {};
    const url = runtime.SUPABASE_URL || DEFAULT_SUPABASE_URL;
    const anonKey = runtime.SUPABASE_ANON_KEY || DEFAULT_SUPABASE_ANON_KEY;
    return { url, anonKey };
  }

  function isSupabaseConfigured() {
    const { url, anonKey } = getConfig();
    return Boolean(
      !isPlaceholder(url) &&
      !isPlaceholder(anonKey) &&
      global.supabase &&
      typeof global.supabase.createClient === 'function'
    );
  }

  function getConfigurationMessage() {
    const { url, anonKey } = getConfig();
    if (isPlaceholder(url) || isPlaceholder(anonKey)) {
      return 'Supabase is not configured yet. Add your public SUPABASE_URL and SUPABASE_ANON_KEY in backend.js to enable authentication, cloud workout sync, consultation bookings, and test checkout.';
    }
    if (!global.supabase || typeof global.supabase.createClient !== 'function') {
      return 'Supabase JS CDN script could not load. Check your network connection and refresh the page.';
    }
    return '';
  }

  function ensureClient() {
    if (supabaseClient) return supabaseClient;
    if (!isSupabaseConfigured()) return null;
    const { url, anonKey } = getConfig();
    supabaseClient = global.supabase.createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true
      }
    });
    return supabaseClient;
  }

  function notifyAuthChange() {
    authListeners.forEach((cb) => {
      try {
        cb(currentUser, currentSession);
      } catch (err) {
        console.error('Auth listener error:', err);
      }
    });
  }

  async function init(onAuthChange) {
    if (typeof onAuthChange === 'function') {
      authListeners.push(onAuthChange);
    }

    const client = ensureClient();
    if (!client) {
      currentSession = null;
      currentUser = null;
      notifyAuthChange();
      return { configured: false, user: null };
    }

    try {
      const { data, error } = await client.auth.getSession();
      if (error) {
        console.warn('Could not restore Supabase session:', error.message);
      }
      currentSession = data?.session || null;
      currentUser = currentSession?.user || null;

      client.auth.onAuthStateChange((_event, session) => {
        currentSession = session || null;
        currentUser = currentSession?.user || null;
        notifyAuthChange();
      });

      notifyAuthChange();
      return { configured: true, user: currentUser };
    } catch (err) {
      console.error('Supabase initialization error:', err);
      notifyAuthChange();
      return { configured: true, user: null, error: err.message };
    }
  }

  function getCurrentUser() {
    return currentUser;
  }

  function getAccessToken() {
    return currentSession?.access_token || null;
  }

  async function signUp({ fullName, email, password }) {
    const client = ensureClient();
    if (!client) {
      return { ok: false, error: getConfigurationMessage() };
    }

    const { data, error } = await client.auth.signUp({
      email: String(email || '').trim(),
      password,
      options: {
        data: {
          full_name: String(fullName || '').trim()
        }
      }
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    if (data?.session) {
      currentSession = data.session;
      currentUser = data.user;
      notifyAuthChange();
    }

    const needsEmailConfirmation = Boolean(data?.user && !data?.session);
    return {
      ok: true,
      user: data?.user || null,
      needsEmailConfirmation
    };
  }

  async function signIn({ email, password }) {
    const client = ensureClient();
    if (!client) {
      return { ok: false, error: getConfigurationMessage() };
    }

    const { data, error } = await client.auth.signInWithPassword({
      email: String(email || '').trim(),
      password
    });

    if (error) {
      return { ok: false, error: error.message };
    }

    currentSession = data?.session || null;
    currentUser = data?.user || null;
    notifyAuthChange();
    return { ok: true, user: currentUser };
  }

  async function signOut() {
    const client = ensureClient();
    if (!client) {
      currentSession = null;
      currentUser = null;
      notifyAuthChange();
      return { ok: true };
    }

    const { error } = await client.auth.signOut();
    currentSession = null;
    currentUser = null;
    notifyAuthChange();

    if (error) {
      return { ok: false, error: error.message };
    }
    return { ok: true };
  }

  function readLocalProgress() {
    try {
      const raw = global.localStorage.getItem(LOCAL_PROGRESS_KEY);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  }

  function writeLocalProgress(map) {
    try {
      global.localStorage.setItem(LOCAL_PROGRESS_KEY, JSON.stringify(map || {}));
    } catch (err) {
      console.warn('Unable to write localStorage progress:', err);
    }
  }

  function normaliseProgressEntry(row) {
    return {
      completedExercises: Array.isArray(row?.completed_exercises)
        ? row.completed_exercises
        : Array.isArray(row?.completedExercises)
        ? row.completedExercises
        : [],
      swappedExercises: Array.isArray(row?.swappedExercises)
        ? row.swappedExercises
        : [],
      workoutsCompleted: Number(row?.workouts_completed ?? row?.workoutsCompleted ?? 0) || 0,
      minutesTrained: Number(row?.minutes_trained ?? row?.minutesTrained ?? 0) || 0,
      notes: typeof row?.notes === 'string' ? row.notes : ''
    };
  }

  async function loadAllProgress() {
    const localMap = readLocalProgress();
    const client = ensureClient();

    if (!client || !currentUser) {
      return { source: 'local', progress: localMap };
    }

    try {
      const { data, error } = await client
        .from('workout_progress')
        .select('programme_id, completed_exercises, workouts_completed, minutes_trained, notes')
        .eq('user_id', currentUser.id);

      if (error) {
        console.warn('Supabase progress load error:', error.message);
        return { source: 'local', progress: localMap, error: error.message };
      }

      const merged = { ...localMap };
      (data || []).forEach((row) => {
        const prev = merged[row.programme_id] || {};
        const remote = normaliseProgressEntry(row);
        merged[row.programme_id] = {
          ...remote,
          swappedExercises: Array.isArray(prev.swappedExercises) ? prev.swappedExercises : []
        };
      });

      writeLocalProgress(merged);
      return { source: 'supabase', progress: merged };
    } catch (err) {
      return { source: 'local', progress: localMap, error: err.message };
    }
  }

  async function saveProgrammeProgress(programmeId, entry) {
    const all = readLocalProgress();
    const cleanEntry = normaliseProgressEntry(entry);
    all[programmeId] = cleanEntry;
    writeLocalProgress(all);

    const client = ensureClient();
    if (!client || !currentUser) {
      return { ok: true, source: 'local' };
    }

    try {
      const { error } = await client.from('workout_progress').upsert(
        {
          user_id: currentUser.id,
          programme_id: programmeId,
          completed_exercises: cleanEntry.completedExercises,
          workouts_completed: cleanEntry.workoutsCompleted,
          minutes_trained: cleanEntry.minutesTrained,
          notes: cleanEntry.notes
        },
        { onConflict: 'user_id,programme_id' }
      );

      if (error) {
        return { ok: false, source: 'local', error: error.message };
      }
      return { ok: true, source: 'supabase' };
    } catch (err) {
      return { ok: false, source: 'local', error: err.message };
    }
  }

  async function resetAllProgress() {
    writeLocalProgress({});

    const client = ensureClient();
    if (!client || !currentUser) {
      return { ok: true, source: 'local' };
    }

    try {
      const { error } = await client
        .from('workout_progress')
        .delete()
        .eq('user_id', currentUser.id);

      if (error) {
        return { ok: false, source: 'local', error: error.message };
      }
      return { ok: true, source: 'supabase' };
    } catch (err) {
      return { ok: false, source: 'local', error: err.message };
    }
  }

  async function loadProfile() {
    const client = ensureClient();
    if (!client || !currentUser) return null;

    try {
      const { data, error } = await client
        .from('profiles')
        .select('id, full_name, email, timezone')
        .eq('id', currentUser.id)
        .maybeSingle();

      if (error) return null;
      return data;
    } catch {
      return null;
    }
  }

  async function loadBookings() {
    const client = ensureClient();
    if (!client || !currentUser) {
      return { ok: true, bookings: [] };
    }

    try {
      const { data, error } = await client
        .from('bookings')
        .select('id, customer_name, customer_email, booking_date, booking_time, timezone, goal, training_format, status, created_at')
        .eq('user_id', currentUser.id)
        .order('booking_date', { ascending: true })
        .order('booking_time', { ascending: true });

      if (error) {
        return { ok: false, bookings: [], error: error.message };
      }
      return { ok: true, bookings: data || [] };
    } catch (err) {
      return { ok: false, bookings: [], error: err.message };
    }
  }

  async function createBooking({ name, email, date, time, goal, trainingFormat }) {
    const client = ensureClient();
    if (!client) {
      return { ok: false, error: getConfigurationMessage() };
    }
    if (!currentUser) {
      return { ok: false, requiresAuth: true, error: 'Please sign in before booking a consultation.' };
    }

    try {
      const { data, error } = await client
        .from('bookings')
        .insert({
          user_id: currentUser.id,
          customer_name: name,
          customer_email: email,
          booking_date: date,
          booking_time: time,
          timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Kolkata',
          goal,
          training_format: trainingFormat,
          status: 'confirmed'
        })
        .select()
        .single();

      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true, booking: data };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function cancelBooking(bookingId) {
    const client = ensureClient();
    if (!client || !currentUser) {
      return { ok: false, error: 'Please sign in to manage your bookings.' };
    }

    try {
      const { error } = await client
        .from('bookings')
        .update({ status: 'cancelled' })
        .eq('id', bookingId)
        .eq('user_id', currentUser.id);

      if (error) {
        return { ok: false, error: error.message };
      }
      return { ok: true };
    } catch (err) {
      return { ok: false, error: err.message };
    }
  }

  async function loadMembership() {
    const client = ensureClient();
    if (!client || !currentUser) {
      return { ok: true, membership: null };
    }

    try {
      const { data, error } = await client
        .from('memberships')
        .select('id, provider, plan_code, billing_period, status, current_period_end, cancel_at_period_end, updated_at')
        .eq('user_id', currentUser.id)
        .order('updated_at', { ascending: false })
        .limit(1)
        .maybeSingle();

      if (error) {
        return { ok: false, membership: null, error: error.message };
      }
      return { ok: true, membership: data || null };
    } catch (err) {
      return { ok: false, membership: null, error: err.message };
    }
  }

  async function callApi(path, payload) {
    const token = getAccessToken();
    if (!token) {
      return { ok: false, status: 401, error: 'Please sign in first to continue.' };
    }

    try {
      const response = await fetch(path, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });

      const contentType = response.headers.get('content-type') || '';
      const data = contentType.includes('application/json')
        ? await response.json()
        : { error: await response.text() };

      if (!response.ok) {
        return {
          ok: false,
          status: response.status,
          error: data?.error || `Request failed (${response.status}).`
        };
      }

      return { ok: true, data };
    } catch (err) {
      return {
        ok: false,
        status: 0,
        error: 'Unable to reach serverless backend API. Run with `netlify dev` locally or deploy to Netlify.'
      };
    }
  }

  async function startStripeCheckout({ plan, billing }) {
    if (!isSupabaseConfigured()) {
      return { ok: false, error: getConfigurationMessage() };
    }
    if (!currentUser) {
      return { ok: false, requiresAuth: true, error: 'Please sign in before starting checkout.' };
    }

    const res = await callApi('/api/stripe-checkout', { plan, billing });
    if (!res.ok) return res;

    if (res.data?.url) {
      global.location.assign(res.data.url);
      return { ok: true, redirected: true };
    }
    return { ok: false, error: 'Stripe Checkout URL was not returned by server.' };
  }

  async function startRazorpayCheckout({ plan, billing, onSuccess, onError }) {
    if (!isSupabaseConfigured()) {
      return { ok: false, error: getConfigurationMessage() };
    }
    if (!currentUser) {
      return { ok: false, requiresAuth: true, error: 'Please sign in before starting checkout.' };
    }
    if (typeof global.Razorpay !== 'function') {
      return {
        ok: false,
        error: 'Razorpay Checkout script failed to load. Check your connection and try again.'
      };
    }

    const res = await callApi('/api/razorpay-subscription', { plan, billing });
    if (!res.ok) return res;

    const { keyId, subscriptionId, email, name } = res.data;
    const planLabel = plan.charAt(0).toUpperCase() + plan.slice(1);
    const billingLabel = billing === 'annual' ? 'Annual' : 'Monthly';

    const rzp = new global.Razorpay({
      key: keyId,
      subscription_id: subscriptionId,
      name: 'FitPilot',
      description: `FitPilot ${planLabel} (${billingLabel})`,
      prefill: {
        name: name || currentUser.user_metadata?.full_name || '',
        email: email || currentUser.email || ''
      },
      theme: {
        color: '#165DFF'
      },
      handler: async function (paymentResponse) {
        const verifyRes = await callApi('/api/razorpay-verify', {
          razorpay_payment_id: paymentResponse.razorpay_payment_id,
          razorpay_subscription_id: paymentResponse.razorpay_subscription_id,
          razorpay_signature: paymentResponse.razorpay_signature
        });

        if (!verifyRes.ok) {
          if (typeof onError === 'function') {
            onError(verifyRes.error || 'Payment signature verification failed.');
          }
          return;
        }

        if (typeof onSuccess === 'function') {
          onSuccess(verifyRes.data);
        }
      },
      modal: {
        ondismiss: function () {
          if (typeof onError === 'function') {
            onError('Razorpay checkout was closed before completing payment.');
          }
        }
      }
    });

    rzp.on('payment.failed', function (failureEvent) {
      const reason = failureEvent?.error?.description || 'Razorpay test payment failed.';
      if (typeof onError === 'function') {
        onError(reason);
      }
    });

    rzp.open();
    return { ok: true, opened: true };
  }

  global.FitPilotBackend = {
    init,
    isSupabaseConfigured,
    getConfigurationMessage,
    getCurrentUser,
    getAccessToken,
    signUp,
    signIn,
    signOut,
    loadProfile,
    loadAllProgress,
    saveProgrammeProgress,
    resetAllProgress,
    loadBookings,
    createBooking,
    cancelBooking,
    loadMembership,
    startStripeCheckout,
    startRazorpayCheckout
  };
})(window);
