import { registerRequestSchema } from '../_shared/schemas.ts';
import { sha256Hex } from '../_shared/hash.ts';
import { corsHeaders, supabaseRest } from '../_shared/wiring.ts';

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

  const parsed = registerRequestSchema.safeParse(input);
  if (!parsed.success) {
    return jsonResponse({ error: 'Invalid request' }, 400);
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    console.error('Registration is missing Supabase server configuration');
    return jsonResponse({ error: 'Registration unavailable' }, 503);
  }

  const installId = crypto.randomUUID();
  const installToken = randomToken();
  const tokenHash = await sha256Hex(installToken);

  try {
    await supabaseRest('/rest/v1/installs', {
      method: 'POST',
      body: JSON.stringify({
        install_id: installId,
        token_hash: tokenHash,
        browser: parsed.data.browser ?? null,
        country: parsed.data.country ?? null,
      }),
    });
  } catch (error) {
    console.error('Registration database request failed', error);
    return jsonResponse({ error: 'Registration unavailable' }, 503);
  }

  return jsonResponse({ installId, installToken }, 201);
});

function randomToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join(
    '',
  );
}

function jsonResponse(body: unknown, status: number): Response {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders });
}
