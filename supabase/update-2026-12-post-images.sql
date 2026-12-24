-- =====================================================================
-- 投稿に写真を1枚つけられるようにする（2026-12）
-- 写真は Supabase Storage の post-images に「自分のID/ランダムな名前」で保存。
-- ・置けるのは自分のフォルダだけ・1人1日20枚まで・2MBまで・JPEG/PNG/WebPだけ
-- ・投稿につけられるのは自分のフォルダの写真だけ（他人の写真は付けられない）
-- ・消せるのは本人と管理者
-- 追加だけ。今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
alter table public.threads add column if not exists image_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'threads_image_path_check') then
    alter table public.threads add constraint threads_image_path_check
      check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
  end if;
end $$;
grant insert (image_path) on public.threads to authenticated;

-- 投稿のときの確認に「写真は自分のものだけ」を足す（ほかは今までと同じ）
create or replace function public.before_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text; first_line text;
begin
  new.author_id := auth.uid();
  new.body := btrim(new.body);
  if new.title is null or btrim(new.title) = '' then
    first_line := btrim(regexp_replace(split_part(coalesce(new.body, ''), E'\n', 1), '\s+', ' ', 'g'));
    new.title := case when char_length(first_line) > 40 then left(first_line, 39) || '…' else first_line end;
  end if;
  new.title := btrim(new.title);
  if new.image_path is not null and split_part(new.image_path, '/', 1) <> auth.uid()::text then
    raise exception '自分の写真だけつけられます';
  end if;
  msg := coalesce(public.ng_check(new.title, false), public.ng_check(new.body, false));
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.threads where author_id = new.author_id and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'スレッドの作成が多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('post-images', 'post-images', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update set public = true, file_size_limit = 2097152, allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp'];

-- 1人1日（日本時間）に置いた写真の数
create or replace function public.post_images_today(p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select count(*)::integer from storage.objects
  where bucket_id = 'post-images' and owner = p_user and created_at >= public.today_start_jst()
$$;
revoke all on function public.post_images_today(uuid) from public, anon;
grant execute on function public.post_images_today(uuid) to authenticated;

drop policy if exists post_images_insert on storage.objects;
create policy post_images_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'post-images'
    and (storage.foldername(name))[1] = (select auth.uid())::text
    and public.me_active()
    and public.post_images_today((select auth.uid())) < 20
  );
drop policy if exists post_images_delete on storage.objects;
create policy post_images_delete on storage.objects for delete to authenticated
  using (bucket_id = 'post-images' and ((storage.foldername(name))[1] = (select auth.uid())::text or public.is_admin()));
