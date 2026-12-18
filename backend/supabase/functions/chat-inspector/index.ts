import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async () => {
  try {
    const supabaseUrl =
      Deno.env.get('SUPABASE_URL') ||
      'https://zzronlrrorifhawltfqa.supabase.co';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Get all installs with their token hashes
    const { data: installs, error: installsError } = await supabase
      .from('installs')
      .select('*');

    if (installsError) throw installsError;

    // Get all chats
    const { data: chats, error: chatsError } = await supabase
      .from('chats')
      .select('*');

    if (chatsError) throw chatsError;

    // Test consume_chat_session RPC
    const firstInstallId = installs?.[0]?.id;
    const rpcResult = firstInstallId
      ? await supabase.rpc('consume_chat_session', {
          install_id: firstInstallId,
        })
      : null;

    return new Response(
      JSON.stringify(
        {
          installs: installs,
          chats: chats,
          rpcResult: rpcResult,
        },
        null,
        2,
      ),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    return new Response(
      JSON.stringify({
        error: error instanceof Error ? error.message : String(error),
      }),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  }
});
