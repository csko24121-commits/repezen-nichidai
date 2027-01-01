-- =====================================================================
-- いいねした人の一覧（投稿した本人だけが見られる）
--   ・named = true のいいねだけ名前を出す。「名前が見えます」と案内が出る新しい画面から押したときだけ true になる
--     （それより前のいいね・古い画面からのいいねは false のままで、「ほか○人」とだけ出る）
--   ・表の読み取りルール（自分のいいねしか読めない）は変えない。一覧はこの関数だけが返す
-- =====================================================================
alter table public.thread_likes add column if not exists named boolean not null default false;
alter table public.reply_likes  add column if not exists named boolean not null default false;
grant insert (named) on public.thread_likes, public.reply_likes to authenticated;

create or replace function public.post_likers(p_kind text, p_id bigint)
returns table (user_id uuid, liked_at timestamptz)
language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_author uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_kind = 'thread' then
    select t.author_id into v_author from public.threads t where t.id = p_id;
  elsif p_kind = 'reply' then
    select r.author_id into v_author from public.replies r where r.id = p_id;
  end if;
  if v_author is distinct from me then raise exception '自分の投稿だけ見られます'; end if;
  return query
    select l.user_id, l.created_at from (
      select tl.user_id, tl.created_at from public.thread_likes tl
       where p_kind = 'thread' and tl.thread_id = p_id and tl.named
      union all
      select rl.user_id, rl.created_at from public.reply_likes rl
       where p_kind = 'reply' and rl.reply_id = p_id and rl.named
    ) l
    where not exists (select 1 from public.blocks b
                       where (b.blocker_id = l.user_id and b.blocked_id = me)
                          or (b.blocker_id = me and b.blocked_id = l.user_id))
    order by l.created_at desc limit 200;
end $$;
revoke execute on function public.post_likers(text, bigint) from public, anon;
grant execute on function public.post_likers(text, bigint) to authenticated;
