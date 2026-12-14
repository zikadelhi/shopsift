// Verifies the stub responses carry the same CORS headers as the active
// edge functions (Access-Control-Allow-Headers including x-install-id and
// x-install-token, plus a 204 for OPTIONS preflights).
import { notImplemented, notImplementedHandler } from './not-implemented.ts';

function assert(cond: unknown, msg: string): asserts cond {
  if (!cond) throw new Error(`Assertion failed: ${msg}`);
}

const expectedCors = {
  'Access-Control-Allow-Headers':
    'authorization, apikey, content-type, x-client-info, x-install-id, x-install-token',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Content-Type': 'application/json',
};

Deno.test(
  'notImplemented responses include the shared CORS headers',
  async () => {
    const res = await notImplemented();
    assert(res.status === 501, `status should be 501, got ${res.status}`);
    for (const [key, value] of Object.entries(expectedCors)) {
      assert(res.headers.get(key) === value, `missing/incorrect ${key}`);
    }
    const body = (await res.json()) as { error: string };
    assert(
      typeof body.error === 'string' && body.error.length > 0,
      '501 body should contain an error string',
    );
  },
);

Deno.test(
  'notImplementedHandler answers CORS preflights with 204',
  async () => {
    const opts = await notImplementedHandler(
      new Request('http://localhost/x', { method: 'OPTIONS' }),
    );
    assert(opts.status === 204, `OPTIONS should be 204, got ${opts.status}`);
    assert(
      opts.headers.get('Access-Control-Allow-Origin') === '*',
      'OPTIONS should carry Access-Control-Allow-Origin',
    );

    const post = await notImplementedHandler(
      new Request('http://localhost/x', { method: 'POST' }),
    );
    assert(post.status === 501, `POST should be 501, got ${post.status}`);
    assert(
      post.headers.get('Access-Control-Allow-Headers') ===
        expectedCors['Access-Control-Allow-Headers'],
      'POST 501 should carry the shared Allow-Headers header',
    );
  },
);
