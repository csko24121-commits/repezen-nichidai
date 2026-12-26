-- =====================================================================
-- 36. ミニゲーム「単位ドロップ」（遊ぶとポイント・自己ベスト・ランキング）
--   追加だけ（今のサイトは壊さない）
--   ポイント：スコア100ごとに1pt、1回15ptまで、ゲーム全体で1日50ptまで
--   ズル対策：開始の記録が必要／10秒未満は無効／時間に対してありえない高得点は無効
-- =====================================================================

create table if not exists public.game_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  game        text not null default 'drop' check (game in ('drop')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  score       integer,
  points      integer
);
create index if not exists game_sessions_user on public.game_sessions (user_id, started_at desc);

create table if not exists public.game_bests (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  game       text not null check (game in ('drop')),
  best       integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game)
);

alter table public.game_sessions enable row level security;
alter table public.game_bests    enable row level security;
drop policy if exists game_sessions_select on public.game_sessions;
create policy game_sessions_select on public.game_sessions for select to authenticated using (user_id = auth.uid());
drop policy if exists game_bests_select on public.game_bests;
create policy game_bests_select on public.game_bests for select to authenticated using (user_id = auth.uid());
revoke all on public.game_sessions, public.game_bests from anon, authenticated;
grant select on public.game_sessions, public.game_bests to authenticated;

-- 今日ゲームでもらったポイント
create or replace function public.game_points_today(p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(points), 0)::int from public.game_sessions
   where user_id = p_user and finished_at >= public.today_start_jst();
$$;
revoke execute on function public.game_points_today(uuid) from public, anon, authenticated;

-- ゲーム開始（開始時刻を記録して、合言葉＝idを返す）
create or replace function public.game_start(p_game text default 'drop')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_game is distinct from 'drop' then raise exception 'ゲームが見つかりません'; end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at > now() - interval '3 seconds') > 0 then
    raise exception '少し待ってからもう一度どうぞ';
  end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at >= public.today_start_jst()) >= 300 then
    raise exception '今日はたくさん遊びました！また明日';
  end if;
  insert into public.game_sessions (user_id, game) values (auth.uid(), p_game) returning id into v_id;
  return v_id;
end $$;

-- ゲーム終了（スコアを送る → ポイント・自己ベスト）
create or replace function public.game_finish(p_id uuid, p_score integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.game_sessions;
  v_secs numeric;
  v_score integer := greatest(coalesce(p_score, 0), 0);
  v_pts integer := 0;
  v_left integer;
  v_best integer;
  v_new_best boolean := false;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into s from public.game_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'ゲームの記録が見つかりません'; end if;
  if s.finished_at is not null then raise exception 'このゲームはもう終わっています'; end if;
  v_secs := extract(epoch from now() - s.started_at);

  -- ありえないスコアや短すぎ・長すぎるゲームはポイントなし（スコアも記録しない）
  if v_secs < 10 or v_secs > 3600 or v_score > 50000 or v_score > v_secs * 60 + 200 then
    update public.game_sessions set finished_at = now(), score = 0, points = 0 where id = p_id;
    return jsonb_build_object('points', 0, 'score', 0, 'invalid', true,
      'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = s.game), 0),
      'today', public.game_points_today(auth.uid()));
  end if;

  v_left := greatest(50 - public.game_points_today(auth.uid()), 0);
  v_pts := least(v_score / 100, 15, v_left);
  update public.game_sessions set finished_at = now(), score = v_score, points = v_pts where id = p_id;
  if v_pts > 0 then
    perform public.grant_bonus_points(auth.uid(), v_pts, '単位ドロップ', 'game:' || p_id);
  end if;

  select best into v_best from public.game_bests where user_id = auth.uid() and game = s.game;
  if v_best is null or v_score > v_best then
    v_new_best := v_best is not null or v_score > 0;
    insert into public.game_bests (user_id, game, best, updated_at) values (auth.uid(), s.game, v_score, now())
    on conflict (user_id, game) do update set best = excluded.best, updated_at = now();
    v_best := v_score;
  end if;

  return jsonb_build_object('points', v_pts, 'score', v_score, 'best', v_best, 'new_best', v_new_best,
    'today', public.game_points_today(auth.uid()));
end $$;

-- ランキング（自己ベストの上位10人。名前だけ・メールは出さない）
create or replace function public.game_ranking(p_game text default 'drop')
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select p.nickname, b.best, b.user_id = auth.uid()
    from public.game_bests b join public.profiles p on p.id = b.user_id
   where b.game = p_game and b.best > 0 and p.nickname is not null and not p.is_banned and public.me_active()
   order by b.best desc, b.updated_at asc
   limit 10;
$$;

-- 今日の残りポイントなど（画面の表示用）
create or replace function public.game_status(p_game text default 'drop')
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.me_active() then jsonb_build_object(
    'today', public.game_points_today(auth.uid()),
    'cap', 50,
    'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = p_game), 0)) end;
$$;

revoke execute on function public.game_start(text), public.game_finish(uuid, integer), public.game_ranking(text), public.game_status(text) from public, anon;
grant execute on function public.game_start(text), public.game_finish(uuid, integer), public.game_ranking(text), public.game_status(text) to authenticated;
