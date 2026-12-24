-- =====================================================================
-- 投稿を目立たせる（2026-12）
-- 自分の投稿を 50pt で 24時間、掲示板とタイムラインの一番上に出す。
-- ・掲示板ごとに同時に3件まで（枠）・1人が同時に目立たせられるのは1件
-- ・ポイントを減らすのも記録するのも boost_thread 関数だけ（画面からは変えられない）
-- 追加だけ。今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
alter table public.threads add column if not exists boosted_until timestamptz;
create index if not exists threads_boosted_idx on public.threads (board_id, boosted_until) where boosted_until is not null;

create or replace function public.boost_cost() returns integer language sql immutable set search_path = '' as $$ select 50 $$;
create or replace function public.boost_slots() returns integer language sql immutable set search_path = '' as $$ select 3 $$;

create or replace function public.boost_thread(p_thread bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.threads; v_points integer; v_until timestamptz := now() + interval '24 hours';
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select points into v_points from public.profiles where id = auth.uid() for update;   -- 同時に押しても二重に減らない
  select * into t from public.threads where id = p_thread for update;
  if not found then raise exception '投稿が見つかりません'; end if;
  if t.author_id <> auth.uid() then raise exception '目立たせられるのは自分の投稿だけです'; end if;
  if t.boosted_until > now() then raise exception 'この投稿はもう目立たせ中です'; end if;
  if exists (select 1 from public.threads where author_id = auth.uid() and boosted_until > now()) then
    raise exception '目立たせられるのは1人1件までです（いまの投稿が終わったらまた使えます）';
  end if;
  perform pg_advisory_xact_lock(hashtext('boost:' || t.board_id));   -- 枠の数え間違いを防ぐ
  if (select count(*) from public.threads where board_id = t.board_id and boosted_until > now()) >= public.boost_slots() then
    raise exception 'この掲示板の目立たせ枠（%件）がいっぱいです。少し時間をおいてください', public.boost_slots();
  end if;
  if v_points < public.boost_cost() then raise exception 'ポイントが足りません（%pt 必要です）', public.boost_cost(); end if;
  update public.profiles set points = points - public.boost_cost() where id = auth.uid();
  insert into public.point_events (user_id, amount, reason, ref)
    values (auth.uid(), -public.boost_cost(), '投稿を目立たせる', 'boost:' || t.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  update public.threads set boosted_until = v_until where id = t.id;
  return jsonb_build_object('boosted_until', v_until, 'points', v_points - public.boost_cost());
end $$;

-- 枠の空き（画面の案内用）
create or replace function public.boost_status(p_board bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', (select count(*) from public.threads where board_id = p_board and boosted_until > now()),
    'slots', public.boost_slots(), 'cost', public.boost_cost(),
    'mine', (select id from public.threads where author_id = auth.uid() and boosted_until > now() limit 1))
  where public.me_active() and public.can_read_board(p_board)
$$;

revoke all on function public.boost_thread(bigint), public.boost_status(bigint) from public, anon;
grant execute on function public.boost_thread(bigint), public.boost_status(bigint) to authenticated;
