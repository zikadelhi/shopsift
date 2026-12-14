import { z } from 'npm:zod';
import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';

const ADMIN_SECRET = Deno.env.get('BACKOFFICE_ADMIN_SECRET');

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}

function checkAdminAuth(request: Request): boolean {
  if (!ADMIN_SECRET) return true; // skip if not configured
  const secret = request.headers.get('x-admin-secret');
  return secret === ADMIN_SECRET;
}

// GET /functions/v1/dashboard/parse-health
async function getParseHealth(): Promise<Response> {
  const rows = await supabaseRest(
    '/rest/v1/mv_parse_health_daily?select=*&order=day.desc&limit=90',
    { method: 'GET' },
  );
  return jsonResponse({ ok: true, data: rows }, 200);
}

// GET /functions/v1/dashboard/store-stats
async function getStoreStats(): Promise<Response> {
  const rows = await supabaseRest(
    '/rest/v1/mv_store_usage_daily?select=*&order=day.desc&limit=90',
    { method: 'GET' },
  );
  return jsonResponse({ ok: true, data: rows }, 200);
}

// GET /functions/v1/dashboard/alerts
async function getAlerts(): Promise<Response> {
  const active = await supabaseRest(
    '/rest/v1/backoffice_alerts?select=*&active=is.true&order=created_at.desc&limit=50',
    { method: 'GET' },
  );
  const recent = await supabaseRest(
    '/rest/v1/backoffice_alerts?select=*&order=created_at.desc&limit=100',
    { method: 'GET' },
  );
  return jsonResponse({ ok: true, data: { active, recent } }, 200);
}

// POST /functions/v1/dashboard/alerts/ack
async function acknowledgeAlert(body: unknown): Promise<Response> {
  const parsed = z
    .object({
      alertId: z.string().uuid(),
      acknowledgedBy: z.string().min(1),
    })
    .safeParse(body);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request body' }, 400);
  }

  await supabaseRest(
    `/rest/v1/backoffice_alerts?id=eq.${parsed.data.alertId}`,
    {
      method: 'PATCH',
      body: JSON.stringify({
        acknowledged: true,
        acknowledged_at: new Date().toISOString(),
        acknowledged_by: parsed.data.acknowledgedBy,
      }),
    },
  );
  return jsonResponse({ ok: true }, 200);
}

// GET /functions/v1/dashboard/config
async function getDashboardConfig(): Promise<Response> {
  const config = {
    amazonChangesDetected: false,
    maintenanceMode: false,
    noticeMessage: '',
    version: '2.0.0',
  };
  return jsonResponse({ ok: true, data: config }, 200);
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'GET' && request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  if (!checkAdminAuth(request)) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const url = new URL(request.url);
  const path = url.pathname;

  try {
    if (path === '/functions/v1/dashboard/parse-health') {
      return await getParseHealth();
    } else if (path === '/functions/v1/dashboard/store-stats') {
      return await getStoreStats();
    } else if (path === '/functions/v1/dashboard/alerts') {
      return await getAlerts();
    } else if (path === '/functions/v1/dashboard/alerts/ack') {
      if (request.method === 'POST') {
        const body = await request.json();
        return await acknowledgeAlert(body);
      }
      return jsonResponse({ error: 'Method not allowed' }, 405);
    } else if (path === '/functions/v1/dashboard/config') {
      return await getDashboardConfig();
    } else {
      return jsonResponse({ error: 'Not found' }, 404);
    }
  } catch (error) {
    console.error('Dashboard API error', error);
    return jsonResponse({ error: 'Internal server error' }, 500);
  }
});
