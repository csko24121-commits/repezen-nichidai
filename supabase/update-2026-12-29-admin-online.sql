-- =====================================================================
-- 管理画面で「いまオンラインか」を見られるようにする（2026-12-29）
--   ・残すのは「最後にサイトを開いていた時刻」だけ（1人1行を上書き。履歴は残さない）
--   ・表は直接読めない。管理者だけが admin_presence() で見られる
--   ・書きこめるのは自分の時刻だけ（touch_online() が自分のIDで書く）
-- =====================================================================
create table if not exists public.user_presence (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
alter table public.user_presence enable row level security;
revoke all on public.user_presence from public, anon, authenticated;

create or replace function public.touch_online()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then return; end if;
  insert into public.user_presence as u (user_id, last_seen_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now()
    where u.last_seen_at < now() - interval '30 seconds';
end $$;

-- p_ids を渡すとその人たちの分、渡さないと「いまオンラインの人」（3分以内）だけを返す
create or replace function public.admin_presence(p_ids uuid[] default null)
returns table (user_id uuid, seconds_ago integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception '管理者だけが使えます'; end if;
  return query
    select p.user_id, greatest(0, extract(epoch from now() - p.last_seen_at))::integer
      from public.user_presence p
     where case when p_ids is null then p.last_seen_at > now() - interval '3 minutes' else p.user_id = any(p_ids) end
     order by p.last_seen_at desc
     limit 500;
end $$;

revoke execute on function public.touch_online(), public.admin_presence(uuid[]) from public, anon;
grant execute on function public.touch_online(), public.admin_presence(uuid[]) to authenticated;
