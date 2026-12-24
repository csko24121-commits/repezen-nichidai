-- =====================================================================
-- ポイントの調整（2026-12）
--  ・ふだんの行動でもらえるポイントは 1日30ptまで（ログボ・ミッション・実績などのボーナスは別）
--  ・自分の投稿・返信・ひとことに「いいね」されると 5pt（いいねした人ごとに1回）
--  ・チャット（ランダムチャット・同期ルームの合計）は 2回話すと 1pt
-- 関数の置きかえだけ。表は変えない。何度実行しても大丈夫。
-- =====================================================================

create or replace function public.daily_point_cap()
returns integer language sql immutable set search_path = '' as $$ select 30 $$;

-- 今日の「5文字以上のメッセージ」の数（ランダムチャット＋同期ルーム）。偶数回目でポイント
create or replace function public.chat_point_due(p_user uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select ((select count(*) from public.chat_messages where sender_id = p_user and created_at >= public.today_start_jst() and char_length(body) >= 5)
        + (select count(*) from public.talk_messages where sender_id = p_user and created_at >= public.today_start_jst() and char_length(body) >= 5)) % 2 = 0
$$;
revoke all on function public.chat_point_due(uuid) from public, anon, authenticated;

create or replace function public.after_message_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare prev text; chat_today integer;
begin
  if char_length(new.body) < 5 then return new; end if;
  select body into prev from public.chat_messages
   where session_id = new.session_id and sender_id = new.sender_id and id <> new.id
   order by id desc limit 1;
  if prev is not distinct from new.body then return new; end if;
  if not public.chat_point_due(new.sender_id) then return new; end if;
  select coalesce(sum(amount), 0) into chat_today from public.point_events
   where user_id = new.sender_id and reason = 'チャットで会話' and created_at >= public.today_start_jst();
  if chat_today < public.daily_chat_point_cap() then
    perform public.award_points(new.sender_id, 1, 'チャットで会話', 'msg:' || new.id);
  end if;
  return new;
end $$;

create or replace function public.after_talk_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare prev text; chat_today integer;
begin
  update public.talk_rooms set last_message_at = new.created_at where id = new.room_id;
  update public.talk_room_members set last_read_at = new.created_at where room_id = new.room_id and user_id = new.sender_id;
  if char_length(new.body) >= 5 then
    select body into prev from public.talk_messages
     where room_id = new.room_id and sender_id = new.sender_id and id <> new.id order by id desc limit 1;
    if prev is distinct from new.body and public.chat_point_due(new.sender_id) then
      select coalesce(sum(amount), 0) into chat_today from public.point_events
       where user_id = new.sender_id and reason = 'チャットで会話' and created_at >= public.today_start_jst();
      if chat_today < public.daily_chat_point_cap() then
        perform public.award_points(new.sender_id, 1, 'チャットで会話', 'talk:' || new.id);
      end if;
    end if;
  end if;
  return new;
end $$;

create or replace function public.after_like_change()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if tg_table_name = 'thread_likes' then
    if tg_op = 'INSERT' then
      update public.threads set like_count = like_count + 1 where id = new.thread_id returning author_id into v_author;
      perform public.award_points(v_author, 5, 'いいねされた', 'tl:' || new.thread_id || ':' || new.user_id);
    else
      update public.threads set like_count = greatest(like_count - 1, 0) where id = old.thread_id;
    end if;
  else
    if tg_op = 'INSERT' then
      update public.replies set like_count = like_count + 1 where id = new.reply_id returning author_id into v_author;
      perform public.award_points(v_author, 5, 'いいねされた', 'rl:' || new.reply_id || ':' || new.user_id);
    else
      update public.replies set like_count = greatest(like_count - 1, 0) where id = old.reply_id;
    end if;
  end if;
  return coalesce(new, old);
end $$;

create or replace function public.after_diary_like()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    update public.diaries set like_count = like_count + 1 where id = new.diary_id returning author_id into v_author;
    perform public.award_points(v_author, 5, 'いいねされた', 'dl:' || new.diary_id || ':' || new.user_id);
    return new;
  else
    update public.diaries set like_count = greatest(like_count - 1, 0) where id = old.diary_id;
    return old;
  end if;
end $$;
