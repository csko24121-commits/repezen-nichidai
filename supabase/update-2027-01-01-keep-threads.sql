-- テスト情報・教科書の「ゆずります」「さがしてます」は、自動で消さない
--   alive_until が空（null）の投稿は、掃除の対象にならない
create or replace function public.is_keep_thread(p_title text, p_body text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_title, '') ~ '^\s*【(テスト情報|ゆずります|さがしてます)】'
      or coalesce(p_body, '') ~ '^\s*【(テスト情報|ゆずります|さがしてます)】';
$$;

create or replace function public.set_thread_alive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_keep_thread(new.title, new.body) then new.alive_until := null;
  elsif new.alive_until is null then new.alive_until := now() + interval '7 days';
  end if;
  return new;
end $$;
revoke execute on function public.set_thread_alive(), public.is_keep_thread(text, text) from public, anon, authenticated;
drop trigger if exists threads_set_alive on public.threads;
create trigger threads_set_alive before insert or update of title, body on public.threads
  for each row execute function public.set_thread_alive();

-- 返信・いいねでのばすのは、期限がある投稿だけ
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
    update public.threads set alive_until = greatest(alive_until, now() + interval '7 days')
     where id = v_thread and alive_until is not null;
  end if;
  return null;
end $$;
revoke execute on function public.bump_thread_alive() from public, anon, authenticated;

update public.threads set alive_until = null where public.is_keep_thread(title, body) and alive_until is not null;
