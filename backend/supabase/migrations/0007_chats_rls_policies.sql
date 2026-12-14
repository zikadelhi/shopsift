-- Allow users to insert their own chat sessions
create policy "Users can insert own chats"
  on public.chats for insert
  with check (
    install_id in (
      select install_id from public.installs
      where token_hash = current_setting('request.jwt.claim', true)::json->>'install_token_hash'
    )
  );

-- Allow users to update their own chat sessions
create policy "Users can update own chats"
  on public.chats for update
  using (
    install_id in (
      select install_id from public.installs
      where token_hash = current_setting('request.jwt.claim', true)::json->>'install_token_hash'
    )
  )
  with check (
    install_id in (
      select install_id from public.installs
      where token_hash = current_setting('request.jwt.claim', true)::json->>'install_token_hash'
    )
  );
