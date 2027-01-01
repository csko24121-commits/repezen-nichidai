-- ペゼとおしゃべり（AIチャット）：使った回数だけを数える。会話の中身は保存しない
create table if not exists public.ai_chat_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  used    integer not null default 0 check (used >= 0),
  primary key (user_id, day)
);
create index if not exists ai_chat_usage_day on public.ai_chat_usage (day);
alter table public.ai_chat_usage enable row level security;   -- ポリシーなし＝画面から直接は読めない・書けない
revoke all on public.ai_chat_usage from public, anon, authenticated;

-- きょう、あと何回話せるか（1人1日20回）
create or replace function public.ai_chat_left()
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.me_active(), false) then raise exception 'ログインが必要です'; end if;
  return greatest(0, 20 - coalesce((select used from public.ai_chat_usage
    where user_id = auth.uid() and day = (now() at time zone 'Asia/Tokyo')::date), 0));
end $$;

-- 1回分を使う。返り値＝残り回数。使えないときは -1（自分の分がない）／ -2（全員分の上限400回）
create or replace function public.ai_chat_take()
returns integer language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Tokyo')::date; n integer;
begin
  if not coalesce(public.me_active(), false) then raise exception 'ログインが必要です'; end if;
  if coalesce((select sum(used) from public.ai_chat_usage where day = today), 0) >= 400 then return -2; end if;
  delete from public.ai_chat_usage where user_id = auth.uid() and day < today;
  insert into public.ai_chat_usage as u (user_id, day, used) values (auth.uid(), today, 1)
  on conflict (user_id, day) do update set used = u.used + 1 where u.used < 20
  returning used into n;
  if n is null then return -1; end if;
  return 20 - n;
end $$;

revoke execute on function public.ai_chat_left(), public.ai_chat_take() from public, anon;
grant execute on function public.ai_chat_left(), public.ai_chat_take() to authenticated;
