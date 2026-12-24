-- =====================================================================
-- お知らせに写真を1枚つけられるようにする（2026-12）
-- 写真は Supabase Storage の notice-images（だれでも見られる置き場）に保存。
-- 置けるのは管理者だけ・2MBまで・JPEG/PNG/WebPだけ。画面側で小さくしてから送る。
-- 追加だけ。今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
alter table public.announcements add column if not exists image_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'announcements_image_path_check') then
    alter table public.announcements add constraint announcements_image_path_check
      check (image_path is null or image_path ~ '^[0-9a-f-]{36}\.(jpg|png|webp)$');
  end if;
end $$;
grant insert (image_path), update (image_path) on public.announcements to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('notice-images', 'notice-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

drop policy if exists notice_images_insert on storage.objects;
create policy notice_images_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'notice-images' and public.is_admin());
drop policy if exists notice_images_delete on storage.objects;
create policy notice_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'notice-images' and public.is_admin());
