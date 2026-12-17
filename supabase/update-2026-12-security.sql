-- =====================================================================
--  レペゼン日大 セキュリティ改善（2026年12月）
--  すでに schema.sql を実行して動いているデータベース向けです。
--  Supabase の「SQL Editor」にこのファイルの中身を全部貼り付けて「Run」。
--  何回実行しても大丈夫です。
-- =====================================================================

-- 1. これから新しく作る表・関数を、最初はだれも使えない状態にする
--    （Supabase は新しく作ったものを自動で全員に公開してしまうため）
--    新しく追加したときは、schema.sql の「16. 権限」と同じように grant を自分で書くこと。
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- 関数は PostgreSQL が「全員（public）に実行を許可」するのが標準なので、それもやめる
alter default privileges revoke execute on functions from public;

-- 2. 3人の通報で自動チャット停止 → 「最近30日」の「未対応」の通報だけを数える
--    （運営が「対応済み」にした通報は数えない。組んで無実の人を止めるのを防ぐ）
create or replace function public.after_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_type = 'chat' and (
     select count(distinct reporter_id) from public.reports
      where target_type = 'chat' and reported_user_id = new.reported_user_id
        and status = 'open' and created_at > now() - interval '30 days') >= 3 then
    update public.profiles set chat_banned = true where id = new.reported_user_id;
    delete from public.chat_queue where user_id = new.reported_user_id;
  end if;
  return new;
end $$;

-- 3. 利用停止中・規約未同意の人は、他の人のプロフィールを読めないようにする
create or replace view public.public_profiles as
select p.id,
       p.nickname,
       p.faculty_id,
       f.name as faculty_name,
       case when p.show_department then p.department_id end as department_id,
       case when p.show_department then d.name end           as department_name,
       case when p.show_grade then p.grade end                as grade,
       p.equipped
  from public.profiles p
  left join public.faculties f   on f.id = p.faculty_id
  left join public.departments d on d.id = p.department_id
 where p.nickname is not null
   and public.me_active();

-- 念のため権限をそろえ直す（ログインしていない人は読めない）
revoke all on public.public_profiles from anon, authenticated;
grant select on public.public_profiles to authenticated;

-- 完了！
