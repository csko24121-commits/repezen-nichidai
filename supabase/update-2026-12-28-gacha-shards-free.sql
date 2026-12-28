-- ガチャ：かけら（かぶりでたまる）と、1日1回の無料ガチャ（2026-12-28）
-- 既存の画面を壊さない形：テーブル・関数の追加と、pull_icon_gacha の中身の整理（引数・戻り値は同じ＋項目の追加のみ）
begin;

-- かけら：かぶったときにレア度に応じてたまる。交換は後で作る。画面からは読むだけ
create table if not exists public.gacha_shards (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  shards integer not null default 0 check (shards >= 0),
  updated_at timestamptz not null default now()
);
alter table public.gacha_shards enable row level security;
revoke all on public.gacha_shards from public, anon, authenticated;
grant select on public.gacha_shards to authenticated;
drop policy if exists gacha_shards_select_own on public.gacha_shards;
create policy gacha_shards_select_own on public.gacha_shards for select to authenticated using (user_id = auth.uid());

-- 無料ガチャを引いた日（日本時間の日付）。1人1日1回
create table if not exists public.gacha_free_pulls (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.gacha_free_pulls enable row level security;
revoke all on public.gacha_free_pulls from public, anon, authenticated;
grant select on public.gacha_free_pulls to authenticated;
drop policy if exists gacha_free_pulls_select_own on public.gacha_free_pulls;
create policy gacha_free_pulls_select_own on public.gacha_free_pulls for select to authenticated using (user_id = auth.uid());

-- かぶったときにもらえるかけらの数
create or replace function public.gacha_shard_amount(p_rarity text)
returns integer language sql immutable set search_path = '' as $$
  select case p_rarity when 'SSR' then 30 when 'SR' then 10 when 'R' then 3 else 1 end
$$;

-- 抽選の本体（中だけで使う。画面からは呼べない）
-- p_refund = true のとき、かぶりで10pt戻す（有料ガチャ）。無料ガチャはかけらだけ
create or replace function public.icon_gacha_roll(p_user uuid, p_count integer, p_refund boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rarity text;
  v_code text;
  v_name text;
  v_dup boolean;
  v_guarantee text;
  v_has_rare boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_roll double precision;
  v_shards integer;
  v_refund integer;
  i integer;
begin
  select rarity into v_guarantee from public.icon_gacha_catalog
   where rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], rarity) limit 1;

  for i in 1 .. p_count loop
    v_roll := random();
    with tiers as (select distinct rarity, weight from public.icon_gacha_catalog),
    weighted as (
      select rarity, sum(weight) over (order by rarity) as cumulative, sum(weight) over () as total from tiers
    )
    select rarity into v_rarity from weighted
     where cumulative > v_roll * total order by cumulative limit 1;
    if v_rarity is null then raise exception 'ガチャの準備ができていません'; end if;
    if i = 10 and not v_has_rare and v_rarity = 'N' then
      v_rarity := coalesce(v_guarantee, v_rarity);
    end if;
    v_has_rare := v_has_rare or v_rarity <> 'N';

    select code, name into v_code, v_name from public.icon_gacha_catalog where rarity = v_rarity order by random() limit 1;
    if v_code is null then raise exception 'ガチャの準備ができていません'; end if;
    insert into public.user_items (user_id, item_code) values (p_user, v_code) on conflict do nothing;
    v_dup := not found;
    v_shards := 0; v_refund := 0;
    if v_dup then
      v_shards := public.gacha_shard_amount(v_rarity);
      insert into public.gacha_shards (user_id, shards) values (p_user, v_shards)
        on conflict (user_id) do update set shards = public.gacha_shards.shards + excluded.shards, updated_at = now();
      if p_refund then
        v_refund := 10;
        update public.profiles set points = points + 10 where id = p_user;
        insert into public.point_events (user_id, amount, reason, bonus) values (p_user, 10, 'ガチャ（かぶり）', true);
      end if;
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (p_user, v_code, v_rarity, v_dup);
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'code', v_code, 'name', v_name, 'rarity', v_rarity, 'dup', v_dup, 'shards', v_shards, 'refund', v_refund));
  end loop;
  return v_results;
end $$;
revoke all on function public.icon_gacha_roll(uuid, integer, boolean) from public, anon, authenticated;

-- 有料ガチャ（今までと同じ動き＋かぶりでかけら）
create or replace function public.pull_icon_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_points integer;
  v_results jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = v_user for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = v_user and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;

  update public.profiles set points = points - v_cost where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_cost, 'ガチャ（' || p_count || '回）');
  v_results := public.icon_gacha_roll(v_user, p_count, true);

  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results,
    'points', (select points from public.profiles where id = v_user),
    'shards', coalesce((select shards from public.gacha_shards where user_id = v_user), 0));
end $$;

-- 1日1回の無料ガチャ（日本時間で日付が変わると、また引ける）
create or replace function public.pull_icon_gacha_free()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  v_results jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  perform 1 from public.profiles where id = v_user for update;
  insert into public.gacha_free_pulls (user_id, day) values (v_user, v_day) on conflict do nothing;
  if not found then raise exception '今日の無料ガチャはもう引きました。また明日！'; end if;
  v_results := public.icon_gacha_roll(v_user, 1, false);
  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results,
    'points', (select points from public.profiles where id = v_user),
    'shards', coalesce((select shards from public.gacha_shards where user_id = v_user), 0));
end $$;

-- ガチャ画面用：今日の無料ガチャが引けるか・かけらの数
create or replace function public.icon_gacha_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'free_available', not exists (select 1 from public.gacha_free_pulls
       where user_id = auth.uid() and day = (now() at time zone 'Asia/Tokyo')::date),
    'shards', coalesce((select shards from public.gacha_shards where user_id = auth.uid()), 0))
$$;

revoke all on function public.pull_icon_gacha(integer), public.pull_icon_gacha_free(), public.icon_gacha_status(), public.gacha_shard_amount(text) from public, anon;
grant execute on function public.pull_icon_gacha(integer), public.pull_icon_gacha_free(), public.icon_gacha_status() to authenticated;

commit;
