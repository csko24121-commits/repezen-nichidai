-- =====================================================================
-- 37. 単位ドロップ：週間ランキングとごほうび
--   週は日本時間の月曜0時〜。先週の1〜3位に 100 / 50 / 30pt（500点以上のとき）
--   配るのは「誰かがゲーム画面を開いたとき」に自動で1回だけ（同じ週・同じ順位は二重に配らない）
-- =====================================================================

create index if not exists game_sessions_finished on public.game_sessions (game, finished_at);

-- ごほうびを配り終わった週の記録（画面からは見えない）
create table if not exists public.game_week_payouts (
  week    text primary key,
  paid_at timestamptz not null default now()
);
alter table public.game_week_payouts enable row level security;
revoke all on public.game_week_payouts from anon, authenticated;

-- その週の始まり（日本時間の月曜0時）
create or replace function public.game_week_start(p_ts timestamptz default now())
returns timestamptz language sql stable set search_path = '' as $$
  select (date_trunc('week', p_ts at time zone 'Asia/Tokyo')) at time zone 'Asia/Tokyo';
$$;

-- ある週のランキング（その週のいちばん高いスコア）
create or replace function public.game_week_top(p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select s.user_id, p.nickname, max(s.score)::int,
         (row_number() over (order by max(s.score) desc, min(s.finished_at) asc))::int
    from public.game_sessions s join public.profiles p on p.id = s.user_id
   where s.game = 'drop' and s.finished_at >= p_start and s.finished_at < p_start + interval '7 days'
     and s.score > 0 and p.nickname is not null and not p.is_banned
   group by s.user_id, p.nickname
   order by max(s.score) desc, min(s.finished_at) asc
   limit p_limit;
$$;
revoke execute on function public.game_week_top(timestamptz, integer) from public, anon, authenticated;

-- 先週の1〜3位にごほうびを配る（何回呼ばれても1回分だけ）
create or replace function public.game_pay_last_week()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := public.game_week_start() - interval '7 days';
  v_key text := to_char(v_start at time zone 'Asia/Tokyo', 'YYYY-MM-DD');
  v_reward integer[] := array[100, 50, 30];
  r record;
begin
  -- この週の分をまだ配っていなければ、印をつけてから配る（同時に呼ばれても1回だけ）
  insert into public.game_week_payouts (week) values (v_key) on conflict do nothing;
  if not found then return; end if;
  for r in select * from public.game_week_top(v_start, 3) loop
    if r.best >= 500 then
      perform public.grant_bonus_points(r.user_id, v_reward[r.rank], '単位ドロップ 週間' || r.rank || '位', 'gameweek:' || v_key || ':' || r.rank);
    end if;
  end loop;
end $$;
revoke execute on function public.game_pay_last_week() from public, anon, authenticated;

-- 今週のランキング（上位10人）
create or replace function public.game_week_ranking()
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid()
    from public.game_week_top(public.game_week_start(), 10) t
   where public.me_active();
$$;

-- 先週の結果（1〜3位）
create or replace function public.game_last_week()
returns table (nickname text, best integer, is_me boolean, reward integer)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid(),
         case when t.best >= 500 then (array[100, 50, 30])[t.rank] else 0 end
    from public.game_week_top(public.game_week_start() - interval '7 days', 3) t
   where public.me_active();
$$;

-- 画面を開いたとき：先週のごほうびを配ってから、今日の状況を返す
create or replace function public.game_status(p_game text default 'drop')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.me_active() then return null; end if;
  perform public.game_pay_last_week();
  return jsonb_build_object(
    'today', public.game_points_today(auth.uid()),
    'cap', 50,
    'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = p_game), 0),
    'week_best', coalesce((select max(score) from public.game_sessions where user_id = auth.uid() and game = p_game
                            and finished_at >= public.game_week_start()), 0));
end $$;

revoke execute on function public.game_week_ranking(), public.game_last_week() from public, anon;
grant execute on function public.game_week_ranking(), public.game_last_week(), public.game_status(text) to authenticated;
