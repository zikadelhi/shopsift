import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';
import { authenticateInstall } from '../_shared/wiring.ts';
import { purchaseRequestSchema } from '../_shared/schemas.ts';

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

  const parsed = purchaseRequestSchema.safeParse(input);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }

  const installId = await authenticateInstall(request);
  if (!installId) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  const purchaseId = crypto.randomUUID();
  const checkinDue = new Date();
  checkinDue.setDate(checkinDue.getDate() + 30);

  try {
    await supabaseRest('/rest/v1/purchases', {
      method: 'POST',
      body: JSON.stringify({
        id: purchaseId,
        install_id: installId,
        store: parsed.data.store,
        product_id: parsed.data.productId,
        price_minor: parsed.data.priceMinor,
        currency: parsed.data.currency,
        criteria_set_id: parsed.data.criteriaSetId,
        checkin_due: checkinDue.toISOString().split('T')[0],
      }),
    });
  } catch (error) {
    console.error('Purchase creation failed', error);
    return jsonResponse({ error: 'Purchase registration failed' }, 503);
  }

  return jsonResponse(
    {
      purchaseId,
      checkinDue: checkinDue.toISOString().split('T')[0],
    },
    201,
  );
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
