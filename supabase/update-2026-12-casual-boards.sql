begin;

alter table public.boards drop constraint if exists boards_kind_check;
alter table public.boards add constraint boards_kind_check
  check (kind in ('all', 'faculty', 'department', 'course', 'circle', 'casual'));

alter table public.boards add column if not exists topic_faculty_id bigint
  references public.faculties(id) on delete set null;

create or replace function public.can_post_board(p_board bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.me_active() and exists (
    select 1 from public.boards b, public.profiles p
    where b.id = p_board and p.id = auth.uid() and (
         b.kind in ('all', 'course', 'casual')
      or (b.kind = 'faculty'    and b.faculty_id    = p.faculty_id)
      or (b.kind = 'department' and b.department_id = p.department_id)
      or (b.kind = 'circle'     and exists (select 1 from public.circle_members m
                                             where m.circle_id = b.circle_id and m.user_id = p.id))
    )
  )
$$;

create or replace function public.create_casual_board(p_name text, p_faculty_id bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]　]+', ' ', 'g'));
  v_board bigint;
  v_error text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception '掲示板名を1〜60文字で入力してください';
  end if;
  if p_faculty_id is not null and not exists (select 1 from public.faculties where id = p_faculty_id) then
    raise exception '学部を選び直してください';
  end if;
  v_error := public.ng_check(v_name, false);
  if v_error is not null then raise exception '%', v_error; end if;

  -- 同じ学部・名前で作成を重ねても、一つの掲示板を開く。
  perform pg_advisory_xact_lock(hashtextextended(
    'casual-board:' || coalesce(p_faculty_id::text, '') || ':' || lower(v_name), 0));
  select id into v_board from public.boards
   where kind = 'casual' and lower(name) = lower(v_name)
     and topic_faculty_id is not distinct from p_faculty_id order by id limit 1;

  if v_board is null then
    insert into public.boards (kind, name, topic_faculty_id)
    values ('casual', v_name, p_faculty_id) returning id into v_board;
  end if;
  return v_board;
end;
$$;

revoke all on function public.create_casual_board(text, bigint) from public, anon;
grant execute on function public.create_casual_board(text, bigint) to authenticated;

commit;
