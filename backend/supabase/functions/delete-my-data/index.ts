import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';
import { authenticateInstall } from '../_shared/wiring.ts';
import { deleteMyDataRequestSchema } from '../_shared/schemas.ts';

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

  const parsed = deleteMyDataRequestSchema.safeParse(input);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }

  const installId = await authenticateInstall(request);
  if (!installId) {
    return jsonResponse({ error: 'Unauthorized' }, 401);
  }

  try {
    await supabaseRest(`/rest/v1/installs?install_id=eq.${installId}`, {
      method: 'DELETE',
    });
  } catch (error) {
    console.error('Delete-my-data failed', error);
    return jsonResponse({ error: 'Data deletion failed' }, 503);
  }

  return jsonResponse({ ok: true }, 200);
});

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
