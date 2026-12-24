-- =====================================================================
-- ログインボーナス（2026-12）
-- 1日目10pt → 連続ログインで1日 +2pt。30ptが上限（11日目から毎日30pt）。
-- ふだんの行動でもらえる1日の上限は50pt（チャットだけでも50ptまで）。
-- 関数の置きかえだけ。何度実行しても大丈夫。
-- =====================================================================
create or replace function public.login_bonus_for(p_streak integer)
returns integer language sql immutable set search_path = '' as $$
  select least(10 + (greatest(p_streak, 1) - 1) * 2, 30)
$$;

-- ふだんの行動（会話・返信・いいねされる など）でもらえるのは1日50ptまで。チャットだけでも50ptまでOK
create or replace function public.daily_point_cap()
returns integer language sql immutable set search_path = '' as $$ select 50 $$;
create or replace function public.daily_chat_point_cap()
returns integer language sql immutable set search_path = '' as $$ select 50 $$;
