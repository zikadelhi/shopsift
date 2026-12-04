import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';
import { authenticateInstall } from '../_shared/wiring.ts';
import { eventsRequestSchema } from '../_shared/schemas.ts';

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }

  if (request.method !== 'POST') {
    return jsonResponse({ error: 'Method not allowed' }, 405);
  }

  let input: unknown;
  try {
    input = await request.json();
  } catch {
    return jsonResponse({ error: 'Invalid JSON body' }, 400);
  }

  const parsed = eventsRequestSchema.safeParse(input);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }

  const installId = await authenticateInstall(request);
  if (!installId) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  // Drop silently when consent_research is false
  try {
    const consentRow = await supabaseRest(
      `/rest/v1/installs?install_id=eq.${installId}&select=consent_research&limit=1`,
      { method: 'GET' },
    );
    const rows = Array.isArray(consentRow) ? consentRow : [consentRow];
    if (!rows[0]?.consent_research) {
      return jsonResponse({ ok: true }, 200);
    }
  } catch (error) {
    console.error('Events consent check failed', error);
    return jsonResponse({ error: 'Event processing failed' }, 503);
  }

  // Batch insert events
  try {
    const events = parsed.data.events.map((e) => ({
      install_id: installId,
      event: e.event,
      props: e.props,
      at: e.at,
    }));

    await supabaseRest('/rest/v1/events', {
      method: 'POST',
      body: JSON.stringify(events),
    });
  } catch (error) {
    console.error('Events batch insert failed', error);
    return jsonResponse({ error: 'Event processing failed' }, 503);
  }

  return jsonResponse({ ok: true }, 200);
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
