-- =====================================================================
-- フレンド依頼（2026-12）
--   ・プロフィールから「フレンド依頼」を送る → 相手が承認すると、はじめてフレンドになる
--   ・メッセージ（start_friend_chat）はもともとフレンド同士だけ。そのしくみはそのまま
--   ・すでにある表（friendships など）は変えない。新しい表と処理を追加するだけ
-- 何度実行しても同じ結果になるように書いてある
-- =====================================================================

-- 1. フレンド依頼の表（from が送った人、to が受け取った人）
create table if not exists public.friend_requests (
  from_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists friend_requests_to_idx on public.friend_requests (to_id, created_at desc);

alter table public.friend_requests enable row level security;
-- 見られるのは、送った本人と受け取った本人だけ
drop policy if exists friend_requests_read on public.friend_requests;
create policy friend_requests_read on public.friend_requests for select to authenticated
  using (public.me_active() and (select auth.uid()) in (from_id, to_id));
-- 書きこみは下の処理（関数）からだけ
revoke all on public.friend_requests from anon, authenticated;
grant select on public.friend_requests to authenticated;

-- 2. フレンドにする（中で使う）
create or replace function public.make_friends(p_x uuid, p_y uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.friendships (user_low, user_high) values (least(p_x, p_y), greatest(p_x, p_y)) on conflict do nothing;
  delete from public.friend_requests where (from_id = p_x and to_id = p_y) or (from_id = p_y and to_id = p_x);
  perform public.check_achievements(p_x);
  perform public.check_achievements(p_y);
end $$;
revoke all on function public.make_friends(uuid, uuid) from public, anon, authenticated;

-- 3. 依頼を送る。相手からも依頼が来ていたら、その場でフレンドになる
--    返り値：'sent'（送った） / 'friends'（フレンドになった）
create or replace function public.send_friend_request(p_to uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_to is null or p_to = me then raise exception '自分には送れません'; end if;
  if not exists (select 1 from public.profiles where id = p_to and not is_banned and nickname is not null) then
    raise exception 'このユーザーは見つかりません';
  end if;
  if public.is_blocked_between(me, p_to) then raise exception 'この相手には送れません'; end if;
  if exists (select 1 from public.friendships where user_low = least(me, p_to) and user_high = greatest(me, p_to)) then
    return 'friends';
  end if;
  if exists (select 1 from public.friend_requests where from_id = p_to and to_id = me) then
    perform public.make_friends(me, p_to);
    return 'friends';
  end if;
  -- 送りすぎ防止：1日30件まで
  if (select count(*) from public.friend_requests where from_id = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'フレンド依頼は1日30件までです';
  end if;
  insert into public.friend_requests (from_id, to_id) values (me, p_to) on conflict do nothing;
  return 'sent';
end $$;

-- 4. 届いた依頼を承認する
create or replace function public.accept_friend_request(p_from uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if not exists (select 1 from public.friend_requests where from_id = p_from and to_id = me) then
    raise exception 'この依頼は見つかりません（取り消された可能性があります）';
  end if;
  if public.is_blocked_between(me, p_from) then
    delete from public.friend_requests where from_id = p_from and to_id = me;
    raise exception 'この相手とはフレンドになれません';
  end if;
  perform public.make_friends(me, p_from);
end $$;

-- 5. 届いた依頼を断る（相手には知らせない）
create or replace function public.decline_friend_request(p_from uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friend_requests where from_id = p_from and to_id = auth.uid();
$$;

-- 6. 自分が送った依頼を取り消す
create or replace function public.cancel_friend_request(p_to uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friend_requests where from_id = auth.uid() and to_id = p_to;
$$;

-- 7. フレンドをやめる（チャットのブロックとは別。相手には知らせない）
create or replace function public.remove_friend(p_friend uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friendships where user_low = least(auth.uid(), p_friend) and user_high = greatest(auth.uid(), p_friend);
$$;

revoke all on function public.send_friend_request(uuid), public.accept_friend_request(uuid),
  public.decline_friend_request(uuid), public.cancel_friend_request(uuid), public.remove_friend(uuid) from public, anon;
grant execute on function public.send_friend_request(uuid), public.accept_friend_request(uuid),
  public.decline_friend_request(uuid), public.cancel_friend_request(uuid), public.remove_friend(uuid) to authenticated;

-- 8. ブロックしたら、その人との依頼も消す
create or replace function public.after_block_clear_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friend_requests
   where (from_id = new.blocker_id and to_id = new.blocked_id) or (from_id = new.blocked_id and to_id = new.blocker_id);
  return new;
end $$;
drop trigger if exists blocks_clear_requests on public.blocks;
create trigger blocks_clear_requests after insert on public.blocks
  for each row execute function public.after_block_clear_requests();
