-- =====================================================================
--  レペゼン日大「同期とつながる」（2026年12月）
--  ・入学年度と自己紹介カード（出身・趣味・入りたいサークル・ひとこと）
--  ・同期ルーム（同じ学科×同じ入学年度）と、その中の少人数グループ（最大6人・自動で振り分け）
--  ・参加は本人が選んだときだけ。メッセージとメンバーは参加者しか見られない
--  追加だけなので、今のサイトは壊れません。何回実行しても大丈夫です。
-- =====================================================================

-- 1. プロフィールに入学年度と自己紹介カードを追加
alter table public.profiles
  add column if not exists entry_year    smallint check (entry_year is null or entry_year between 2000 and 2100),
  add column if not exists hometown      text check (hometown is null or char_length(hometown) <= 10),
  add column if not exists hobbies       text[] not null default '{}' check (cardinality(hobbies) <= 8),
  add column if not exists club_interest text check (club_interest is null or char_length(club_interest) <= 40),
  add column if not exists bio           text check (bio is null or char_length(bio) <= 120);

-- 自己紹介カードの更新（NGワード・連絡先の交換は禁止）
create or replace function public.update_my_intro(
  p_entry_year smallint, p_hometown text, p_hobbies text[], p_club text, p_bio text)
returns void language plpgsql security definer set search_path = '' as $$
declare msg text; h text; clean text[] := '{}';
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_entry_year is not null and (p_entry_year < extract(year from now())::int - 8 or p_entry_year > extract(year from now())::int + 1) then
    raise exception '入学年度を確認してください';
  end if;
  foreach h in array coalesce(p_hobbies, '{}') loop
    h := btrim(h);
    if h <> '' and char_length(h) <= 16 and not h = any(clean) then clean := clean || h; end if;
  end loop;
  if cardinality(clean) > 8 then raise exception '趣味は8つまでです'; end if;
  msg := coalesce(public.ng_check(nullif(btrim(p_hometown), ''), true), public.ng_check(array_to_string(clean, ' '), true),
                  public.ng_check(nullif(btrim(p_club), ''), true), public.ng_check(nullif(btrim(p_bio), ''), true));
  if msg is not null then raise exception '%', msg; end if;
  update public.profiles set entry_year = p_entry_year, hometown = nullif(btrim(p_hometown), ''), hobbies = clean,
    club_interest = nullif(btrim(p_club), ''), bio = nullif(btrim(p_bio), '')
  where id = auth.uid();
end $$;

-- 2. 部屋（同期ルーム・グループ）
create table if not exists public.talk_rooms (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('cohort', 'group')),
  faculty_id    bigint references public.faculties(id) on delete cascade,
  department_id bigint references public.departments(id) on delete cascade,
  entry_year    smallint,
  parent_id     bigint references public.talk_rooms(id) on delete cascade,   -- グループ → 同期ルーム
  name          text not null check (char_length(name) between 1 and 60),
  member_count  integer not null default 0,
  last_message_at timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists talk_rooms_cohort_unique on public.talk_rooms (department_id, entry_year) where kind = 'cohort';
create index if not exists talk_rooms_parent_idx on public.talk_rooms (parent_id) where kind = 'group';

