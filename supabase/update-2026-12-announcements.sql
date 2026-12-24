-- =====================================================================
-- 運営からのお知らせ（2026-12）
-- 書く・直す・消すのは管理者だけ。読むのはログインしている人全員。
-- 追加だけ。今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
create table if not exists public.announcements (
  id         bigint generated always as identity primary key,
  title      text not null check (char_length(btrim(title)) between 1 and 60),
  body       text not null check (char_length(btrim(body)) between 1 and 1000),
  pinned     boolean not null default false,
  created_by uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.announcements alter column created_by drop not null;
create index if not exists announcements_list_idx on public.announcements (pinned desc, created_at desc);

alter table public.announcements enable row level security;
drop policy if exists announcements_read on public.announcements;
create policy announcements_read on public.announcements for select to authenticated using (public.me_active());
drop policy if exists announcements_insert on public.announcements;
create policy announcements_insert on public.announcements for insert to authenticated
  with check (public.is_admin() and created_by = (select auth.uid()));
drop policy if exists announcements_update on public.announcements;
create policy announcements_update on public.announcements for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
drop policy if exists announcements_delete on public.announcements;
create policy announcements_delete on public.announcements for delete to authenticated using (public.is_admin());

revoke all on public.announcements from anon, authenticated;
grant select on public.announcements to authenticated;
grant insert (title, body, pinned), update (title, body, pinned), delete on public.announcements to authenticated;
