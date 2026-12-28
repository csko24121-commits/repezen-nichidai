-- =====================================================================
-- 45. 掲示板のルール：1週間「返信もいいねも」つかなかった投稿は自動で消える
--   ・threads.alive_until … この時間を過ぎたら消える（投稿・返信・いいねのたびに「今から7日後」にのびる）
--   ・目立たせ中（boosted_until が未来）の投稿は消さない
--   ・1時間ごとに自動で掃除（pg_cron）。返信・いいねは投稿といっしょに消える（cascade）
--   ・写真はデータベースから直接消せないので「あとで消すリスト」(storage_trash) に入れ、
--     管理者が管理画面を開いたときに自動で消す
--   追加だけ（今のサイトは壊さない）
-- =====================================================================

alter table public.threads add column if not exists alive_until timestamptz;

-- 今ある投稿：最後の投稿・返信・いいねから7日後
update public.threads t
   set alive_until = greatest(
         t.created_at,
         coalesce((select max(r.created_at) from public.replies r where r.thread_id = t.id), t.created_at),
         coalesce((select max(l.created_at) from public.thread_likes l where l.thread_id = t.id), t.created_at),
         coalesce((select max(l.created_at) from public.reply_likes l join public.replies r on r.id = l.reply_id where r.thread_id = t.id), t.created_at)
       ) + interval '7 days'
 where alive_until is null;
alter table public.threads alter column alive_until set default (now() + interval '7 days');
create index if not exists threads_alive_until on public.threads (alive_until);

-- 返信・いいねがついたら、その投稿を「今から7日後」までのばす
create or replace function public.bump_thread_alive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_thread bigint;
begin
  if tg_table_name = 'reply_likes' then
    select thread_id into v_thread from public.replies where id = new.reply_id;
  else
    v_thread := new.thread_id;
  end if;
  if v_thread is not null then
    update public.threads set alive_until = greatest(coalesce(alive_until, now()), now() + interval '7 days') where id = v_thread;
  end if;
  return null;
end $$;
revoke execute on function public.bump_thread_alive() from public, anon, authenticated;

drop trigger if exists replies_bump_alive on public.replies;
create trigger replies_bump_alive after insert on public.replies for each row execute function public.bump_thread_alive();
drop trigger if exists thread_likes_bump_alive on public.thread_likes;
create trigger thread_likes_bump_alive after insert on public.thread_likes for each row execute function public.bump_thread_alive();
drop trigger if exists reply_likes_bump_alive on public.reply_likes;
create trigger reply_likes_bump_alive after insert on public.reply_likes for each row execute function public.bump_thread_alive();

-- 写真の「あとで消すリスト」（管理者だけが見られる）
create table if not exists public.storage_trash (
  id         bigint generated always as identity primary key,
  bucket     text not null,
  path       text not null,
  created_at timestamptz not null default now()
);
alter table public.storage_trash enable row level security;
drop policy if exists storage_trash_admin on public.storage_trash;
create policy storage_trash_admin on public.storage_trash for select to authenticated using (public.is_admin());
revoke all on public.storage_trash from anon, authenticated;
grant select on public.storage_trash to authenticated;

-- 管理者：写真を消し終わったらリストから外す
create or replace function public.admin_clear_storage_trash(p_ids bigint[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  delete from public.storage_trash where id = any(p_ids);
end $$;
revoke execute on function public.admin_clear_storage_trash(bigint[]) from public, anon;
grant execute on function public.admin_clear_storage_trash(bigint[]) to authenticated;

-- 期限切れの投稿を消す（1時間ごとに自動で実行。画面からは呼べない）
create or replace function public.purge_stale_threads()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[];
begin
  select array_agg(id) into v_ids from public.threads
   where alive_until < now() and coalesce(boosted_until, '-infinity'::timestamptz) < now();
  if v_ids is null then return 0; end if;
  insert into public.storage_trash (bucket, path)
  select 'post-images', image_path from public.threads where id = any(v_ids) and image_path is not null
  union all
  select 'post-images', image_path from public.replies where thread_id = any(v_ids) and image_path is not null;
  delete from public.threads where id = any(v_ids);
  return coalesce(array_length(v_ids, 1), 0);
end $$;
revoke execute on function public.purge_stale_threads() from public, anon, authenticated;

-- 1時間ごと（毎時7分）に掃除
select cron.unschedule(jobid) from cron.job where jobname = 'purge-stale-threads';
select cron.schedule('purge-stale-threads', '7 * * * *', $$ select public.purge_stale_threads(); $$);
