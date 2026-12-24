-- =====================================================================
-- 投稿のタイトルをなくす（2026-12）
-- 画面からタイトル欄を消した。タイトルが送られてこないときは、本文の1行目（40文字まで）を自動で入れる。
-- 列は残すので、古い画面（本番）もそのまま動く。関数の置きかえだけ。何度実行しても大丈夫。
-- =====================================================================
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
  msg := coalesce(public.ng_check(new.title, false), public.ng_check(new.body, false));
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.threads where author_id = new.author_id and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'スレッドの作成が多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;
