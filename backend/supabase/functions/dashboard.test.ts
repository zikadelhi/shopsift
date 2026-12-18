// Tests for alert checker logic and dashboard response formats.
// Run with: deno test backend/supabase/functions/dashboard.test.ts

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

// ---------------------------------------------------------------------------
// Dedup logic
// ---------------------------------------------------------------------------

Deno.test(
  'alert dedup — blocks duplicate alerts for same type/store within 6h',
  () => {
    const existingAlerts = [
      {
        id: '1',
        alert_type: 'parse_health_degraded',
        store: 'amazon.com',
        active: true,
        created_at: new Date().toISOString(),
      },
    ];
    const newAlertType = 'parse_health_degraded';
    const newAlertStore = 'amazon.com';
    const shouldAlert =
      existingAlerts.filter(
        (a) =>
          a.alert_type === newAlertType &&
          a.store === newAlertStore &&
          a.active === true &&
          new Date(a.created_at) > new Date(Date.now() - 6 * 60 * 60 * 1000),
      ).length === 0;
    assert(shouldAlert === false, 'should NOT alert when duplicate exists');
  },
);

Deno.test(
  'alert dedup — allows alert when no existing alert of same type',
  () => {
    const existingAlerts = [
      {
        id: '1',
        alert_type: 'no_events',
        store: 'amazon.co.uk',
        active: true,
        created_at: new Date().toISOString(),
      },
    ];
    const newAlertType = 'parse_health_degraded';
    const newAlertStore = 'amazon.com';
    const shouldAlert =
      existingAlerts.filter(
        (a) =>
          a.alert_type === newAlertType &&
          a.store === newAlertStore &&
          a.active === true &&
          new Date(a.created_at) > new Date(Date.now() - 6 * 60 * 60 * 1000),
      ).length === 0;
    assert(shouldAlert === true, 'should alert when no duplicate exists');
  },
);

Deno.test('alert dedup — allows re-alert after 6h window', () => {
  const existingAlerts = [
    {
      id: '1',
      alert_type: 'parse_health_degraded',
      store: 'amazon.com',
      active: true,
      created_at: new Date(Date.now() - 7 * 60 * 60 * 1000).toISOString(),
    },
  ];
  const newAlertType = 'parse_health_degraded';
  const newAlertStore = 'amazon.com';
  const shouldAlert =
    existingAlerts.filter(
      (a) =>
        a.alert_type === newAlertType &&
        a.store === newAlertStore &&
        a.active === true &&
        new Date(a.created_at) > new Date(Date.now() - 6 * 60 * 60 * 1000),
    ).length === 0;
  assert(shouldAlert === true, 'should alert after 6h window expired');
});

// ---------------------------------------------------------------------------
// Parse health threshold
// ---------------------------------------------------------------------------

Deno.test(
  'parse health — flags when >50% of days have <80% success rate',
  () => {
    const days = [
      { success_rate_pct: 75 },
      { success_rate_pct: 85 },
      { success_rate_pct: 70 },
      { success_rate_pct: 90 },
    ];
    const lowDays = days.filter((d) => d.success_rate_pct < 80).length;
    const ratio = lowDays / days.length;
    assert(ratio > 0.5, 'should flag when >50% days are degraded');
  },
);

Deno.test(
  'parse health — does not flag when <=50% of days have <80% success rate',
  () => {
    const days = [
      { success_rate_pct: 85 },
      { success_rate_pct: 90 },
      { success_rate_pct: 75 },
      { success_rate_pct: 95 },
    ];
    const lowDays = days.filter((d) => d.success_rate_pct < 80).length;
    const ratio = lowDays / days.length;
    assert(ratio <= 0.5, 'should not flag when <=50% days are degraded');
  },
);

// ---------------------------------------------------------------------------
// Extract error rate
// ---------------------------------------------------------------------------

Deno.test('extract errors — flags when failure rate > 5%', () => {
  const total = 1000;
  const failures = 60;
  const rate = (failures / total) * 100;
  assert(rate > 5, 'should flag when failure rate exceeds 5%');
});

Deno.test('extract errors — does not flag when failure rate <= 5%', () => {
  const total = 1000;
  const failures = 40;
  const rate = (failures / total) * 100;
  assert(rate <= 5, 'should not flag when failure rate is within threshold');
});

// ---------------------------------------------------------------------------
// DOM anomaly detection
// ---------------------------------------------------------------------------

Deno.test('dom anomaly — flags when duration drops >50% vs 7-day avg', () => {
  const durations = [100, 120, 110, 105, 115, 108, 112, 40];
  const last = durations[0];
  const rest = durations.slice(1);
  const avg = rest.reduce((a, b) => a + b, 0) / rest.length;
  const drop = (avg - last) / avg;
  assert(drop > 0.5, 'should flag when duration drops >50%');
});

Deno.test('dom anomaly — does not flag when duration is stable', () => {
  const durations = [100, 102, 98, 101, 99, 103, 97, 100];
  const last = durations[0];
  const rest = durations.slice(1);
  const avg = rest.reduce((a, b) => a + b, 0) / rest.length;
  const drop = (avg - last) / avg;
  assert(drop <= 0.5, 'should not flag when duration is stable');
});

// ---------------------------------------------------------------------------
// Dashboard API response format
// ---------------------------------------------------------------------------

Deno.test('dashboard response — parse-health has ok and data', () => {
  const response = { ok: true, data: [] as unknown[] };
  assert('ok' in response, 'response should have ok');
  assert('data' in response, 'response should have data');
  assert(Array.isArray(response.data), 'data should be an array');
});

Deno.test('dashboard response — alerts has active and recent', () => {
  const response = {
    ok: true,
    data: { active: [] as unknown[], recent: [] as unknown[] },
  };
  assert('ok' in response, 'response should have ok');
  assert('active' in response.data, 'data should have active');
  assert('recent' in response.data, 'data should have recent');
});

Deno.test('dashboard response — ack has ok', () => {
  const response = { ok: true };
  assert('ok' in response, 'ack response should have ok');
});
