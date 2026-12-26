-- =====================================================================
-- 38. 運営への意見（マイページから送る。読めるのは本人と管理者だけ）
--   追加だけ（今のサイトは壊さない）
-- =====================================================================

create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete set null,
  category   text not null default 'その他' check (category in ('要望', '不具合', '感想', 'その他')),
  body       text not null check (char_length(body) between 2 and 1000),
  status     text not null default 'new' check (status in ('new', 'read', 'done')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists feedback_status on public.feedback (status, created_at desc);
create index if not exists feedback_user on public.feedback (user_id, created_at desc);

alter table public.feedback enable row level security;
drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;

-- 意見を送る（1日10件まで）
create or replace function public.send_feedback(p_category text, p_body text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if char_length(v_body) < 2 or char_length(v_body) > 1000 then raise exception '2〜1000文字で書いてください'; end if;
  if (select count(*) from public.feedback where user_id = auth.uid() and created_at >= public.today_start_jst()) >= 10 then
    raise exception '意見は1日10件までです。また明日お願いします';
  end if;
  insert into public.feedback (user_id, category, body)
  values (auth.uid(), case when p_category in ('要望', '不具合', '感想', 'その他') then p_category else 'その他' end, v_body)
  returning id into v_id;
  return v_id;
end $$;

-- 管理者：状態を変える（未読→読んだ→対応ずみ）・運営メモ（本人にも見える返事）
create or replace function public.admin_update_feedback(p_id bigint, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  if p_status not in ('new', 'read', 'done') then raise exception '状態が正しくありません'; end if;
  update public.feedback
     set status = p_status,
         admin_note = case when p_note is null then admin_note else nullif(btrim(p_note), '') end
   where id = p_id;
end $$;

revoke execute on function public.send_feedback(text, text), public.admin_update_feedback(bigint, text, text) from public, anon;
grant execute on function public.send_feedback(text, text), public.admin_update_feedback(bigint, text, text) to authenticated;
