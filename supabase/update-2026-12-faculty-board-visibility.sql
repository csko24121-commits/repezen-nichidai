begin;

-- 新規作成や公開設定の変更でも、学部掲示板は所属者向けにそろえる。
create or replace function public.enforce_faculty_board_visibility()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.read_scope := 'members';
  return new;
end;
$$;

revoke all on function public.enforce_faculty_board_visibility() from public, anon, authenticated;

drop trigger if exists enforce_faculty_board_visibility on public.boards;
create trigger enforce_faculty_board_visibility
before insert or update of kind, read_scope on public.boards
for each row when (new.kind = 'faculty')
execute function public.enforce_faculty_board_visibility();

-- 掲示板・投稿・返信は既存のRLSで read_scope を参照する。
update public.boards
set read_scope = 'members'
where kind = 'faculty' and read_scope <> 'members';

commit;
