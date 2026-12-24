-- =====================================================================
-- 同期とつながる：少人数グループをやめる（2026-12）
-- 「へんにグループを作ると気まずい」ため、同期ルーム（学科×入学年度）だけにする。
-- 追加・置きかえのみ（表は消さない）。何度実行しても大丈夫。
-- =====================================================================

-- 参加：同期ルームだけに入る（group_id は前の画面との互換のため同期ルームのIDを返す）
create or replace function public.join_douki()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.profiles; cohort public.talk_rooms; label text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.department_id is null or me.entry_year is null then
    raise exception '学科と入学年度を登録すると参加できます';
  end if;
  select f.name || ' ' || d.name || '・' || me.entry_year || '年度入学' into label
    from public.departments d join public.faculties f on f.id = d.faculty_id where d.id = me.department_id;

  insert into public.talk_rooms (kind, faculty_id, department_id, entry_year, name)
  values ('cohort', me.faculty_id, me.department_id, me.entry_year, label)
  on conflict (department_id, entry_year) where kind = 'cohort' do nothing;
  select * into cohort from public.talk_rooms where kind = 'cohort' and department_id = me.department_id and entry_year = me.entry_year;

  if not exists (select 1 from public.talk_room_members where room_id = cohort.id and user_id = me.id) then
    insert into public.talk_room_members (room_id, user_id) values (cohort.id, me.id);
    update public.talk_rooms set member_count = member_count + 1 where id = cohort.id;
  end if;
  return jsonb_build_object('cohort_id', cohort.id, 'group_id', cohort.id);
end $$;

-- 自分のルーム一覧：同期ルームだけ
create or replace function public.my_talk_rooms()
returns table (id bigint, kind text, name text, parent_id bigint, member_count integer, last_message_at timestamptz,
               unread bigint, last_body text, last_sender text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.name, r.parent_id, r.member_count, r.last_message_at,
         (select count(*) from public.talk_messages t where t.room_id = r.id and t.created_at > m.last_read_at and t.sender_id <> auth.uid()),
         (select left(t.body, 60) from public.talk_messages t where t.room_id = r.id order by t.id desc limit 1),
         (select p.nickname from public.talk_messages t join public.profiles p on p.id = t.sender_id where t.room_id = r.id order by t.id desc limit 1)
  from public.talk_room_members m join public.talk_rooms r on r.id = m.room_id
  where m.user_id = auth.uid() and public.me_active() and r.kind = 'cohort'
  order by r.id;
$$;

revoke all on function public.join_douki(), public.my_talk_rooms() from public, anon;
grant execute on function public.join_douki(), public.my_talk_rooms() to authenticated;
