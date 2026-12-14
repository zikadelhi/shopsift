import { z } from 'npm:zod';
import { sha256Hex } from './hash.ts';

export const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

const installRowsSchema = z.array(z.object({ token_hash: z.string() }));

export function requiredEnv(name: string): string {
  const value = Deno.env.get(name);
  if (!value) throw new Error(`${name} is not configured.`);
  return value;
}

export function positiveIntegerEnv(name: string, fallback: number): number {
  const value = Number(Deno.env.get(name) ?? fallback);
  if (!Number.isSafeInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive integer.`);
  }
  return value;
}

export async function supabaseRest(
  path: string,
  init: RequestInit,
): Promise<unknown> {
  const supabaseUrl = requiredEnv('SUPABASE_URL').replace(/\/+$/, '');
  const serviceRoleKey = requiredEnv('SUPABASE_SERVICE_ROLE_KEY');
  const response = await fetch(`${supabaseUrl}${path}`, {
    ...init,
    headers: {
      apikey: serviceRoleKey,
      Authorization: `Bearer ${serviceRoleKey}`,
      'Content-Type': 'application/json',
      ...init.headers,
    },
  });
  if (!response.ok) {
    throw new Error(`Supabase request failed (${response.status}).`);
  }
  if (response.status === 204) return null;
  const body = await response.text();
  return body ? JSON.parse(body) : null;
}

export function constantTimeEqual(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a);
  const right = new TextEncoder().encode(b);
  let diff = left.length ^ right.length;
  for (let i = 0; i < Math.max(left.length, right.length); i += 1) {
    diff |= (left[i] ?? 0) ^ (right[i] ?? 0);
  }
  return diff === 0;
}

export async function authenticateInstall(
  request: Request,
): Promise<string | null> {
  const credentials = z
    .object({
      installId: z.string().uuid(),
      installToken: z.string().regex(/^[a-f0-9]{64}$/),
    })
    .safeParse({
      installId: request.headers.get('x-install-id'),
      installToken: request.headers.get('x-install-token'),
    });
  if (!credentials.success) return null;

  const query = new URLSearchParams({
    install_id: `eq.${credentials.data.installId}`,
    select: 'token_hash',
    limit: '1',
  });
  const rows = installRowsSchema.parse(
    await supabaseRest(`/rest/v1/installs?${query}`, { method: 'GET' }),
  );
  if (rows.length === 0) return null;

  const submittedHash = await sha256Hex(credentials.data.installToken);
  return constantTimeEqual(submittedHash, rows[0].token_hash)
    ? credentials.data.installId
    : null;
}