create table if not exists public.talk_room_members (
  room_id      bigint not null references public.talk_rooms(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists talk_room_members_user_idx on public.talk_room_members (user_id);

create table if not exists public.talk_messages (
  id         bigint generated always as identity primary key,
  room_id    bigint not null references public.talk_rooms(id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists talk_messages_room_idx on public.talk_messages (room_id, id desc);
create index if not exists talk_messages_sender_idx on public.talk_messages (sender_id, created_at desc);

-- 自分がその部屋のメンバーか
create or replace function public.is_room_member(p_room bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.talk_room_members where room_id = p_room and user_id = auth.uid())
$$;

-- 3. 読み書きのルール
alter table public.talk_rooms enable row level security;
alter table public.talk_room_members enable row level security;
alter table public.talk_messages enable row level security;
drop policy if exists talk_rooms_read on public.talk_rooms;
create policy talk_rooms_read on public.talk_rooms for select to authenticated
  using (public.me_active() and (public.is_room_member(id) or public.is_admin()));
drop policy if exists talk_members_read on public.talk_room_members;
create policy talk_members_read on public.talk_room_members for select to authenticated
  using (public.me_active() and (public.is_room_member(room_id) or public.is_admin()));
drop policy if exists talk_members_update on public.talk_room_members;
create policy talk_members_update on public.talk_room_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists talk_messages_read on public.talk_messages;
create policy talk_messages_read on public.talk_messages for select to authenticated
  using (public.me_active() and (public.is_room_member(room_id) or public.is_admin()));
drop policy if exists talk_messages_insert on public.talk_messages;
create policy talk_messages_insert on public.talk_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_room_member(room_id));
drop policy if exists talk_messages_delete on public.talk_messages;
create policy talk_messages_delete on public.talk_messages for delete to authenticated
  using (sender_id = (select auth.uid()) or public.is_admin());

revoke all on public.talk_rooms, public.talk_room_members, public.talk_messages from anon, authenticated;
grant select on public.talk_rooms, public.talk_room_members, public.talk_messages to authenticated;
grant update (last_read_at) on public.talk_room_members to authenticated;
grant insert (room_id, body) on public.talk_messages to authenticated;
grant delete on public.talk_messages to authenticated;

-- 4. メッセージを送るとき：NGワード・連絡先の交換禁止・連投防止・チャット停止中は送れない
create or replace function public.before_talk_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.sender_id := auth.uid();
  new.body := btrim(new.body);
  new.created_at := now();
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.profiles where id = new.sender_id and chat_banned) then
    raise exception '通報が多かったため、いまはメッセージを送れません';
  end if;
  msg := public.ng_check(new.body, true);
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.talk_messages where sender_id = new.sender_id
        and created_at > now() - interval '20 seconds') >= 8 then
    raise exception '送信が速すぎます。少し待ってください';
  end if;
  return new;
end $$;

create or replace function public.after_talk_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare prev text; chat_today integer;
begin
  update public.talk_rooms set last_message_at = new.created_at where id = new.room_id;
  update public.talk_room_members set last_read_at = new.created_at where room_id = new.room_id and user_id = new.sender_id;
  -- ポイントはランダムチャットと同じ「1日30ptまで」の枠を使う
  if char_length(new.body) >= 5 then
    select body into prev from public.talk_messages
     where room_id = new.room_id and sender_id = new.sender_id and id <> new.id order by id desc limit 1;
    if prev is distinct from new.body then
      select coalesce(sum(amount), 0) into chat_today from public.point_events
       where user_id = new.sender_id and reason = 'チャットで会話' and created_at >= public.today_start_jst();
      if chat_today < public.daily_chat_point_cap() then
        perform public.award_points(new.sender_id, 1, 'チャットで会話', 'talk:' || new.id);
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists talk_messages_before on public.talk_messages;
create trigger talk_messages_before before insert on public.talk_messages for each row execute function public.before_talk_message();
drop trigger if exists talk_messages_after on public.talk_messages;
create trigger talk_messages_after after insert on public.talk_messages for each row execute function public.after_talk_message();

-- 5. 同期ルームに参加（なければ作る）＋少人数グループに自動で入る
create or replace function public.join_douki()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.profiles; cohort public.talk_rooms; grp public.talk_rooms; n int; label text;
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

  -- すでにこの同期のグループに入っていれば、そのまま
  select g.* into grp from public.talk_rooms g join public.talk_room_members m on m.room_id = g.id and m.user_id = me.id
   where g.kind = 'group' and g.parent_id = cohort.id limit 1;
  if not found then
    -- 空きのある（6人未満の）グループを、人数の多い順に埋める
    select * into grp from public.talk_rooms
     where kind = 'group' and parent_id = cohort.id and member_count < 6
     order by member_count desc, id limit 1 for update skip locked;
    if not found then
      select count(*) + 1 into n from public.talk_rooms where kind = 'group' and parent_id = cohort.id;
      insert into public.talk_rooms (kind, faculty_id, department_id, entry_year, parent_id, name)
      values ('group', me.faculty_id, me.department_id, me.entry_year, cohort.id, 'グループ' || n)
      returning * into grp;
    end if;
    insert into public.talk_room_members (room_id, user_id) values (grp.id, me.id);
    update public.talk_rooms set member_count = member_count + 1 where id = grp.id;
  end if;
  return jsonb_build_object('cohort_id', cohort.id, 'group_id', grp.id);
end $$;

-- 部屋から抜ける（同期ルームを抜けると、その中のグループからも抜ける）
create or replace function public.leave_talk_room(p_room bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.talk_rooms; ids bigint[];
begin
  select * into r from public.talk_rooms where id = p_room;
  if not found then return; end if;
  ids := array[r.id];
  if r.kind = 'cohort' then
    ids := ids || array(select g.id from public.talk_rooms g where g.parent_id = r.id);
  end if;
  with gone as (delete from public.talk_room_members where user_id = auth.uid() and room_id = any(ids) returning room_id)
  update public.talk_rooms t set member_count = greatest(member_count - 1, 0) from gone where t.id = gone.room_id;
end $$;

-- 6. 部屋のメンバーと自己紹介カード（共通点つき）。メンバーだけが見られる
create or replace function public.talk_room_people(p_room bigint)
returns table (user_id uuid, nickname text, equipped jsonb, hometown text, hobbies text[], club_interest text, bio text,
               same_hometown boolean, common_hobbies text[], same_club boolean, is_me boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select * from public.profiles where id = auth.uid())
  select p.id, p.nickname, p.equipped, p.hometown, p.hobbies, p.club_interest, p.bio,
         p.hometown is not null and p.hometown = me.hometown,
         array(select x from unnest(p.hobbies) x where x = any(me.hobbies)),
         p.club_interest is not null and p.club_interest = me.club_interest,
         p.id = me.id
  from public.talk_room_members m join public.profiles p on p.id = m.user_id cross join me
  where m.room_id = p_room and public.is_room_member(p_room) and public.me_active()
    and not p.is_banned and p.nickname is not null
    and not public.is_blocked_between(me.id, p.id)
  order by (p.id = me.id) desc,
    ((p.hometown is not null and p.hometown = me.hometown)::int
     + cardinality(array(select x from unnest(p.hobbies) x where x = any(me.hobbies)))
     + (p.club_interest is not null and p.club_interest = me.club_interest)::int) desc,
    m.joined_at;
$$;

-- 7. 自分の部屋の一覧（未読の数つき）
create or replace function public.my_talk_rooms()
returns table (id bigint, kind text, name text, parent_id bigint, member_count integer, last_message_at timestamptz,
               unread bigint, last_body text, last_sender text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.name, r.parent_id, r.member_count, r.last_message_at,
         (select count(*) from public.talk_messages t where t.room_id = r.id and t.created_at > m.last_read_at and t.sender_id <> auth.uid()),
         (select left(t.body, 60) from public.talk_messages t where t.room_id = r.id order by t.id desc limit 1),
         (select p.nickname from public.talk_messages t join public.profiles p on p.id = t.sender_id where t.room_id = r.id order by t.id desc limit 1)
  from public.talk_room_members m join public.talk_rooms r on r.id = m.room_id
  where m.user_id = auth.uid() and public.me_active()
  order by (r.kind = 'cohort') desc, r.id;
$$;

revoke all on function public.update_my_intro(smallint, text, text[], text, text), public.join_douki(),
  public.leave_talk_room(bigint), public.talk_room_people(bigint), public.my_talk_rooms(), public.is_room_member(bigint) from public, anon;
grant execute on function public.update_my_intro(smallint, text, text[], text, text), public.join_douki(),
  public.leave_talk_room(bigint), public.talk_room_people(bigint), public.my_talk_rooms(), public.is_room_member(bigint) to authenticated;

-- 8. 通報：部屋のメッセージも通報できるようにする（3人以上から通報されたらメッセージ停止）
--    ※ ひとこと（diary）・ルームノート（room_note）の通報は本番の定義をそのまま引き継ぐ
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('thread', 'reply', 'chat', 'diary', 'room_note', 'talk'));

create or replace function public.before_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions; t public.talk_messages;
begin
  new.reporter_id := auth.uid();
  new.status := 'open';
  if (select count(*) from public.reports where reporter_id = new.reporter_id
        and created_at > now() - interval '1 day') >= 20 then
    raise exception '通報が多すぎます';
  end if;
  if new.target_type = 'thread' then
    if not public.can_read_thread(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.threads where id = new.target_id;
  elsif new.target_type = 'reply' then
    if not public.can_read_reply(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.replies where id = new.target_id;
  elsif new.target_type = 'diary' then
    select author_id into new.reported_user_id from public.diaries where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  elsif new.target_type = 'room_note' then
    select author_id into new.reported_user_id from public.room_notes where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  elsif new.target_type = 'talk' then
    select * into t from public.talk_messages where id = new.target_id;
    if not found or not public.is_room_member(t.room_id) then raise exception 'メッセージが見つかりません'; end if;
    new.reported_user_id := t.sender_id;
  else
    select * into s from public.chat_sessions where id = new.target_id and new.reporter_id in (user_a, user_b);
    if not found then raise exception 'チャットが見つかりません'; end if;
    new.reported_user_id := case when s.user_a = new.reporter_id then s.user_b else s.user_a end;
  end if;
  if new.reported_user_id = new.reporter_id then raise exception '自分は通報できません'; end if;
  return new;
end $$;

create or replace function public.after_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_type in ('chat', 'talk') and (
     select count(distinct reporter_id) from public.reports
      where target_type in ('chat', 'talk') and reported_user_id = new.reported_user_id
        and status = 'open' and created_at > now() - interval '30 days') >= 3 then
    update public.profiles set chat_banned = true where id = new.reported_user_id;
    delete from public.chat_queue where user_id = new.reported_user_id;
  end if;
  return new;
end $$;

-- 9. リアルタイム（新しいメッセージがすぐ届く）
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'talk_messages') then
    alter publication supabase_realtime add table public.talk_messages;
  end if;
end $$;

-- 完了！
