import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

async function insertAlert(payload: {
  severity: 'info' | 'warning' | 'critical';
  store: string | null;
  alert_type: string;
  message: string;
  details: Record<string, unknown>;
}): Promise<void> {
  await supabaseRest('/rest/v1/backoffice_alerts', {
    method: 'POST',
    body: JSON.stringify({
      severity: payload.severity,
      store: payload.store,
      alert_type: payload.alert_type,
      message: payload.message,
      details: payload.details,
    }),
  });
}

/**
 * Dedup: only create a new alert if there isn't already an active alert
 * of the same type for the same store (or global) within the last 6 hours.
 */
async function shouldAlert(
  alertType: string,
  store: string | null,
): Promise<boolean> {
  const threshold = new Date(Date.now() - 6 * 60 * 60 * 1000).toISOString();
  const query = new URLSearchParams({
    alert_type: `eq.${alertType}`,
    active: `eq.true`,
    created_at: `gt.${threshold}`,
    select: 'id',
    limit: '1',
  });
  if (store) {
    query.set('store', `eq.${store}`);
  } else {
    query.set('store', `is.null`);
  }
  const rows = await supabaseRest(`/rest/v1/backoffice_alerts?${query}`, {
    method: 'GET',
  });
  const arr = Array.isArray(rows) ? rows : [];
  return arr.length === 0;
}

// ---------------------------------------------------------------------------
// Checks
// ---------------------------------------------------------------------------

async function checkParseHealth(): Promise<void> {
  const rows = await supabaseRest(
    '/rest/v1/mv_parse_health_daily?select=day,store,success_rate_pct&day=gte.' +
      new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString().split('T')[0] +
      '&order=day.desc',
    { method: 'GET' },
  );
  const arr = Array.isArray(rows) ? rows : [];

  // Group by store
  const byStore: Record<string, { low: number; total: number }> = {};
  for (const row of arr) {
    const store = row.store as string;
    if (!store) continue;
    if (!byStore[store]) byStore[store] = { low: 0, total: 0 };
    byStore[store].total += 1;
    if ((row.success_rate_pct as number) < 80) {
      byStore[store].low += 1;
    }
  }

  for (const [store, counts] of Object.entries(byStore)) {
    const ratio = counts.low / counts.total;
    if (ratio > 0.5 && (await shouldAlert('parse_health_degraded', store))) {
      await insertAlert({
        severity: 'warning',
        store,
        alert_type: 'parse_health_degraded',
        message: `Parse success rate below 80% for ${store} in >50% of days over last 24h`,
        details: { lowDays: counts.low, totalDays: counts.total },
      });
    }
  }
}

async function checkNoEvents(): Promise<void> {
  const stores = ['amazon.co.uk', 'amazon.com', 'amazon.de'];
  const threshold = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();

  for (const store of stores) {
    if (!shouldAlert('no_events', store)) continue;

    // Use Supabase JSONB containment operator: props->>'store'=store
    const count = await supabaseRest(
      `/rest/v1/events?select=count&event=eq.parse_health&props.store=eq.${store}&at=gt.${threshold}&limit=1`,
      { method: 'GET' },
    );
    const arr = Array.isArray(count) ? count : [];
    const cnt = arr[0]?.count ?? 0;
    if (Number(cnt) === 0) {
      await insertAlert({
        severity: 'warning',
        store,
        alert_type: 'no_events',
        message: `No parse_health events from ${store} in last 24 hours`,
        details: { store },
      });
    }
  }
}

async function checkExtractErrors(): Promise<void> {
  // Check extract endpoint for high error rates in the last hour
  const threshold = new Date(Date.now() - 60 * 60 * 1000).toISOString();
  const totalEvents = await supabaseRest(
    `/rest/v1/events?select=count&at=gt.${encodeURIComponent(threshold)}&limit=1`,
    { method: 'GET' },
  );
  const arr = Array.isArray(totalEvents) ? totalEvents : [];
  const total = Number(arr[0]?.count ?? 0);
  if (total === 0) return;

  const failureEvents = await supabaseRest(
    `/rest/v1/events?select=count&event=eq.parse_failure&at=gt.${threshold}&limit=1`,
    { method: 'GET' },
  );
  const fArr = Array.isArray(failureEvents) ? failureEvents : [];
  const failures = Number(fArr[0]?.count ?? 0);

  const rate = (failures / total) * 100;
  if (rate > 5 && (await shouldAlert('extract_errors', null))) {
    await insertAlert({
      severity: 'critical',
      store: null,
      alert_type: 'extract_errors',
      message: `Parse failure rate exceeds 5% in the last hour (${rate.toFixed(1)}%)`,
      details: {
        totalEvents: total,
        failures,
        rate: parseFloat(rate.toFixed(2)),
      },
    });
  }
}

async function checkDomAnomaly(): Promise<void> {
  // Check for spec row count anomalies by comparing last 24h avg to 7-day avg
  const rows = await supabaseRest(
    '/rest/v1/mv_parse_health_daily?select=day,store,p99_ms&day=gte.' +
      new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
        .toISOString()
        .split('T')[0] +
      '&order=day.desc',
    { method: 'GET' },
  );
  const arr = Array.isArray(rows) ? rows : [];

  // Group by store
  const byStore: Record<string, number[]> = {};
  for (const row of arr) {
    const store = row.store as string;
    if (!store) continue;
    if (!byStore[store]) byStore[store] = [];
    byStore[store].push(row.p99_ms as number);
  }

  for (const [store, durations] of Object.entries(byStore)) {
    if (durations.length < 2) continue;
    const last = durations[0];
    const rest = durations.slice(1);
    const avg = rest.reduce((a, b) => a + b, 0) / rest.length;
    if (avg === 0) continue;
    const drop = (avg - last) / avg;
    if (drop > 0.5 && (await shouldAlert('dom_anomaly', store))) {
      await insertAlert({
        severity: 'info',
        store,
        alert_type: 'dom_anomaly',
        message: `Parse duration dropped >50% for ${store} vs 7-day average — possible DOM change`,
        details: {
          store,
          lastP99: last,
          avgP99: avg,
          dropPct: parseFloat((drop * 100).toFixed(1)),
        },
      });
    }
  }
}

// ---------------------------------------------------------------------------
// Main
// ---------------------------------------------------------------------------

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'GET') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  try {
    await checkParseHealth();
    await checkNoEvents();
    await checkExtractErrors();
    await checkDomAnomaly();
    return jsonResponse({ ok: true }, 200);
  } catch (error) {
    console.error('Alert checker error', error);
    return jsonResponse({ error: 'Alert checker failed' }, 500);
  }
});
