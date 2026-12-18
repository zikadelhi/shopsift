import { z } from 'npm:zod';

const installRowsSchema = z.array(z.object({ token_hash: z.string() }));
const quotaRowsSchema = z
  .array(
    z.object({
      allowed: z.boolean(),
      used: z.number().int().nonnegative(),
      quota_limit: z.number().int().positive(),
      is_new: z.boolean(),
      consent_chat: z.boolean(),
    }),
  )
  .length(1);
const savedChatRowsSchema = z
  .array(z.object({ id: z.string().uuid() }))
  .length(1);

async function sha256Hex(value: string) {
  const digest = await crypto.subtle.digest(
    'SHA-256',
    new TextEncoder().encode(value),
  );
  return Array.from(new Uint8Array(digest), (byte) =>
    byte.toString(16).padStart(2, '0'),
  ).join('');
}

function constantTimeEqual(a: string, b: string) {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

async function supabaseRest(path: string, init: RequestInit) {
  const supabaseUrl = Deno.env.get('SUPABASE_URL')?.replace(/\/+$/, '') || '';
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
  console.log(`supabaseRest: ${path}`);

  const headers = {
    apikey: serviceRoleKey,
    Authorization: `Bearer ${serviceRoleKey}`,
    'Content-Type': 'application/json',
    ...(init.headers || {}),
  };

  const response = await fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers,
  });

  console.log(
    `supabaseRest response: ${response.status} ${response.statusText}`,
  );

  if (!response.ok) {
    const body = await response.text();
    console.error(`supabaseRest error body: ${body}`);
    throw new Error(`Supabase request failed (${response.status}).`);
  }
  if (response.status === 204) return null;
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

async function authenticateInstall(installId: string, installToken: string) {
  console.log(`authenticateInstall: installId=${installId}`);

  if (!/^[a-f0-9]{64}$/.test(installToken)) {
    console.log('authenticateInstall: invalid token format');
    return null;
  }

  const query = new URLSearchParams({
    install_id: `eq.${installId}`,
    select: 'token_hash',
    limit: '1',
  });

  console.log(`authenticateInstall: querying installs...`);
  const rows = installRowsSchema.parse(
    await supabaseRest(`/rest/v1/installs?${query}`, { method: 'GET' }),
  );

  console.log(`authenticateInstall: found ${rows.length} rows`);
  if (rows.length === 0) return null;

  const submittedHash = await sha256Hex(installToken);
  const matches = constantTimeEqual(submittedHash, rows[0].token_hash);
  console.log(`authenticateInstall: hash match=${matches}`);

  return matches ? installId : null;
}

Deno.serve(async (req: Request) => {
  try {
    const { installId, installToken, chatId } = await req.json();

    console.log('=== Starting exact chat flow simulation ===');
    console.log(`installId: ${installId}`);
    console.log(`chatId: ${chatId}`);
    console.log(`installToken length: ${installToken?.length}`);

    // Step 1: Authenticate
    console.log('\n--- Step 1: Authenticate ---');
    const authResult = await authenticateInstall(installId, installToken);
    console.log(`Auth result: ${authResult ? 'SUCCESS' : 'FAILED'}`);

    if (!authResult) {
      return new Response(JSON.stringify({ step: 'auth', result: 'failed' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    // Step 2: Consume quota
    console.log('\n--- Step 2: Consume quota ---');
    const quotaResult = quotaRowsSchema.parse(
      await supabaseRest('/rest/v1/rpc/consume_chat_session', {
        method: 'POST',
        body: JSON.stringify({
          p_install_id: installId,
          p_chat_id: chatId,
          p_limit: 30,
        }),
      }),
    );
    console.log(`Quota result: ${JSON.stringify(quotaResult)}`);

    // Step 3: Save transcript
    console.log('\n--- Step 3: Save transcript ---');
    const query = new URLSearchParams({
      select: 'id',
      id: `eq.${chatId}`,
    });
    const saveResult = savedChatRowsSchema.parse(
      await supabaseRest(`/rest/v1/chats?${query}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=representation' },
        body: JSON.stringify({
          install_id: installId,
          product_type: null,
          messages: [
            { role: 'user', content: 'test', at: new Date().toISOString() },
          ],
          updated_at: new Date().toISOString(),
        }),
      }),
    );
    console.log(`Save result: ${JSON.stringify(saveResult)}`);

    return new Response(
      JSON.stringify({
        steps: ['auth', 'quota', 'save'],
        result: 'success',
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    console.error('Error:', message, stack);
    return new Response(
      JSON.stringify({
        error: message,
        stack,
      }),
      {
        status: 500,
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }
});
