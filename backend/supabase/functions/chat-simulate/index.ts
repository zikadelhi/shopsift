import { createClient } from 'npm:@supabase/supabase-js@2';

Deno.serve(async () => {
  try {
    const supabaseUrl = Deno.env.get('SUPABASE_URL') || '';
    const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || '';
    const supabase = createClient(supabaseUrl, serviceRoleKey);

    // Get first install
    const { data: installs } = await supabase
      .from('installs')
      .select('*')
      .limit(1);

    if (!installs || installs.length === 0) {
      return new Response(JSON.stringify({ error: 'No installs found' }), {
        headers: { 'Content-Type': 'application/json' },
      });
    }

    const install = installs[0];
    const chatId = crypto.randomUUID();

    // Step 1: Test authenticateInstall (query installs table)
    console.log('Step 1: Querying installs table...');
    const { data: installRow, error: authError } = await supabase
      .from('installs')
      .select('token_hash')
      .eq('install_id', install.install_id)
      .limit(1);

    console.log(
      'Step 1 result:',
      authError
        ? `Error: ${authError.message}`
        : `Found hash: ${installRow?.[0]?.token_hash?.substring(0, 16)}...`,
    );

    // Step 2: Test consume_chat_session RPC
    console.log('Step 2: Calling consume_chat_session RPC...');
    const { data: rpcData, error: rpcError } = await supabase.rpc(
      'consume_chat_session',
      {
        p_install_id: install.install_id,
        p_chat_id: chatId,
        p_limit: 30,
      },
    );

    console.log(
      'Step 2 result:',
      rpcError
        ? `Error: ${rpcError.message}`
        : `RPC returned: ${JSON.stringify(rpcData)}`,
    );

    // Step 3: Test saveTranscript (PATCH chats)
    console.log('Step 3: PATCHing chats table...');
    const { data: patchData, error: patchError } = await supabase
      .from('chats')
      .update({
        install_id: install.install_id,
        product_type: 'test',
        messages: [
          { role: 'user', content: 'test', at: new Date().toISOString() },
        ],
        updated_at: new Date().toISOString(),
      })
      .eq('id', chatId)
      .select();

    console.log(
      'Step 3 result:',
      patchError
        ? `Error: ${patchError.message}`
        : `PATCH succeeded, rows: ${patchData?.length}`,
    );

    return new Response(
      JSON.stringify(
        {
          installId: install.install_id,
          chatId: chatId,
          steps: {
            auth: { error: authError?.message },
            rpc: { error: rpcError?.message, data: rpcData },
            patch: { error: patchError?.message, rows: patchData?.length },
          },
        },
        null,
        2,
      ),
      {
        headers: { 'Content-Type': 'application/json' },
      },
    );
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    const stack = error instanceof Error ? error.stack : undefined;
    console.error('Simulation failed:', error);
    return new Response(JSON.stringify({ error: message, stack }), {
      headers: { 'Content-Type': 'application/json' },
    });
  }
});
