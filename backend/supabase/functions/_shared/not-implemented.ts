const corsHeaders = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-install-id, x-install-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

export function notImplemented(): Response {
  return new Response(JSON.stringify({ error: 'Not implemented' }), {
    status: 501,
    headers: corsHeaders,
  });
}

export function notImplementedHandler(
  request: Request,
): Response | Promise<Response> {
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders });
  }
  return notImplemented();
}
