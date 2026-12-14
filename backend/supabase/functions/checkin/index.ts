import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';
import { authenticateInstall } from '../_shared/wiring.ts';
import { checkinRequestSchema } from '../_shared/schemas.ts';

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

  const parsed = checkinRequestSchema.safeParse(input);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }

  const installId = await authenticateInstall(request);
  if (!installId) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  // Verify the purchase belongs to this install
  try {
    const purchaseRows = await supabaseRest(
      `/rest/v1/purchases?id=eq.${parsed.data.purchaseId}&select=install_id&limit=1`,
      { method: 'GET' },
    );
    const rows = Array.isArray(purchaseRows) ? purchaseRows : [purchaseRows];
    if (rows.length === 0 || rows[0]?.install_id !== installId) {
      return jsonResponse({ error: 'Purchase not found' }, 404);
    }
  } catch {
    return jsonResponse({ error: 'Check-in processing failed' }, 503);
  }

  // Upsert the checkin
  try {
    await supabaseRest(`/rest/v1/checkins?on_conflict=purchase_id`, {
      method: 'POST',
      body: JSON.stringify({
        purchase_id: parsed.data.purchaseId,
        answer: parsed.data.answer,
        comment: parsed.data.comment ?? null,
      }),
    });
  } catch (error) {
    console.error('Check-in creation failed', error);
    return jsonResponse({ error: 'Check-in processing failed' }, 503);
  }

  return jsonResponse({ ok: true }, 200);
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
