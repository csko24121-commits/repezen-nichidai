-- =====================================================================
-- スレッド（投稿）を立ててもポイントはもらえないようにする（2026-12）
-- 関数の置きかえだけ。今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
create or replace function public.after_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  return new;   -- 以前はここで 5pt あげていた
end $$;
