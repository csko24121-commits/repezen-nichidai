-- =====================================================================
--  レペゼン日大 「困りごと相談」機能の追加（2026年12月）
--  すでに動いているデータベース向け。追加だけなので、今のサイトは壊れません。
--  何回実行しても大丈夫です。
-- =====================================================================

-- 1. スレッドに「カテゴリ」と「解決済み（ベストアンサー）」を追加
alter table public.threads
  add column if not exists category text not null default 'other',
  add column if not exists best_reply_id bigint references public.replies(id) on delete set null,
  add column if not exists solved_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'threads_category_check') then
    alter table public.threads add constraint threads_category_check
      check (category in ('class', 'exam', 'campus', 'club', 'job', 'procedure', 'chat', 'other'));
  end if;
end $$;

create index if not exists threads_unsolved_idx on public.threads (created_at desc) where solved_at is null;

-- 画面からはカテゴリだけ選べる（解決済みは下の関数からしか変えられない）
grant insert (category) on public.threads to authenticated;

-- 2. ベストアンサーを選ぶ（相談した本人だけ。回答した人に +10pt）
create or replace function public.mark_best_answer(p_thread bigint, p_reply bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.threads; r public.replies;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into t from public.threads where id = p_thread for update;
  if not found then raise exception '相談が見つかりません'; end if;
  if t.author_id <> auth.uid() then raise exception 'ベストアンサーを選べるのは相談した人だけです'; end if;
  if t.best_reply_id is not null then raise exception 'すでにベストアンサーが選ばれています'; end if;
  select * into r from public.replies where id = p_reply and thread_id = p_thread;
  if not found then raise exception '回答が見つかりません'; end if;
  if r.author_id = auth.uid() then raise exception '自分の回答はベストアンサーにできません'; end if;
  update public.threads set best_reply_id = p_reply, solved_at = now() where id = p_thread;
  perform public.award_points(r.author_id, 10, 'ベストアンサーに選ばれた', 'best:' || p_thread);
end $$;

-- 3. 回答なしで解決したとき用（相談した本人だけ）
create or replace function public.mark_solved(p_thread bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  update public.threads set solved_at = coalesce(solved_at, now())
   where id = p_thread and author_id = auth.uid();
  if not found then raise exception '解決済みにできるのは相談した人だけです'; end if;
end $$;

revoke all on function public.mark_best_answer(bigint, bigint) from public, anon;
revoke all on function public.mark_solved(bigint) from public, anon;
grant execute on function public.mark_best_answer(bigint, bigint), public.mark_solved(bigint) to authenticated;

-- 完了！
