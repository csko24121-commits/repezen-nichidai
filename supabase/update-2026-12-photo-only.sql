-- =====================================================================
-- 写真だけでも投稿・返信できるようにする／返信にも写真を1枚つけられる（2026-12）
-- ・本文か写真のどちらかがあればOK（両方なしはダメ）
-- ・返信の写真も post-images の「自分のID/ランダムな名前」だけ（他人の写真は付けられない）
-- ・写真だけの返信はポイントなし（本文5文字以上のときだけ今までどおり）
-- 決まりをゆるめるだけ＋列の追加なので、今のサイトは壊れない。何度実行しても大丈夫。
-- =====================================================================
alter table public.replies add column if not exists image_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'replies_image_path_check') then
    alter table public.replies add constraint replies_image_path_check
      check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
  end if;
end $$;
grant insert (image_path) on public.replies to authenticated;

alter table public.threads drop constraint if exists threads_body_check;
alter table public.threads add constraint threads_body_check
  check (char_length(btrim(body)) <= 4000 and (char_length(btrim(body)) >= 1 or image_path is not null));
alter table public.replies drop constraint if exists replies_body_check;
alter table public.replies add constraint replies_body_check
  check (char_length(btrim(body)) <= 2000 and (char_length(btrim(body)) >= 1 or image_path is not null));

create or replace function public.before_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text; first_line text;
begin
  new.author_id := auth.uid();
  new.body := btrim(coalesce(new.body, ''));
  if new.title is null or btrim(new.title) = '' then
    first_line := btrim(regexp_replace(split_part(new.body, E'\n', 1), '\s+', ' ', 'g'));
    new.title := case when first_line = '' then '📷 写真'
                      when char_length(first_line) > 40 then left(first_line, 39) || '…' else first_line end;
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

create or replace function public.before_reply_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.author_id := auth.uid();
  new.body := btrim(coalesce(new.body, ''));
  if new.image_path is not null and split_part(new.image_path, '/', 1) <> auth.uid()::text then
    raise exception '自分の写真だけつけられます';
  end if;
  msg := public.ng_check(new.body, false);
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.replies where author_id = new.author_id and created_at > now() - interval '10 minutes') >= 15 then
    raise exception '返信が多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;
