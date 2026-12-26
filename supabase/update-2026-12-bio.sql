-- =====================================================================
-- 42. プロフィールの「ひとこと」（bio。自己紹介カードのひとことと同じ欄）
--   追加だけ：ひとことだけを変える関数と、ほかの人から見えるプロフィールに bio を足す
-- =====================================================================

-- ひとことだけ変える（60文字まで・NGワードチェック）
create or replace function public.update_my_bio(p_bio text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v text := nullif(btrim(coalesce(p_bio, '')), '');
  msg text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if v is not null and char_length(v) > 60 then raise exception 'ひとことは60文字までです'; end if;
  msg := public.ng_check(v, true);
  if msg is not null then raise exception '%', msg; end if;
  update public.profiles set bio = v where id = auth.uid();
end $$;
revoke execute on function public.update_my_bio(text) from public, anon;
grant execute on function public.update_my_bio(text) to authenticated;

-- ほかの人から見えるプロフィールに「ひとこと」を足す（列は最後に追加するだけ）
create or replace view public.public_profiles as
select p.id,
       p.nickname,
       p.faculty_id,
       f.name as faculty_name,
       case when p.show_department then p.department_id end as department_id,
       case when p.show_department then d.name end           as department_name,
       case when p.show_grade then p.grade end                as grade,
       p.equipped,
       public.level_for(p.xp)                                 as level,
       p.room_like_count,
       p.bio
  from public.profiles p
  left join public.faculties f   on f.id = p.faculty_id
  left join public.departments d on d.id = p.department_id
 where p.nickname is not null
   and public.me_active();
