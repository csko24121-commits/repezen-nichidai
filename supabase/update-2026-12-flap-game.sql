-- =====================================================================
-- 43. ミニゲーム「ペゼまるフライト」（ゲームを増やせる形に広げる）
--   ・ゲームの種類に 'flap' を追加（'drop' はそのまま）
--   ・開始／終了／週間ランキング／ごほうびをゲームごとに
--   ・単位ドロップ用の今の関数（game_week_ranking() など）は名前も動きもそのまま
--   ポイント：フライトは1本くぐるごとに1pt、1回15ptまで（ゲーム全体で1日50ptまでは共通）
-- =====================================================================

alter table public.game_sessions drop constraint if exists game_sessions_game_check;
alter table public.game_sessions add constraint game_sessions_game_check check (game in ('drop', 'flap'));
alter table public.game_bests drop constraint if exists game_bests_game_check;
alter table public.game_bests add constraint game_bests_game_check check (game in ('drop', 'flap'));

-- ゲーム開始
create or replace function public.game_start(p_game text default 'drop')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_game is null or p_game not in ('drop', 'flap') then raise exception 'ゲームが見つかりません'; end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at > now() - interval '2 seconds') > 0 then
    raise exception '少し待ってからもう一度どうぞ';
  end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at >= public.today_start_jst()) >= 400 then
    raise exception '今日はたくさん遊びました！また明日';
  end if;
  insert into public.game_sessions (user_id, game) values (auth.uid(), p_game) returning id into v_id;
  return v_id;
end $$;

-- ゲーム終了（ゲームごとに「ありえない点数」とポイントの決め方を変える）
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
  v_bad boolean;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into s from public.game_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'ゲームの記録が見つかりません'; end if;
  if s.finished_at is not null then raise exception 'このゲームはもう終わっています'; end if;
  v_secs := extract(epoch from now() - s.started_at);

  if s.game = 'flap' then
    -- いちばん速くなっても1本くぐるのに約1秒かかる（余裕をみて 1.2本/秒まで）。0点のゲームは短くてもOK
    v_bad := v_secs > 3600 or v_score > 2000 or (v_score > 0 and v_score > v_secs * 1.2 + 3);
  else
    v_bad := v_secs < 10 or v_secs > 3600 or v_score > 50000 or v_score > v_secs * 60 + 200;
  end if;
  if v_bad then
    update public.game_sessions set finished_at = now(), score = 0, points = 0 where id = p_id;
    return jsonb_build_object('points', 0, 'score', 0, 'invalid', true,
      'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = s.game), 0),
      'today', public.game_points_today(auth.uid()));
  end if;

  v_left := greatest(50 - public.game_points_today(auth.uid()), 0);
  v_pts := least(case when s.game = 'flap' then v_score else v_score / 100 end, 15, v_left);
  update public.game_sessions set finished_at = now(), score = v_score, points = v_pts where id = p_id;
  if v_pts > 0 then
    perform public.grant_bonus_points(auth.uid(), v_pts,
      case when s.game = 'flap' then 'ペゼまるフライト' else '単位ドロップ' end, 'game:' || p_id);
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

-- ある週・あるゲームのランキング
create or replace function public.game_week_top_for(p_game text, p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select s.user_id, p.nickname, max(s.score)::int,
         (row_number() over (order by max(s.score) desc, min(s.finished_at) asc))::int
    from public.game_sessions s join public.profiles p on p.id = s.user_id
   where s.game = p_game and s.finished_at >= p_start and s.finished_at < p_start + interval '7 days'
     and s.score > 0 and p.nickname is not null and not p.is_banned
   group by s.user_id, p.nickname
   order by max(s.score) desc, min(s.finished_at) asc
   limit p_limit;
$$;
revoke execute on function public.game_week_top_for(text, timestamptz, integer) from public, anon, authenticated;

-- 単位ドロップ用の今の関数は、新しい関数を使う形に（名前・結果は同じ）
create or replace function public.game_week_top(p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select * from public.game_week_top_for('drop', p_start, p_limit);
$$;

-- 先週のごほうび（ゲームごと。フライトは10本以上のとき）
create or replace function public.game_pay_last_week()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := public.game_week_start() - interval '7 days';
  v_week text := to_char(v_start at time zone 'Asia/Tokyo', 'YYYY-MM-DD');
  v_reward integer[] := array[100, 50, 30];
  g record;
  r record;
begin
  for g in select * from (values ('drop', '', 500, '単位ドロップ'), ('flap', ':flap', 10, 'ペゼまるフライト')) as t(game, suffix, min_score, label) loop
    -- 単位ドロップは前と同じ印（週だけ）、フライトは「週:flap」
    insert into public.game_week_payouts (week) values (v_week || g.suffix) on conflict do nothing;
    if not found then continue; end if;
    for r in select * from public.game_week_top_for(g.game, v_start, 3) loop
      if r.best >= g.min_score then
        perform public.grant_bonus_points(r.user_id, v_reward[r.rank], g.label || ' 週間' || r.rank || '位',
          'gameweek:' || v_week || g.suffix || ':' || r.rank);
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function public.game_pay_last_week() from public, anon, authenticated;

-- 今週のランキング・先週の結果（ゲームを選べる版）
create or replace function public.game_week_ranking_for(p_game text)
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid()
    from public.game_week_top_for(p_game, public.game_week_start(), 10) t
   where public.me_active();
$$;

create or replace function public.game_last_week_for(p_game text)
returns table (nickname text, best integer, is_me boolean, reward integer)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid(),
         case when t.best >= (case when p_game = 'flap' then 10 else 500 end) then (array[100, 50, 30])[t.rank] else 0 end
    from public.game_week_top_for(p_game, public.game_week_start() - interval '7 days', 3) t
   where public.me_active();
$$;

revoke execute on function public.game_week_ranking_for(text), public.game_last_week_for(text) from public, anon;
grant execute on function public.game_week_ranking_for(text), public.game_last_week_for(text) to authenticated;
