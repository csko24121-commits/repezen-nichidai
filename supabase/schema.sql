-- =====================================================================
--  レペゼン日大 データベース設定
--  使い方：Supabase の「SQL Editor」にこのファイルの中身を全部貼り付けて「Run」
--  （1回だけ実行してください。2回目以降はエラーになります）
-- =====================================================================
--  セキュリティの考え方
--   * すべてのテーブルで RLS（行レベルセキュリティ）を有効にしています
--   * ポイント・購入・マッチングなど「ズルされたら困る処理」は
--     すべてデータベースの中の関数で行い、画面側からは直接変更できません
--   * 日本大学のメール（@g.nihon-u.ac.jp）以外ではアカウントを作れません
--   * メールアドレスは他のユーザーには一切見えません
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. メールアドレスのチェック
-- ---------------------------------------------------------------------
create or replace function public.is_allowed_email(p_email text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(lower(p_email) ~ '^[a-z0-9._%+-]+@g\.nihon-u\.ac\.jp$', false)
$$;

-- ---------------------------------------------------------------------
-- 1. 学部・学科
-- ---------------------------------------------------------------------
create table public.faculties (
  id         bigint generated always as identity primary key,
  name       text not null unique check (char_length(name) between 1 and 40),
  sort       integer not null default 0
);

create table public.departments (
  id         bigint generated always as identity primary key,
  faculty_id bigint not null references public.faculties(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  sort       integer not null default 0,
  unique (faculty_id, name)
);

-- ---------------------------------------------------------------------
-- 2. プロフィール（本人と管理者だけが直接読める）
-- ---------------------------------------------------------------------
create table public.profiles (
  id                   uuid primary key references auth.users(id) on delete cascade,
  nickname             text check (nickname is null or char_length(nickname) between 2 and 16),
  faculty_id           bigint references public.faculties(id) on delete set null,
  department_id        bigint references public.departments(id) on delete set null,
  grade                smallint check (grade between 1 and 6),
  show_department      boolean not null default false,
  show_grade           boolean not null default false,
  points               integer not null default 0 check (points >= 0),
  equipped             jsonb   not null default '{}'::jsonb,
  is_admin             boolean not null default false,
  is_banned            boolean not null default false,
  chat_banned          boolean not null default false,
  terms_agreed_at      timestamptz,
  chat_terms_agreed_at timestamptz,
  created_at           timestamptz not null default now()
);
create unique index profiles_nickname_unique on public.profiles (lower(nickname));

-- 新しいユーザーが作られたとき：大学メール以外は拒否し、プロフィールを作る
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_allowed_email(new.email) then
    raise exception '日本大学のメールアドレス（@g.nihon-u.ac.jp）でのみ登録できます';
  end if;
  insert into public.profiles (id) values (new.id);
  return new;
end $$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- メールアドレスを大学以外に変更するのも拒否
create or replace function public.block_email_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.email is distinct from old.email and not public.is_allowed_email(new.email) then
    raise exception '日本大学のメールアドレス以外には変更できません';
  end if;
  return new;
end $$;

create trigger on_auth_user_email_change
  before update of email on auth.users
  for each row execute function public.block_email_change();

-- ---------------------------------------------------------------------
-- 3. 権限チェック用の関数（RLS の中で使う）
-- ---------------------------------------------------------------------
create or replace function public.me_active()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and not is_banned and nickname is not null
      and terms_agreed_at is not null
  )
$$;

create or replace function public.is_admin()
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.profiles where id = auth.uid() and is_admin and not is_banned)
$$;

-- ---------------------------------------------------------------------
-- 4. 授業・掲示板
-- ---------------------------------------------------------------------
create table public.courses (
  id          bigint generated always as identity primary key,
  name        text not null check (char_length(btrim(name)) between 1 and 60),
  teacher     text check (teacher is null or char_length(teacher) <= 30),
  faculty_id  bigint references public.faculties(id) on delete set null,
  created_by  uuid default auth.uid() references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  -- 同じ授業の重複作成を防ぐためのキー（空白・大文字小文字を無視）
  norm_key    text generated always as (
                lower(regexp_replace(name || '|' || coalesce(teacher, '') || '|' || coalesce(faculty_id::text, ''),
                                     '[[:space:]　]+', '', 'g'))
              ) stored unique
);

create table public.boards (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('all', 'faculty', 'department', 'course')),
  faculty_id    bigint unique references public.faculties(id) on delete cascade,
  department_id bigint unique references public.departments(id) on delete cascade,
  course_id     bigint unique references public.courses(id) on delete cascade,
  name          text not null,
  -- everyone: ログインしている全員が読める / members: 所属している人だけ読める
  read_scope    text not null default 'everyone' check (read_scope in ('everyone', 'members')),
  created_at    timestamptz not null default now()
);
create unique index boards_one_all on public.boards (kind) where kind = 'all';

-- 学部・学科・授業が増えたら掲示板も自動で作る
create or replace function public.create_board_for()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_fac text;
begin
  if tg_table_name = 'faculties' then
    insert into public.boards (kind, faculty_id, name) values ('faculty', new.id, new.name);
  elsif tg_table_name = 'departments' then
    select name into v_fac from public.faculties where id = new.faculty_id;
    insert into public.boards (kind, department_id, name) values ('department', new.id, v_fac || ' ' || new.name);
  elsif tg_table_name = 'courses' then
    insert into public.boards (kind, course_id, name)
    values ('course', new.id, new.name || coalesce('（' || nullif(btrim(new.teacher), '') || '）', ''));
  end if;
  return new;
end $$;

create trigger faculties_board after insert on public.faculties for each row execute function public.create_board_for();
create trigger departments_board after insert on public.departments for each row execute function public.create_board_for();
create trigger courses_board after insert on public.courses for each row execute function public.create_board_for();

-- 名前を変えたら掲示板名も変える
create or replace function public.rename_board_for()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'faculties' then
    update public.boards set name = new.name where faculty_id = new.id;
    update public.boards b set name = new.name || ' ' || d.name
      from public.departments d where b.department_id = d.id and d.faculty_id = new.id;
  elsif tg_table_name = 'departments' then
    update public.boards set name = (select name from public.faculties where id = new.faculty_id) || ' ' || new.name
      where department_id = new.id;
  end if;
  return new;
end $$;

create trigger faculties_rename after update of name on public.faculties for each row execute function public.rename_board_for();
create trigger departments_rename after update of name on public.departments for each row execute function public.rename_board_for();

create or replace function public.can_post_board(p_board bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.me_active() and exists (
    select 1 from public.boards b, public.profiles p
    where b.id = p_board and p.id = auth.uid() and (
         b.kind in ('all', 'course')
      or (b.kind = 'faculty'    and b.faculty_id    = p.faculty_id)
      or (b.kind = 'department' and b.department_id = p.department_id)
    )
  )
$$;

create or replace function public.can_read_board(p_board bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_admin() or (public.me_active() and exists (
    select 1 from public.boards b where b.id = p_board
      and (b.read_scope = 'everyone' or public.can_post_board(p_board))
  ))
$$;

create table public.threads (
  id               bigint generated always as identity primary key,
  board_id         bigint not null references public.boards(id) on delete cascade,
  author_id        uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  title            text not null check (char_length(btrim(title)) between 1 and 80),
  body             text not null check (char_length(btrim(body)) between 1 and 4000),
  reply_count      integer not null default 0,
  like_count       integer not null default 0,
  last_activity_at timestamptz not null default now(),
  created_at       timestamptz not null default now()
);
create index threads_board_idx on public.threads (board_id, created_at desc);

create table public.replies (
  id         bigint generated always as identity primary key,
  thread_id  bigint not null references public.threads(id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 2000),
  like_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index replies_thread_idx on public.replies (thread_id, created_at);

create table public.thread_likes (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  thread_id  bigint not null references public.threads(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, thread_id)
);

create table public.reply_likes (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  reply_id   bigint not null references public.replies(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, reply_id)
);

create or replace function public.can_read_thread(p_thread bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.threads t where t.id = p_thread and public.can_read_board(t.board_id))
$$;

create or replace function public.can_post_thread(p_thread bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.threads t where t.id = p_thread and public.can_post_board(t.board_id))
$$;

create or replace function public.can_read_reply(p_reply bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.replies r where r.id = p_reply and public.can_read_thread(r.thread_id))
$$;

-- ---------------------------------------------------------------------
-- 5. NGワード（管理者が追加・削除できる）
-- ---------------------------------------------------------------------
create table public.ng_words (
  word text primary key check (char_length(word) between 1 and 30)
);
insert into public.ng_words (word) values
  ('死ね'), ('しね'), ('氏ね'), ('殺す'), ('ころす'), ('消えろ'), ('きえろ'),
  ('キモい'), ('きもい'), ('ブス'), ('ガイジ'), ('池沼');

-- 文字を比較しやすい形にそろえる（全角英数→半角、小文字、空白除去）
create or replace function public.normalize_text(p text)
returns text language sql immutable set search_path = '' as $$
  select lower(regexp_replace(
    translate(coalesce(p, ''),
      '０１２３４５６７８９ＡＢＣＤＥＦＧＨＩＪＫＬＭＮＯＰＱＲＳＴＵＶＷＸＹＺａｂｃｄｅｆｇｈｉｊｋｌｍｎｏｐｑｒｓｔｕｖｗｘｙｚ＠．＿－ー―−',
      '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz@._----'),
    '[[:space:]　]+', '', 'g'))
$$;

-- 問題があればエラーメッセージを返す（問題なければ null）
create or replace function public.ng_check(p_text text, p_chat boolean)
returns text language plpgsql stable security definer set search_path = '' as $$
declare
  t text := public.normalize_text(p_text);
  digits text;
begin
  if exists (select 1 from public.ng_words w where position(public.normalize_text(w.word) in t) > 0) then
    return '不適切な言葉が含まれています';
  end if;
  if p_chat then
    -- 「ライン」を含む普通の言葉は先に取り除いておく（誤ブロック防止）
    t := regexp_replace(t, '(オンライン|デッドライン|ガイドライン|ラインナップ|アンダーライン|ラインマーカー|ボーダーライン|タイムライン|ヘッドライン|パイプライン|スタートライン|ゴールライン|ライン工|生産ライン)', '', 'g');
    digits := regexp_replace(t, '[^0-9]', '', 'g');
    if t ~ '0[0-9]{9,10}' or t ~ '0[0-9]{1,4}-[0-9]{1,4}-[0-9]{3,4}' or digits ~ '^0[0-9]{9,10}$' then
      return '電話番号は送れません（個人情報を守るため）';
    end if;
    if t ~ '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' then
      return 'メールアドレスは送れません（個人情報を守るため）';
    end if;
    if t ~ '(^|[^a-z])line' or t ~ '(ライン|らいん|インスタ|いんすた|instagram|insta|twitter|ツイッター|discord|ディスコード|tiktok|ティックトック|kakao|カカオ|snapchat|telegram)' then
      return 'SNSや連絡先の交換はできません（個人情報を守るため）';
    end if;
    if t ~ '@[a-z0-9_.]{3,}' then
      return 'SNSのIDは送れません（個人情報を守るため）';
    end if;
    if t ~ '(https?://|www\.)' then
      return 'チャットではURLは送れません';
    end if;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------------
-- 6. ポイント
-- ---------------------------------------------------------------------
create table public.point_events (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  amount     integer not null,
  reason     text not null,
  ref        text,
  created_at timestamptz not null default now()
);
create unique index point_events_ref_unique on public.point_events (ref) where ref is not null;
create index point_events_user_idx on public.point_events (user_id, created_at desc);

-- 1日に獲得できる上限（日本時間で計算）
create or replace function public.daily_point_cap() returns integer language sql immutable set search_path = '' as $$ select 100 $$;
create or replace function public.daily_chat_point_cap() returns integer language sql immutable set search_path = '' as $$ select 30 $$;

create or replace function public.today_start_jst()
returns timestamptz language sql stable set search_path = '' as $$
  select (date_trunc('day', now() at time zone 'Asia/Tokyo')) at time zone 'Asia/Tokyo'
$$;

-- ポイントを付与する（画面からは呼べない。内部専用）
create or replace function public.award_points(p_user uuid, p_amount integer, p_reason text, p_ref text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare earned integer; give integer;
begin
  if p_user is null or p_amount <= 0 then return 0; end if;
  perform 1 from public.profiles where id = p_user for update;  -- 同時実行で上限を超えないように
  if p_ref is not null and exists (select 1 from public.point_events where ref = p_ref) then
    return 0;
  end if;
  select coalesce(sum(amount), 0) into earned
    from public.point_events
   where user_id = p_user and amount > 0 and created_at >= public.today_start_jst();
  give := least(p_amount, public.daily_point_cap() - earned);
  if give <= 0 then return 0; end if;
  insert into public.point_events (user_id, amount, reason, ref) values (p_user, give, p_reason, p_ref);
  update public.profiles set points = points + give where id = p_user;
  return give;
end $$;

-- ---------------------------------------------------------------------
-- 7. 掲示板の投稿時の処理（連投制限・NGワード・ポイント・件数）
-- ---------------------------------------------------------------------
create or replace function public.before_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.author_id := auth.uid();
  new.title := btrim(new.title);
  new.body := btrim(new.body);
  msg := coalesce(public.ng_check(new.title, false), public.ng_check(new.body, false));
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.threads where author_id = new.author_id
        and created_at > now() - interval '10 minutes') >= 5 then
    raise exception 'スレッドの作成が多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;

create or replace function public.after_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if char_length(new.body) >= 10 and not exists (
    select 1 from public.threads where author_id = new.author_id and id <> new.id
      and body = new.body and created_at > now() - interval '1 day'
  ) then
    perform public.award_points(new.author_id, 5, 'スレッドを作成', 'thread:' || new.id);
  end if;
  return new;
end $$;

create trigger threads_before_insert before insert on public.threads for each row execute function public.before_thread_insert();
create trigger threads_after_insert after insert on public.threads for each row execute function public.after_thread_insert();

create or replace function public.before_reply_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.author_id := auth.uid();
  new.body := btrim(new.body);
  msg := public.ng_check(new.body, false);
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.replies where author_id = new.author_id
        and created_at > now() - interval '10 minutes') >= 15 then
    raise exception '返信が多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;

create or replace function public.after_reply_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.threads set reply_count = reply_count + 1, last_activity_at = now() where id = new.thread_id;
    if char_length(new.body) >= 5 and not exists (
      select 1 from public.replies where author_id = new.author_id and id <> new.id
        and body = new.body and created_at > now() - interval '1 day'
    ) then
      perform public.award_points(new.author_id, 2, '返信', 'reply:' || new.id);
    end if;
    return new;
  else
    update public.threads set reply_count = greatest(reply_count - 1, 0) where id = old.thread_id;
    return old;
  end if;
end $$;

create trigger replies_before_insert before insert on public.replies for each row execute function public.before_reply_insert();
create trigger replies_after_change after insert or delete on public.replies for each row execute function public.after_reply_change();

-- いいね：自分の投稿にはできない。いいねされた人に +1（同じ人からは1回だけ）
create or replace function public.before_like_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  new.user_id := auth.uid();
  if tg_table_name = 'thread_likes' then
    select author_id into v_author from public.threads where id = new.thread_id;
  else
    select author_id into v_author from public.replies where id = new.reply_id;
  end if;
  if v_author = new.user_id then
    raise exception '自分の投稿にはいいねできません';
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
      perform public.award_points(v_author, 1, 'いいねされた', 'tl:' || new.thread_id || ':' || new.user_id);
    else
      update public.threads set like_count = greatest(like_count - 1, 0) where id = old.thread_id;
    end if;
  else
    if tg_op = 'INSERT' then
      update public.replies set like_count = like_count + 1 where id = new.reply_id returning author_id into v_author;
      perform public.award_points(v_author, 1, 'いいねされた', 'rl:' || new.reply_id || ':' || new.user_id);
    else
      update public.replies set like_count = greatest(like_count - 1, 0) where id = old.reply_id;
    end if;
  end if;
  return coalesce(new, old);
end $$;

create trigger thread_likes_before before insert on public.thread_likes for each row execute function public.before_like_insert();
create trigger thread_likes_after after insert or delete on public.thread_likes for each row execute function public.after_like_change();
create trigger reply_likes_before before insert on public.reply_likes for each row execute function public.before_like_insert();
create trigger reply_likes_after after insert or delete on public.reply_likes for each row execute function public.after_like_change();

-- 授業の作成は1日30件まで（時間割の登録でも作られるため）
create or replace function public.before_course_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.created_by := auth.uid();
  new.name := btrim(new.name);
  new.teacher := nullif(btrim(coalesce(new.teacher, '')), '');
  msg := coalesce(public.ng_check(new.name, false), public.ng_check(new.teacher, false));
  if msg is not null then raise exception '%', msg; end if;
  if new.created_by is not null and (select count(*) from public.courses where created_by = new.created_by
        and created_at > now() - interval '1 day') >= 30 then
    raise exception '授業の登録は1日30件までです';
  end if;
  return new;
end $$;

create trigger courses_before_insert before insert on public.courses for each row execute function public.before_course_insert();

-- ---------------------------------------------------------------------
-- 8. ショップ（アバター・文字装飾）
-- ---------------------------------------------------------------------
create table public.shop_items (
  code     text primary key,
  category text not null check (category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style')),
  name     text not null,
  price    integer not null check (price >= 0),
  sort     integer not null default 0
);

insert into public.shop_items (code, category, name, price, sort) values
  ('col_sun',      'avatar_color',  'おひさまオレンジ', 0,   1),
  ('col_sky',      'avatar_color',  'そらいろ',         0,   2),
  ('col_leaf',     'avatar_color',  'わかば',           0,   3),
  ('col_sakura',   'avatar_color',  'さくら',           30,  4),
  ('col_lavender', 'avatar_color',  'ラベンダー',       30,  5),
  ('col_mint',     'avatar_color',  'ミント',           30,  6),
  ('col_gold',     'avatar_color',  'きんいろ',         120, 7),
  ('out_ribbon',   'avatar_outfit', 'リボン',           50,  1),
  ('out_glasses',  'avatar_outfit', 'まるメガネ',       60,  2),
  ('out_headphones','avatar_outfit','ヘッドホン',       80,  3),
  ('out_gradcap',  'avatar_outfit', '卒業ぼうし',       150, 4),
  ('out_crown',    'avatar_outfit', 'おうかん',         200, 5),
  ('bg_cream',     'avatar_bg',     'クリーム',         0,   1),
  ('bg_sky',       'avatar_bg',     'あおぞら',         40,  2),
  ('bg_sunset',    'avatar_bg',     'ゆうやけ',         80,  3),
  ('bg_night',     'avatar_bg',     'ほしぞら',         80,  4),
  ('bg_sakura',    'avatar_bg',     'さくらふぶき',     120, 5),
  ('fr_silver',    'avatar_frame',  'シルバーフレーム', 60,  1),
  ('fr_gold',      'avatar_frame',  'ゴールドフレーム', 150, 2),
  ('fr_rainbow',   'avatar_frame',  'にじいろフレーム', 300, 3),
  ('ns_glow_pink', 'name_style',    '名前がピンクに光る', 80,  1),
  ('ns_glow_blue', 'name_style',    '名前が青く光る',     80,  2),
  ('ns_gold',      'name_style',    'きんいろの名前',     150, 3),
  ('ns_rainbow',   'name_style',    'にじいろの名前',     300, 4),
  ('ts_color',     'text_style',    '投稿の文字をオレンジに', 60,  1),
  ('ts_big',       'text_style',    '投稿の文字を少し大きく', 100, 2),
  ('ts_glow',      'text_style',    '投稿の文字が光る',       150, 3),
  ('ts_big_glow',  'text_style',    '大きく＆光る',           250, 4);

create table public.user_items (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  item_code   text not null references public.shop_items(code) on delete cascade,
  acquired_at timestamptz not null default now(),
  primary key (user_id, item_code)
);

create or replace function public.purchase_item(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_points integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found then raise exception 'アイテムが見つかりません'; end if;
  if v_item.price = 0 then raise exception 'このアイテムは無料で使えます'; end if;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'すでに持っています';
  end if;
  if v_points < v_item.price then raise exception 'ポイントが足りません'; end if;
  update public.profiles set points = points - v_item.price where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_item.price, '購入：' || v_item.name);
  insert into public.user_items (user_id, item_code) values (auth.uid(), p_code);
  return v_points - v_item.price;
end $$;

-- p_code に null を渡すと外す
create or replace function public.equip_item(p_category text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_eq jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_category is null or p_category not in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style') then
    raise exception '不正なカテゴリです';
  end if;
  if p_code is null then
    update public.profiles set equipped = equipped - p_category where id = auth.uid() returning equipped into v_eq;
    return v_eq;
  end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found or v_item.category <> p_category then raise exception 'アイテムが見つかりません'; end if;
  if v_item.price > 0 and not exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'まだ持っていないアイテムです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, array[p_category], to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

-- ---------------------------------------------------------------------
-- 9. 他の人に見せてよい情報だけをまとめたビュー
--    （メールアドレス・ポイント・管理者フラグなどは含まない）
-- ---------------------------------------------------------------------
create view public.public_profiles as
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
   and public.me_active();  -- 利用停止中・規約未同意の人は他人のプロフィールを読めない

-- ---------------------------------------------------------------------
-- 10. プロフィール更新・規約同意・退会
-- ---------------------------------------------------------------------
create or replace function public.update_my_profile(
  p_nickname text, p_faculty_id bigint, p_department_id bigint, p_grade smallint,
  p_show_department boolean, p_show_grade boolean)
returns void language plpgsql security definer set search_path = '' as $$
declare v_nick text := btrim(coalesce(p_nickname, '')); msg text;
begin
  if auth.uid() is null then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.profiles where id = auth.uid() and is_banned) then
    raise exception 'このアカウントは利用停止中です';
  end if;
  if char_length(v_nick) < 2 or char_length(v_nick) > 16 then
    raise exception 'ニックネームは2〜16文字にしてください';
  end if;
  if v_nick ~ '@' then raise exception 'ニックネームに @ は使えません'; end if;
  msg := public.ng_check(v_nick, false);
  if msg is not null then raise exception '%', msg; end if;
  if exists (select 1 from public.profiles where lower(nickname) = lower(v_nick) and id <> auth.uid()) then
    raise exception 'そのニックネームはすでに使われています';
  end if;
  if p_faculty_id is null or not exists (select 1 from public.faculties where id = p_faculty_id) then
    raise exception '学部を選んでください';
  end if;
  if p_department_id is not null and not exists (
      select 1 from public.departments where id = p_department_id and faculty_id = p_faculty_id) then
    raise exception '学科が学部と一致しません';
  end if;
  if p_grade is not null and (p_grade < 1 or p_grade > 6) then
    raise exception '学年が正しくありません';
  end if;
  update public.profiles
     set nickname = v_nick, faculty_id = p_faculty_id, department_id = p_department_id,
         grade = p_grade, show_department = coalesce(p_show_department, false),
         show_grade = coalesce(p_show_grade, false)
   where id = auth.uid();
end $$;

create or replace function public.agree_terms(p_chat boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'ログインが必要です'; end if;
  if p_chat then
    update public.profiles set chat_terms_agreed_at = now() where id = auth.uid();
  else
    update public.profiles set terms_agreed_at = now() where id = auth.uid();
  end if;
end $$;

create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then raise exception 'ログインが必要です'; end if;
  delete from auth.users where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- 11. 時間割（本人しか見られない）
-- ---------------------------------------------------------------------
create table public.timetable_entries (
  id          bigint generated always as identity primary key,
  user_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  year        smallint not null check (year between 2020 and 2100),
  term        text not null check (term in ('前期', '後期')),
  day         smallint not null check (day between 1 and 6),
  period      smallint not null check (period between 1 and 7),
  course_name text not null check (char_length(btrim(course_name)) between 1 and 60),
  room        text check (room is null or char_length(room) <= 30),
  teacher     text check (teacher is null or char_length(teacher) <= 30),
  memo        text check (memo is null or char_length(memo) <= 200),
  course_id   bigint references public.courses(id) on delete set null,
  unique (user_id, year, term, day, period)
);

-- ---------------------------------------------------------------------
-- 12. ランダムチャット
-- ---------------------------------------------------------------------
create table public.chat_queue (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  mode       text not null check (mode in ('same', 'other', 'any')),
  faculty_id bigint,
  created_at timestamptz not null default now()
);

create table public.chat_sessions (
  id         bigint generated always as identity primary key,
  kind       text not null default 'random' check (kind in ('random', 'friend')),
  user_a     uuid not null references public.profiles(id) on delete cascade,
  user_b     uuid not null references public.profiles(id) on delete cascade,
  status     text not null default 'active' check (status in ('active', 'ended')),
  a_friend   boolean not null default false,
  b_friend   boolean not null default false,
  started_at timestamptz not null default now(),
  ended_at   timestamptz,
  ended_by   uuid,
  check (user_a <> user_b)
);
create index chat_sessions_a_idx on public.chat_sessions (user_a, status);
create index chat_sessions_b_idx on public.chat_sessions (user_b, status);

create table public.chat_messages (
  id         bigint generated always as identity primary key,
  session_id bigint not null references public.chat_sessions(id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index chat_messages_session_idx on public.chat_messages (session_id, created_at);

create table public.blocks (
  blocker_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  blocked_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  check (blocker_id <> blocked_id)
);

create table public.friendships (
  user_low   uuid not null references public.profiles(id) on delete cascade,
  user_high  uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_low, user_high),
  check (user_low < user_high)
);

create or replace function public.is_blocked_between(p_x uuid, p_y uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks
                  where (blocker_id = p_x and blocked_id = p_y) or (blocker_id = p_y and blocked_id = p_x))
$$;

create or replace function public.is_chat_participant(p_session bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.chat_sessions
                  where id = p_session and auth.uid() in (user_a, user_b))
$$;

create or replace function public.can_chat()
returns boolean language sql stable security definer set search_path = '' as $$
  select public.me_active() and exists (
    select 1 from public.profiles where id = auth.uid() and not chat_banned and chat_terms_agreed_at is not null)
$$;

-- マッチング開始（待っている間、画面から数秒おきに呼ばれる）
create or replace function public.join_match(p_mode text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  my_fac bigint;
  v_session bigint;
  v_partner uuid;
begin
  if not public.can_chat() then
    raise exception 'ランダムチャットを利用できません（規約への同意が必要か、利用が停止されています）';
  end if;
  if p_mode not in ('same', 'other', 'any') then raise exception '不正なモードです'; end if;

  -- すでにマッチしていればそれを返す
  select id into v_session from public.chat_sessions
   where kind = 'random' and status = 'active' and me in (user_a, user_b)
   order by started_at desc limit 1;
  if v_session is not null then
    delete from public.chat_queue where user_id = me;
    return jsonb_build_object('status', 'matched', 'session_id', v_session);
  end if;

  if (select count(*) from public.chat_sessions where kind = 'random' and me in (user_a, user_b)
        and started_at > now() - interval '1 hour') >= 30 then
    raise exception 'マッチングの回数が多すぎます。少し時間をおいてください';
  end if;

  select faculty_id into my_fac from public.profiles where id = me;

  -- 古い待機を掃除して、自分を待機リストに入れる（この行はロックされる）
  delete from public.chat_queue where created_at < now() - interval '30 seconds' and user_id <> me;
  insert into public.chat_queue (user_id, mode, faculty_id) values (me, p_mode, my_fac)
  on conflict (user_id) do update set mode = excluded.mode, faculty_id = excluded.faculty_id, created_at = now();

  select q.user_id into v_partner
    from public.chat_queue q
    join public.profiles p on p.id = q.user_id
   where q.user_id <> me
     and q.created_at > now() - interval '30 seconds'
     and not p.is_banned and not p.chat_banned
     and not public.is_blocked_between(me, q.user_id)
     and not exists (select 1 from public.chat_sessions s
                      where s.kind = 'random' and s.started_at > now() - interval '5 minutes'
                        and ((s.user_a = me and s.user_b = q.user_id) or (s.user_b = me and s.user_a = q.user_id)))
     and (
          (p_mode = 'same'  and q.faculty_id is not distinct from my_fac and q.mode in ('same', 'any'))
       or (p_mode = 'other' and q.faculty_id is distinct from my_fac     and q.mode in ('other', 'any'))
       or (p_mode = 'any'   and (q.mode = 'any'
                                 or (q.mode = 'same'  and q.faculty_id is not distinct from my_fac)
                                 or (q.mode = 'other' and q.faculty_id is distinct from my_fac)))
     )
   order by q.created_at
   limit 1
   for update of q skip locked;

  if v_partner is null then
    return jsonb_build_object('status', 'waiting');
  end if;

  delete from public.chat_queue where user_id in (me, v_partner);
  insert into public.chat_sessions (kind, user_a, user_b) values ('random', v_partner, me)
  returning id into v_session;
  return jsonb_build_object('status', 'matched', 'session_id', v_session);
end $$;

create or replace function public.leave_match()
returns void language sql security definer set search_path = '' as $$
  delete from public.chat_queue where user_id = auth.uid();
$$;

create or replace function public.end_chat(p_session bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_chat_participant(p_session) then raise exception 'チャットが見つかりません'; end if;
  update public.chat_sessions set status = 'ended', ended_at = now(), ended_by = auth.uid()
   where id = p_session and status = 'active';
end $$;

-- 「つながる」：お互いに押したらフレンドになる
create or replace function public.want_friend(p_session bigint)
returns boolean language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions; lo uuid; hi uuid;
begin
  if not public.can_chat() then raise exception 'ランダムチャットを利用できません'; end if;
  select * into s from public.chat_sessions where id = p_session and auth.uid() in (user_a, user_b) for update;
  if not found then raise exception 'チャットが見つかりません'; end if;
  if public.is_blocked_between(s.user_a, s.user_b) then raise exception 'この相手とはつながれません'; end if;
  if auth.uid() = s.user_a then
    update public.chat_sessions set a_friend = true where id = p_session returning * into s;
  else
    update public.chat_sessions set b_friend = true where id = p_session returning * into s;
  end if;
  if s.a_friend and s.b_friend then
    lo := least(s.user_a, s.user_b); hi := greatest(s.user_a, s.user_b);
    insert into public.friendships (user_low, user_high) values (lo, hi) on conflict do nothing;
    return true;
  end if;
  return false;
end $$;

create or replace function public.block_partner(p_session bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions; partner uuid;
begin
  select * into s from public.chat_sessions where id = p_session and auth.uid() in (user_a, user_b);
  if not found then raise exception 'チャットが見つかりません'; end if;
  partner := case when s.user_a = auth.uid() then s.user_b else s.user_a end;
  insert into public.blocks (blocker_id, blocked_id) values (auth.uid(), partner) on conflict do nothing;
  delete from public.friendships where user_low = least(auth.uid(), partner) and user_high = greatest(auth.uid(), partner);
  update public.chat_sessions set status = 'ended', ended_at = now(), ended_by = auth.uid()
   where status = 'active' and ((user_a = auth.uid() and user_b = partner) or (user_b = auth.uid() and user_a = partner));
end $$;

create or replace function public.start_friend_chat(p_friend uuid)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_session bigint;
begin
  if not public.can_chat() then raise exception 'チャットを利用できません'; end if;
  if not exists (select 1 from public.friendships
                  where user_low = least(auth.uid(), p_friend) and user_high = greatest(auth.uid(), p_friend)) then
    raise exception 'フレンドではありません';
  end if;
  if public.is_blocked_between(auth.uid(), p_friend) then raise exception 'この相手とはチャットできません'; end if;
  select id into v_session from public.chat_sessions
   where kind = 'friend' and status = 'active'
     and ((user_a = auth.uid() and user_b = p_friend) or (user_b = auth.uid() and user_a = p_friend))
   limit 1;
  if v_session is null then
    insert into public.chat_sessions (kind, user_a, user_b) values ('friend', auth.uid(), p_friend)
    returning id into v_session;
  end if;
  return v_session;
end $$;

-- メッセージ送信時のチェック（NGワード・連絡先・連投・ブロック）
create or replace function public.before_message_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions; msg text;
begin
  new.sender_id := auth.uid();
  new.body := btrim(new.body);
  select * into s from public.chat_sessions where id = new.session_id;
  if not found or s.status <> 'active' or new.sender_id not in (s.user_a, s.user_b) then
    raise exception 'このチャットは終了しています';
  end if;
  if public.is_blocked_between(s.user_a, s.user_b) then
    raise exception 'このチャットには送信できません';
  end if;
  msg := public.ng_check(new.body, true);
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.chat_messages where sender_id = new.sender_id
        and created_at > now() - interval '20 seconds') >= 8 then
    raise exception '送信が速すぎます。少し待ってください';
  end if;
  return new;
end $$;

create or replace function public.after_message_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare prev text; chat_today integer;
begin
  if char_length(new.body) < 5 then return new; end if;
  select body into prev from public.chat_messages
   where session_id = new.session_id and sender_id = new.sender_id and id <> new.id
   order by id desc limit 1;
  if prev is not distinct from new.body then return new; end if;
  select coalesce(sum(amount), 0) into chat_today from public.point_events
   where user_id = new.sender_id and reason = 'チャットで会話' and created_at >= public.today_start_jst();
  if chat_today < public.daily_chat_point_cap() then
    perform public.award_points(new.sender_id, 1, 'チャットで会話', 'msg:' || new.id);
  end if;
  return new;
end $$;

create trigger chat_messages_before before insert on public.chat_messages for each row execute function public.before_message_insert();
create trigger chat_messages_after after insert on public.chat_messages for each row execute function public.after_message_insert();

-- ---------------------------------------------------------------------
-- 13. 通報
-- ---------------------------------------------------------------------
create table public.reports (
  id               bigint generated always as identity primary key,
  reporter_id      uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  target_type      text not null check (target_type in ('thread', 'reply', 'chat')),
  target_id        bigint not null,
  reported_user_id uuid references public.profiles(id) on delete cascade,
  reason           text check (reason is null or char_length(reason) <= 500),
  status           text not null default 'open' check (status in ('open', 'resolved')),
  created_at       timestamptz not null default now(),
  unique (reporter_id, target_type, target_id)
);

create or replace function public.chat_session_reported(p_session bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.reports where target_type = 'chat' and target_id = p_session)
$$;

create or replace function public.before_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions;
begin
  new.reporter_id := auth.uid();
  new.status := 'open';
  if (select count(*) from public.reports where reporter_id = new.reporter_id
        and created_at > now() - interval '1 day') >= 20 then
    raise exception '通報が多すぎます';
  end if;
  if new.target_type = 'thread' then
    if not public.can_read_thread(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.threads where id = new.target_id;
  elsif new.target_type = 'reply' then
    if not public.can_read_reply(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.replies where id = new.target_id;
  else
    select * into s from public.chat_sessions where id = new.target_id and new.reporter_id in (user_a, user_b);
    if not found then raise exception 'チャットが見つかりません'; end if;
    new.reported_user_id := case when s.user_a = new.reporter_id then s.user_b else s.user_a end;
  end if;
  if new.reported_user_id = new.reporter_id then raise exception '自分は通報できません'; end if;
  return new;
end $$;

-- チャットで、最近30日の「未対応」の通報が3人以上から集まったら自動でチャット停止
-- （運営が「対応済み」にした通報は数えない。悪用で無実の人が止められるのを防ぐ）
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

create trigger reports_before before insert on public.reports for each row execute function public.before_report_insert();
create trigger reports_after after insert on public.reports for each row execute function public.after_report_insert();

-- ---------------------------------------------------------------------
-- 14. 管理者用の関数
-- ---------------------------------------------------------------------
create or replace function public.admin_set_ban(p_user uuid, p_banned boolean, p_chat_only boolean default false)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '管理者のみ実行できます'; end if;
  if p_user = auth.uid() then raise exception '自分自身は停止できません'; end if;
  if p_chat_only then
    update public.profiles set chat_banned = p_banned where id = p_user;
  else
    update public.profiles set is_banned = p_banned where id = p_user;
  end if;
  if p_banned then delete from public.chat_queue where user_id = p_user; end if;
end $$;

-- 古いチャットを削除（cron.sql で毎日自動実行）
-- 通報されて未対応のチャットは管理者が確認できるよう残す
create or replace function public.cleanup_old_chats()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.chat_messages m
   where m.created_at < now() - interval '30 days'
     and not exists (select 1 from public.reports r
                      where r.target_type = 'chat' and r.target_id = m.session_id and r.status = 'open');
  delete from public.chat_sessions s
   where s.status = 'ended' and s.ended_at < now() - interval '30 days'
     and not exists (select 1 from public.chat_messages m where m.session_id = s.id)
     and not exists (select 1 from public.reports r where r.target_type = 'chat' and r.target_id = s.id);
  delete from public.chat_queue where created_at < now() - interval '1 hour';
end $$;

-- ---------------------------------------------------------------------
-- 15. RLS（行レベルセキュリティ）
-- ---------------------------------------------------------------------
alter table public.faculties         enable row level security;
alter table public.departments       enable row level security;
alter table public.profiles          enable row level security;
alter table public.courses           enable row level security;
alter table public.boards            enable row level security;
alter table public.threads           enable row level security;
alter table public.replies           enable row level security;
alter table public.thread_likes      enable row level security;
alter table public.reply_likes       enable row level security;
alter table public.ng_words          enable row level security;
alter table public.point_events      enable row level security;
alter table public.shop_items        enable row level security;
alter table public.user_items        enable row level security;
alter table public.timetable_entries enable row level security;
alter table public.chat_queue        enable row level security;
alter table public.chat_sessions     enable row level security;
alter table public.chat_messages     enable row level security;
alter table public.blocks            enable row level security;
alter table public.friendships       enable row level security;
alter table public.reports           enable row level security;

-- 学部・学科：誰でも読める（ログイン済み）／管理者だけ編集
create policy faculties_read  on public.faculties   for select to authenticated using (true);
create policy faculties_admin on public.faculties   for all    to authenticated using (public.is_admin()) with check (public.is_admin());
create policy depts_read      on public.departments for select to authenticated using (true);
create policy depts_admin     on public.departments for all    to authenticated using (public.is_admin()) with check (public.is_admin());

-- プロフィール：本人と管理者だけ（他人の情報は public_profiles ビュー経由）
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() or public.is_admin());

-- 授業
create policy courses_read   on public.courses for select to authenticated using (public.me_active());
create policy courses_insert on public.courses for insert to authenticated with check (public.me_active());
create policy courses_admin  on public.courses for delete to authenticated using (public.is_admin());

-- 掲示板
create policy boards_read   on public.boards for select to authenticated using (public.can_read_board(id));
create policy boards_admin  on public.boards for update to authenticated using (public.is_admin()) with check (public.is_admin());

create policy threads_read   on public.threads for select to authenticated using (public.can_read_board(board_id));
create policy threads_insert on public.threads for insert to authenticated with check (author_id = auth.uid() and public.can_post_board(board_id));
create policy threads_delete on public.threads for delete to authenticated using (author_id = auth.uid() or public.is_admin());

create policy replies_read   on public.replies for select to authenticated using (public.can_read_thread(thread_id));
create policy replies_insert on public.replies for insert to authenticated with check (author_id = auth.uid() and public.can_post_thread(thread_id));
create policy replies_delete on public.replies for delete to authenticated using (author_id = auth.uid() or public.is_admin());

create policy tlikes_read   on public.thread_likes for select to authenticated using (user_id = auth.uid());
create policy tlikes_insert on public.thread_likes for insert to authenticated with check (user_id = auth.uid() and public.can_read_thread(thread_id));
create policy tlikes_delete on public.thread_likes for delete to authenticated using (user_id = auth.uid());
create policy rlikes_read   on public.reply_likes  for select to authenticated using (user_id = auth.uid());
create policy rlikes_insert on public.reply_likes  for insert to authenticated with check (user_id = auth.uid() and public.can_read_reply(reply_id));
create policy rlikes_delete on public.reply_likes  for delete to authenticated using (user_id = auth.uid());

-- NGワード：管理者だけ
create policy ng_admin on public.ng_words for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ポイント履歴・持ち物：本人だけ
create policy points_self  on public.point_events for select to authenticated using (user_id = auth.uid());
create policy shop_read    on public.shop_items   for select to authenticated using (true);
create policy items_self   on public.user_items   for select to authenticated using (user_id = auth.uid());

-- 時間割：本人だけ
create policy timetable_self on public.timetable_entries for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid() and public.me_active());

-- チャット：参加者だけ（通報されたチャットだけ管理者も読める）
create policy sessions_read on public.chat_sessions for select to authenticated
  using (auth.uid() in (user_a, user_b) or (public.is_admin() and public.chat_session_reported(id)));
create policy messages_read on public.chat_messages for select to authenticated
  using (public.is_chat_participant(session_id) or (public.is_admin() and public.chat_session_reported(session_id)));
create policy messages_insert on public.chat_messages for insert to authenticated
  with check (sender_id = auth.uid() and public.can_chat() and public.is_chat_participant(session_id));

create policy blocks_self on public.blocks for select to authenticated using (blocker_id = auth.uid());
create policy blocks_insert on public.blocks for insert to authenticated with check (blocker_id = auth.uid());
create policy blocks_delete on public.blocks for delete to authenticated using (blocker_id = auth.uid());

create policy friends_read   on public.friendships for select to authenticated using (auth.uid() in (user_low, user_high));
create policy friends_delete on public.friendships for delete to authenticated using (auth.uid() in (user_low, user_high));

-- 通報：誰でも送れる／管理者だけ読める・対応済みにできる
create policy reports_insert on public.reports for insert to authenticated with check (reporter_id = auth.uid() and public.me_active());
create policy reports_admin_read on public.reports for select to authenticated using (public.is_admin());
create policy reports_admin_upd  on public.reports for update to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- 16. 権限（GRANT）：必要な操作だけを許可する
-- ---------------------------------------------------------------------
revoke all on all tables    in schema public from anon, authenticated;
revoke all on all functions in schema public from public, anon, authenticated;

-- これから新しく作る表・関数も、最初はだれも使えない状態にする
-- （新しく追加したら、下と同じように grant を自分で書いて必要な分だけ許可すること）
alter default privileges in schema public revoke all on tables    from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated;
-- 関数は PostgreSQL が「全員（public）に実行を許可」するのが標準なので、それもやめる
alter default privileges revoke execute on functions from public;

grant select on public.faculties, public.departments to authenticated;
grant insert, update, delete on public.faculties, public.departments to authenticated;  -- RLS で管理者だけに制限
grant select on public.profiles to authenticated;                                      -- RLS で本人と管理者だけ
grant select on public.public_profiles to authenticated;
grant select on public.courses to authenticated;
grant insert (name, teacher, faculty_id) on public.courses to authenticated;
grant delete on public.courses to authenticated;
grant select on public.boards to authenticated;
grant update (read_scope) on public.boards to authenticated;
grant select, delete on public.threads to authenticated;
grant insert (board_id, title, body) on public.threads to authenticated;
grant select, delete on public.replies to authenticated;
grant insert (thread_id, body) on public.replies to authenticated;
grant select, delete on public.thread_likes, public.reply_likes to authenticated;
grant insert (thread_id) on public.thread_likes to authenticated;
grant insert (reply_id)  on public.reply_likes  to authenticated;
grant select, insert, delete on public.ng_words to authenticated;
grant select on public.point_events, public.shop_items, public.user_items to authenticated;
grant select, delete on public.timetable_entries to authenticated;
grant insert (year, term, day, period, course_name, room, teacher, memo, course_id) on public.timetable_entries to authenticated;
grant update (course_name, room, teacher, memo, course_id) on public.timetable_entries to authenticated;
grant select on public.chat_sessions to authenticated;
grant select on public.chat_messages to authenticated;
grant insert (session_id, body) on public.chat_messages to authenticated;
grant select, delete on public.blocks to authenticated;
grant insert (blocked_id) on public.blocks to authenticated;
grant select, delete on public.friendships to authenticated;
grant insert (target_type, target_id, reason) on public.reports to authenticated;
grant select on public.reports to authenticated;
grant update (status) on public.reports to authenticated;

-- RLS の中で使うチェック関数
grant execute on function public.is_allowed_email(text), public.me_active(), public.is_admin(),
  public.can_post_board(bigint), public.can_read_board(bigint), public.can_read_thread(bigint),
  public.can_post_thread(bigint), public.can_read_reply(bigint), public.is_chat_participant(bigint),
  public.chat_session_reported(bigint), public.can_chat()
  to authenticated;

-- 画面から呼び出してよい関数
grant execute on function public.purchase_item(text), public.equip_item(text, text),
  public.update_my_profile(text, bigint, bigint, smallint, boolean, boolean),
  public.agree_terms(boolean), public.delete_my_account(),
  public.join_match(text), public.leave_match(), public.end_chat(bigint), public.want_friend(bigint),
  public.block_partner(bigint), public.start_friend_chat(uuid), public.admin_set_ban(uuid, boolean, boolean)
  to authenticated;
-- award_points / cleanup_old_chats / ng_check などは画面からは呼べません

-- ---------------------------------------------------------------------
-- 17. リアルタイム（チャットの新着をすぐ表示するため）
-- ---------------------------------------------------------------------
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    alter publication supabase_realtime add table public.chat_messages, public.chat_sessions;
  end if;
end $$;

-- ---------------------------------------------------------------------
-- 18. 初期データ：全体掲示板と日本大学の学部
--     （学科は管理画面から追加してください）
-- ---------------------------------------------------------------------
insert into public.boards (kind, name) values ('all', '全体掲示板');

insert into public.faculties (name, sort) values
  ('法学部', 1), ('文理学部', 2), ('経済学部', 3), ('商学部', 4), ('芸術学部', 5),
  ('国際関係学部', 6), ('危機管理学部', 7), ('スポーツ科学部', 8), ('理工学部', 9),
  ('生産工学部', 10), ('工学部', 11), ('医学部', 12), ('歯学部', 13), ('松戸歯学部', 14),
  ('生物資源科学部', 15), ('薬学部', 16);

-- =====================================================================
-- 19. やり込み要素（update-2026-12-play.sql と同じ内容）
-- =====================================================================
-- =====================================================================
--  レペゼン日大 やり込み要素の追加（2026年12月）
--  ログインボーナス・連続ログイン／レベルと称号／実績バッジ／デイリーミッション／
--  足あと／ひとこと／サークル／シーズンランキング／ガチャ／マイルーム（家具）／
--  ルームいいね／伝言板
--
--  使い方：Supabase の「SQL Editor」にこのファイルの中身を全部貼り付けて「Run」。
--  何回実行しても大丈夫です。今のサイトを壊さない形（追加だけ）で作っています。
-- =====================================================================

-- ---------------------------------------------------------------------
-- A. 既存の表への列の追加
-- ---------------------------------------------------------------------
alter table public.profiles add column if not exists xp               integer not null default 0;
alter table public.profiles add column if not exists login_streak     integer not null default 0;
alter table public.profiles add column if not exists best_streak      integer not null default 0;
alter table public.profiles add column if not exists last_login_day   date;
alter table public.profiles add column if not exists leave_footprints boolean not null default true;
alter table public.profiles add column if not exists room             jsonb   not null default '{}'::jsonb;
alter table public.profiles add column if not exists room_like_count  integer not null default 0;

-- ボーナス（ログボ・ミッション・実績など）は「1日100ptまで」の上限に数えない
alter table public.point_events add column if not exists bonus boolean not null default false;

-- ショップのアイテムに「レア度」と「ガチャ限定」を追加し、家具・壁紙・床を置けるようにする
alter table public.shop_items add column if not exists rarity     text;
alter table public.shop_items add column if not exists gacha_only boolean not null default false;
alter table public.shop_items drop constraint if exists shop_items_rarity_check;
alter table public.shop_items add  constraint shop_items_rarity_check check (rarity is null or rarity in ('N', 'R', 'SR', 'SSR'));
alter table public.shop_items drop constraint if exists shop_items_category_check;
alter table public.shop_items add  constraint shop_items_category_check check (category in (
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style',
  'furniture', 'wall', 'floor'));

-- 通報できるものに「ひとこと」と「伝言板」を追加
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add  constraint reports_target_type_check check (target_type in ('thread', 'reply', 'chat', 'diary', 'room_note'));

-- ---------------------------------------------------------------------
-- B. レベル（経験値から計算）
--    Lv.2 = 20xp、Lv.3 = 80xp、Lv.5 = 320xp、Lv.10 = 1620xp …（最大 Lv.99）
-- ---------------------------------------------------------------------
create or replace function public.level_for(p_xp integer)
returns integer language sql immutable set search_path = '' as $$
  select least(99, floor(sqrt(greatest(coalesce(p_xp, 0), 0) / 20.0))::integer + 1)
$$;

-- 今まで集めたポイントを経験値として引き継ぐ（初回だけ）
update public.profiles p
   set xp = coalesce((select sum(e.amount) from public.point_events e where e.user_id = p.id and e.amount > 0), 0)
 where p.xp = 0;

-- ---------------------------------------------------------------------
-- C. 新しい表
-- ---------------------------------------------------------------------
-- ログインした日
create table if not exists public.login_days (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  primary key (user_id, day)
);

-- デイリーミッションのお題（毎日この中から3つ選ばれる）
create table if not exists public.mission_pool (
  code   text primary key,
  label  text not null,
  goal   integer not null check (goal > 0),
  reward integer not null check (reward > 0),
  sort   integer not null default 0
);
insert into public.mission_pool (code, label, goal, reward, sort) values
  ('reply_2',     '掲示板で2回返信する',       2, 10, 1),
  ('thread_1',    'スレッドを1つ立てる',        1, 15, 2),
  ('like_3',      'いいねを3回する',            3, 10, 3),
  ('diary_1',     'ひとことを書く',             1, 10, 4),
  ('visit_3',     '3人のプロフィールを見る',    3, 10, 5),
  ('chat_5',      'チャットで5回話す',          5, 15, 6),
  ('room_like_2', '2人のルームにいいねする',    2, 10, 7),
  ('room_note_1', 'だれかの伝言板に書き込む',   1, 10, 8)
on conflict (code) do update set label = excluded.label, goal = excluded.goal, reward = excluded.reward, sort = excluded.sort;

create table if not exists public.mission_claims (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  code    text not null,          -- ミッションの code、または全部達成の 'complete'
  primary key (user_id, day, code)
);

-- 実績バッジ
create table if not exists public.achievements (
  code        text primary key,
  name        text not null,
  description text not null,
  icon        text not null,
  reward      integer not null default 0,
  sort        integer not null default 0
);
insert into public.achievements (code, name, description, icon, reward, sort) values
  ('first_login',  'ようこそ日大へ',     'はじめてログインボーナスを受け取った', '🌱', 10,  1),
  ('streak_7',     '1週間皆勤',          '7日連続でログインした',               '🔥', 30,  2),
  ('streak_30',    '皆勤賞',             '30日連続でログインした',              '🌞', 100, 3),
  ('thread_1',     'はじめてのスレッド', 'スレッドを立てた',                    '📝', 10,  4),
  ('thread_10',    '話題メーカー',       'スレッドを10個立てた',                '📚', 30,  5),
  ('reply_10',     'おしゃべりさん',     '返信を10回した',                      '💬', 10,  6),
  ('reply_100',    '掲示板の主',         '返信を100回した',                     '🗣️', 50,  7),
  ('liked_10',     'ちょっと人気者',     'いいねを合計10個もらった',            '👍', 20,  8),
  ('liked_100',    'みんなの人気者',     'いいねを合計100個もらった',           '🌟', 80,  9),
  ('friend_1',     'はじめてのフレンド', 'フレンドができた',                    '🤝', 10, 10),
  ('friend_5',     '友だちの輪',         'フレンドが5人になった',               '👫', 30, 11),
  ('diary_10',     'ひとこと日記',       'ひとことを10回書いた',                '📔', 20, 12),
  ('level_5',      'Lv.5 到達',          'レベル5になった',                     '⭐', 20, 13),
  ('level_10',     'Lv.10 到達',         'レベル10になった',                    '🌠', 50, 14),
  ('level_20',     'Lv.20 到達',         'レベル20になった',                    '👑', 100, 15),
  ('gacha_10',     'ガチャ好き',         'ガチャを10回引いた',                  '🎰', 20, 16),
  ('gacha_ssr',    'SSRゲット',          'SSRのアイテムを手に入れた',           '💎', 30, 17),
  ('room_10',      'インテリア上手',     'ルームに家具を10個置いた',            '🛋️', 20, 18),
  ('room_like_10', '人気のおへや',       'ルームにいいねを10個もらった',        '🏠', 30, 19),
  ('circle_join',  'サークルデビュー',   'サークルに入った',                    '🎪', 10, 20),
  ('circle_found', 'サークル設立',       'サークルを作った',                    '🚩', 20, 21),
  ('visitors_30',  'キャンパスの有名人', '30人から足あとをもらった',            '👣', 30, 22)
on conflict (code) do update set name = excluded.name, description = excluded.description,
  icon = excluded.icon, reward = excluded.reward, sort = excluded.sort;

create table if not exists public.user_achievements (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  code        text not null references public.achievements(code) on delete cascade,
  unlocked_at timestamptz not null default now(),
  primary key (user_id, code)
);

-- 足あと（プロフィールを見に来た記録）
create table if not exists public.profile_visits (
  visitor_id uuid not null references public.profiles(id) on delete cascade,
  visited_id uuid not null references public.profiles(id) on delete cascade,
  day        date not null,
  visited_at timestamptz not null default now(),
  hidden     boolean not null default false,   -- 見に行った人が「足あとを残さない」設定なら true
  primary key (visitor_id, visited_id, day),
  check (visitor_id <> visited_id)
);
create index if not exists profile_visits_visited_idx on public.profile_visits (visited_id, visited_at desc);

-- ひとこと
create table if not exists public.diaries (
  id         bigint generated always as identity primary key,
  author_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 200),
  like_count integer not null default 0,
  created_at timestamptz not null default now()
);
create index if not exists diaries_created_idx on public.diaries (created_at desc);
create index if not exists diaries_author_idx  on public.diaries (author_id, created_at desc);

create table if not exists public.diary_likes (
  user_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  diary_id   bigint not null references public.diaries(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, diary_id)
);

-- サークル
create table if not exists public.circles (
  id           bigint generated always as identity primary key,
  name         text not null check (char_length(btrim(name)) between 2 and 30),
  description  text not null default '' check (char_length(description) <= 300),
  created_by   uuid default auth.uid() references public.profiles(id) on delete set null,
  member_count integer not null default 0,
  created_at   timestamptz not null default now()
);
create unique index if not exists circles_name_unique on public.circles (lower(btrim(name)));

create table if not exists public.circle_members (
  circle_id bigint not null references public.circles(id) on delete cascade,
  user_id   uuid   not null references public.profiles(id) on delete cascade,
  role      text   not null default 'member' check (role in ('owner', 'member')),
  joined_at timestamptz not null default now(),
  primary key (circle_id, user_id)
);
create index if not exists circle_members_user_idx on public.circle_members (user_id);

-- サークルごとの掲示板
alter table public.boards add column if not exists circle_id bigint unique references public.circles(id) on delete cascade;
alter table public.boards drop constraint if exists boards_kind_check;
alter table public.boards add  constraint boards_kind_check check (kind in ('all', 'faculty', 'department', 'course', 'circle'));

-- ガチャ
create table if not exists public.gacha_rarity (
  rarity text primary key check (rarity in ('N', 'R', 'SR', 'SSR')),
  weight integer not null check (weight > 0)   -- 出る確率（%）
);
insert into public.gacha_rarity (rarity, weight) values ('N', 60), ('R', 28), ('SR', 10), ('SSR', 2)
on conflict (rarity) do update set weight = excluded.weight;

create table if not exists public.gacha_pulls (
  id         bigint generated always as identity primary key,
  user_id    uuid not null references public.profiles(id) on delete cascade,
  item_code  text not null references public.shop_items(code) on delete cascade,
  rarity     text not null,
  dup        boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists gacha_pulls_user_idx on public.gacha_pulls (user_id, created_at desc);

-- ルームのいいね（同じ人の部屋には1日1回まで）
create table if not exists public.room_likes (
  liker_id   uuid not null references public.profiles(id) on delete cascade,
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  day        date not null,
  created_at timestamptz not null default now(),
  primary key (liker_id, owner_id, day),
  check (liker_id <> owner_id)
);

-- 伝言板（ルームに残すメッセージ）
create table if not exists public.room_notes (
  id         bigint generated always as identity primary key,
  owner_id   uuid not null references public.profiles(id) on delete cascade,
  author_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 100),
  created_at timestamptz not null default now()
);
create index if not exists room_notes_owner_idx on public.room_notes (owner_id, created_at desc);

-- ---------------------------------------------------------------------
-- D. ガチャ・ショップのアイテム（家具・壁紙・床・ガチャ限定アバター）
-- ---------------------------------------------------------------------
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only) values
  -- 壁紙・床（無料のもの＋ショップ）
  ('wall_cream',     'wall',      'クリームの壁',     0,   1, null, false),
  ('wall_mint',      'wall',      'ミントの壁',       40,  2, null, false),
  ('wall_brick',     'wall',      'レンガの壁',       60,  3, null, false),
  ('floor_wood',     'floor',     'フローリング',     0,   1, null, false),
  ('floor_tatami',   'floor',     'たたみ',           40,  2, null, false),
  ('floor_check',    'floor',     'チェックの床',     60,  3, null, false),
  -- 家具（ショップ）
  ('fur_desk',       'furniture', 'つくえ',           0,   1, null, false),
  ('fur_chair',      'furniture', 'いす',             0,   2, null, false),
  ('fur_plant',      'furniture', 'かんようしょくぶつ', 20, 3, null, false),
  ('fur_bed',        'furniture', 'ベッド',           40,  4, null, false),
  ('fur_shelf',      'furniture', 'ほんだな',         40,  5, null, false),
  ('fur_lamp',       'furniture', 'スタンドライト',   30,  6, null, false),
  ('fur_sofa',       'furniture', 'ソファ',           60,  7, null, false),
  ('fur_tv',         'furniture', 'テレビ',           80,  8, null, false),
  ('fur_clock',      'furniture', 'はしらどけい',     50,  9, null, false),
  -- ガチャ限定：家具
  ('fur_cushion',    'furniture', 'もちもちクッション', 100, 20, 'N',   true),
  ('fur_mug',        'furniture', 'マグカップ',       100, 21, 'N',   true),
  ('fur_books',      'furniture', 'つみあげ教科書',   100, 22, 'N',   true),
  ('fur_kotatsu',    'furniture', 'こたつ',           200, 23, 'R',   true),
  ('fur_guitar',     'furniture', 'ギター',           200, 24, 'R',   true),
  ('fur_cat',        'furniture', 'ねこ',             200, 25, 'R',   true),
  ('fur_trophy',     'furniture', 'トロフィー',       200, 26, 'R',   true),
  ('fur_piano',      'furniture', 'ピアノ',           400, 27, 'SR',  true),
  ('fur_aquarium',   'furniture', 'すいそう',         400, 28, 'SR',  true),
  ('fur_sakura',     'furniture', 'さくらの木',       400, 29, 'SR',  true),
  ('fur_arcade',     'furniture', 'アーケードゲーム', 800, 30, 'SSR', true),
  ('fur_robot',      'furniture', 'おてつだいロボ',   800, 31, 'SSR', true),
  -- ガチャ限定：壁紙・床
  ('wall_night',     'wall',      'よぞらの壁',       200, 10, 'R',   true),
  ('wall_sakura',    'wall',      'さくらの壁',       400, 11, 'SR',  true),
  ('floor_carpet',   'floor',     'ふかふかカーペット', 100, 10, 'N', true),
  ('floor_marble',   'floor',     'だいりせき',       400, 11, 'SR',  true),
  -- ガチャ限定：アバター
  ('col_ocean',      'avatar_color',  'うみいろ',       100, 20, 'N',   true),
  ('col_peach',      'avatar_color',  'ももいろ',       100, 21, 'N',   true),
  ('col_galaxy',     'avatar_color',  'ぎんがいろ',     800, 22, 'SSR', true),
  ('out_flower',     'avatar_outfit', 'おはなのかみかざり', 100, 20, 'N', true),
  ('out_cat_ears',   'avatar_outfit', 'ねこみみ',       200, 21, 'R',   true),
  ('out_sunglasses', 'avatar_outfit', 'サングラス',     200, 22, 'R',   true),
  ('out_halo',       'avatar_outfit', 'てんしのわ',     400, 23, 'SR',  true),
  ('out_wizard',     'avatar_outfit', 'まほうつかいのぼうし', 400, 24, 'SR', true),
  ('out_horns',      'avatar_outfit', 'ドラゴンのつの', 800, 25, 'SSR', true),
  ('bg_campus',      'avatar_bg',     'キャンパス',     200, 20, 'R',   true),
  ('bg_ocean',       'avatar_bg',     'うみ',           400, 21, 'SR',  true),
  ('bg_aurora',      'avatar_bg',     'オーロラ',       800, 22, 'SSR', true),
  ('fr_sakura',      'avatar_frame',  'さくらフレーム', 200, 20, 'R',   true),
  ('fr_neon',        'avatar_frame',  'ネオンフレーム', 400, 21, 'SR',  true)
on conflict (code) do update set category = excluded.category, name = excluded.name, price = excluded.price,
  sort = excluded.sort, rarity = excluded.rarity, gacha_only = excluded.gacha_only;

-- ---------------------------------------------------------------------
-- E. ポイントと経験値
-- ---------------------------------------------------------------------
-- 活動でもらうポイント（1日100ptまで）。ボーナスは上限に数えないように変更
create or replace function public.award_points(p_user uuid, p_amount integer, p_reason text, p_ref text default null)
returns integer language plpgsql security definer set search_path = '' as $$
declare earned integer; give integer;
begin
  if p_user is null or p_amount <= 0 then return 0; end if;
  perform 1 from public.profiles where id = p_user for update;  -- 同時実行で上限を超えないように
  if p_ref is not null and exists (select 1 from public.point_events where ref = p_ref) then
    return 0;
  end if;
  select coalesce(sum(amount), 0) into earned
    from public.point_events
   where user_id = p_user and amount > 0 and not bonus and created_at >= public.today_start_jst();
  give := least(p_amount, public.daily_point_cap() - earned);
  if give <= 0 then return 0; end if;
  insert into public.point_events (user_id, amount, reason, ref) values (p_user, give, p_reason, p_ref);
  update public.profiles set points = points + give where id = p_user;
  return give;
end $$;

-- ボーナスのポイント（ログボ・ミッション・実績など。上限なし。画面からは呼べない）
create or replace function public.grant_bonus_points(p_user uuid, p_amount integer, p_reason text, p_ref text default null)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  if p_user is null or coalesce(p_amount, 0) <= 0 then return 0; end if;
  insert into public.point_events (user_id, amount, reason, ref, bonus)
  values (p_user, p_amount, p_reason, p_ref, true)
  on conflict (ref) where ref is not null do nothing;
  if not found then return 0; end if;
  update public.profiles set points = points + p_amount where id = p_user;
  return p_amount;
end $$;

-- 実績のチェック（条件を満たしたものを解除して、ごほうびを渡す。画面からは直接呼べない）
create or replace function public.check_achievements(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare
  s record;
  v_new text[];
  v_code text;
  a public.achievements;
begin
  if p_user is null then return; end if;
  select
    (select count(*) from public.login_days  where user_id = p_user)                       as login_days,
    (select count(*) from public.threads     where author_id = p_user)                     as threads,
    (select count(*) from public.replies     where author_id = p_user)                     as replies,
    (select coalesce(sum(like_count), 0) from public.threads where author_id = p_user)
      + (select coalesce(sum(like_count), 0) from public.replies where author_id = p_user)
      + (select coalesce(sum(like_count), 0) from public.diaries where author_id = p_user) as liked,
    (select count(*) from public.friendships where p_user in (user_low, user_high))        as friends,
    (select count(*) from public.diaries     where author_id = p_user)                     as diaries,
    (select count(*) from public.gacha_pulls where user_id = p_user)                       as pulls,
    (select count(*) from public.user_items ui join public.shop_items si on si.code = ui.item_code
      where ui.user_id = p_user and si.rarity = 'SSR')                                      as ssr,
    (select count(*) from public.circle_members where user_id = p_user)                    as circles,
    (select count(*) from public.circles     where created_by = p_user)                    as founded,
    (select count(distinct visitor_id) from public.profile_visits
      where visited_id = p_user and not hidden)                                             as visitors,
    p.xp, p.best_streak, p.room_like_count,
    case when jsonb_typeof(p.room -> 'items') = 'array' then jsonb_array_length(p.room -> 'items') else 0 end as room_items
  into s
  from public.profiles p where p.id = p_user;
  if not found then return; end if;

  with cand(code, ok) as (values
    ('first_login',  s.login_days >= 1),
    ('streak_7',     s.best_streak >= 7),
    ('streak_30',    s.best_streak >= 30),
    ('thread_1',     s.threads >= 1),
    ('thread_10',    s.threads >= 10),
    ('reply_10',     s.replies >= 10),
    ('reply_100',    s.replies >= 100),
    ('liked_10',     s.liked >= 10),
    ('liked_100',    s.liked >= 100),
    ('friend_1',     s.friends >= 1),
    ('friend_5',     s.friends >= 5),
    ('diary_10',     s.diaries >= 10),
    ('level_5',      public.level_for(s.xp) >= 5),
    ('level_10',     public.level_for(s.xp) >= 10),
    ('level_20',     public.level_for(s.xp) >= 20),
    ('gacha_10',     s.pulls >= 10),
    ('gacha_ssr',    s.ssr >= 1),
    ('room_10',      s.room_items >= 10),
    ('room_like_10', s.room_like_count >= 10),
    ('circle_join',  s.circles >= 1),
    ('circle_found', s.founded >= 1),
    ('visitors_30',  s.visitors >= 30)
  ), ins as (
    insert into public.user_achievements (user_id, code)
    select p_user, c.code from cand c
     where c.ok and exists (select 1 from public.achievements x where x.code = c.code)
    on conflict do nothing
    returning code
  )
  select array_agg(code) into v_new from ins;

  if v_new is not null then
    foreach v_code in array v_new loop
      select * into a from public.achievements where code = v_code;
      perform public.grant_bonus_points(p_user, a.reward, '実績：' || a.name, 'ach:' || v_code || ':' || p_user);
    end loop;
  end if;
end $$;

-- ポイントをもらったら、同じだけ経験値も増える（使ったときは減らない）
create or replace function public.after_point_event()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.amount > 0 then
    update public.profiles set xp = xp + new.amount where id = new.user_id;
    perform public.check_achievements(new.user_id);
  end if;
  return new;
end $$;

drop trigger if exists point_events_after on public.point_events;
create trigger point_events_after after insert on public.point_events
  for each row execute function public.after_point_event();

-- 画面から実績を確認するとき用（取りこぼしがあれば解除する）
create or replace function public.refresh_my_achievements()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  perform public.check_achievements(auth.uid());
end $$;

-- 実績バッジを名前の横に飾る（null で外す）
create or replace function public.equip_badge(p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_eq jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_code is null then
    update public.profiles set equipped = equipped - 'badge' where id = auth.uid() returning equipped into v_eq;
    return v_eq;
  end if;
  if not exists (select 1 from public.user_achievements where user_id = auth.uid() and code = p_code) then
    raise exception 'まだ持っていないバッジです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, '{badge}', to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

-- ---------------------------------------------------------------------
-- F. ログインボーナス・連続ログイン
--    1日目 5pt → 2日目 7pt … 7日目以降 17pt、7日ごとに +20pt
-- ---------------------------------------------------------------------
create or replace function public.login_bonus_for(p_streak integer)
returns integer language sql immutable set search_path = '' as $$
  select 5 + least(greatest(p_streak, 1) - 1, 6) * 2 + case when p_streak % 7 = 0 then 20 else 0 end
$$;

create or replace function public.claim_login_bonus()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  p public.profiles;
  v_streak integer;
  v_pts integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into p from public.profiles where id = auth.uid() for update;
  insert into public.login_days (user_id, day) values (auth.uid(), v_day) on conflict do nothing;
  if not found then
    return jsonb_build_object('claimed', false, 'streak', p.login_streak);
  end if;
  v_streak := case when p.last_login_day = v_day - 1 then p.login_streak + 1 else 1 end;
  v_pts := public.login_bonus_for(v_streak);
  update public.profiles
     set login_streak = v_streak, best_streak = greatest(best_streak, v_streak), last_login_day = v_day
   where id = auth.uid();
  perform public.grant_bonus_points(auth.uid(), v_pts, 'ログインボーナス（' || v_streak || '日連続）',
                                    'login:' || auth.uid() || ':' || v_day);
  perform public.check_achievements(auth.uid());
  return jsonb_build_object('claimed', true, 'streak', v_streak, 'points', v_pts,
                            'next', public.login_bonus_for(v_streak + 1));
end $$;

-- ---------------------------------------------------------------------
-- G. デイリーミッション
-- ---------------------------------------------------------------------
create or replace function public.today_mission_codes(p_day date)
returns text[] language sql stable set search_path = '' as $$
  select array(select code from public.mission_pool order by md5(p_day::text || code) limit 3)
$$;

create or replace function public.mission_progress(p_user uuid, p_code text, p_since timestamptz)
returns integer language sql stable security definer set search_path = '' as $$
  select (case p_code
    when 'reply_2'     then (select count(*) from public.replies where author_id = p_user and created_at >= p_since)
    when 'thread_1'    then (select count(*) from public.threads where author_id = p_user and created_at >= p_since)
    when 'like_3'      then (select count(*) from public.thread_likes where user_id = p_user and created_at >= p_since)
                          + (select count(*) from public.reply_likes  where user_id = p_user and created_at >= p_since)
                          + (select count(*) from public.diary_likes  where user_id = p_user and created_at >= p_since)
    when 'diary_1'     then (select count(*) from public.diaries where author_id = p_user and created_at >= p_since)
    when 'visit_3'     then (select count(distinct visited_id) from public.profile_visits
                              where visitor_id = p_user and visited_at >= p_since)
    when 'chat_5'      then (select count(*) from public.chat_messages where sender_id = p_user and created_at >= p_since)
    when 'room_like_2' then (select count(*) from public.room_likes where liker_id = p_user and created_at >= p_since)
    when 'room_note_1' then (select count(*) from public.room_notes where author_id = p_user and created_at >= p_since)
    else 0 end)::integer
$$;

create or replace function public.get_daily_missions()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  v_since timestamptz := public.today_start_jst();
  v_list jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
           'code', m.code, 'label', m.label, 'goal', m.goal, 'reward', m.reward,
           'progress', least(public.mission_progress(auth.uid(), m.code, v_since), m.goal),
           'claimed', exists (select 1 from public.mission_claims c
                               where c.user_id = auth.uid() and c.day = v_day and c.code = m.code))
         order by m.sort), '[]'::jsonb)
    into v_list
    from public.mission_pool m
   where m.code = any (public.today_mission_codes(v_day));
  return jsonb_build_object(
    'missions', v_list,
    'complete_reward', 20,
    'complete_claimed', exists (select 1 from public.mission_claims c
                                 where c.user_id = auth.uid() and c.day = v_day and c.code = 'complete'));
end $$;

create or replace function public.claim_mission(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  v_codes text[] := public.today_mission_codes((now() at time zone 'Asia/Tokyo')::date);
  m public.mission_pool;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  perform 1 from public.profiles where id = auth.uid() for update;
  if p_code = 'complete' then
    if (select count(*) from public.mission_claims
         where user_id = auth.uid() and day = v_day and code = any (v_codes)) < array_length(v_codes, 1) then
      raise exception 'まだ全部のミッションを受け取っていません';
    end if;
    insert into public.mission_claims (user_id, day, code) values (auth.uid(), v_day, 'complete') on conflict do nothing;
    if not found then raise exception 'すでに受け取っています'; end if;
    perform public.grant_bonus_points(auth.uid(), 20, 'ミッションコンプリート', 'mc:' || auth.uid() || ':' || v_day);
    return 20;
  end if;
  if not (p_code = any (v_codes)) then raise exception '今日のミッションではありません'; end if;
  select * into m from public.mission_pool where code = p_code;
  if public.mission_progress(auth.uid(), p_code, public.today_start_jst()) < m.goal then
    raise exception 'まだ達成していません';
  end if;
  insert into public.mission_claims (user_id, day, code) values (auth.uid(), v_day, p_code) on conflict do nothing;
  if not found then raise exception 'すでに受け取っています'; end if;
  perform public.grant_bonus_points(auth.uid(), m.reward, 'ミッション：' || m.label,
                                    'm:' || auth.uid() || ':' || v_day || ':' || p_code);
  return m.reward;
end $$;

-- ---------------------------------------------------------------------
-- H. 足あと
-- ---------------------------------------------------------------------
create or replace function public.visit_profile(p_user uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare v_hidden boolean;
begin
  if not public.me_active() or p_user is null or p_user = auth.uid() then return; end if;
  if public.is_blocked_between(auth.uid(), p_user) then return; end if;
  if not exists (select 1 from public.profiles where id = p_user and nickname is not null) then return; end if;
  select not leave_footprints into v_hidden from public.profiles where id = auth.uid();
  insert into public.profile_visits (visitor_id, visited_id, day, visited_at, hidden)
  values (auth.uid(), p_user, (now() at time zone 'Asia/Tokyo')::date, now(), v_hidden)
  on conflict (visitor_id, visited_id, day) do update set visited_at = now(), hidden = excluded.hidden;
  if not v_hidden then perform public.check_achievements(p_user); end if;
end $$;

-- 自分のプロフィールに来た人（最近30日・足あとを残す設定の人だけ）
create or replace function public.my_footprints()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', x.visitor_id, 'visited_at', x.visited_at) order by x.visited_at desc), '[]'::jsonb)
    into res
    from (
      select distinct on (v.visitor_id) v.visitor_id, v.visited_at
        from public.profile_visits v
        join public.profiles p on p.id = v.visitor_id and not p.is_banned
       where v.visited_id = auth.uid() and not v.hidden and v.visited_at > now() - interval '30 days'
         and not public.is_blocked_between(auth.uid(), v.visitor_id)
       order by v.visitor_id, v.visited_at desc
       limit 100
    ) x;
  return res;
end $$;

create or replace function public.set_footprint_pref(p_leave boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  update public.profiles set leave_footprints = coalesce(p_leave, true) where id = auth.uid();
end $$;

-- ---------------------------------------------------------------------
-- I. ひとこと
-- ---------------------------------------------------------------------
create or replace function public.before_diary_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.author_id := auth.uid();
  new.body := btrim(new.body);
  new.like_count := 0;
  msg := public.ng_check(new.body, true);   -- 連絡先・SNSの交換やURLも禁止（チャットと同じ）
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.diaries where author_id = new.author_id
        and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'ひとことが多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;

create or replace function public.after_diary_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if char_length(new.body) >= 5 and not exists (
    select 1 from public.diaries where author_id = new.author_id and id <> new.id
      and body = new.body and created_at > now() - interval '1 day'
  ) then
    perform public.award_points(new.author_id, 2, 'ひとこと', 'diary:' || new.id);
  end if;
  return new;
end $$;

drop trigger if exists diaries_before_insert on public.diaries;
create trigger diaries_before_insert before insert on public.diaries for each row execute function public.before_diary_insert();
drop trigger if exists diaries_after_insert on public.diaries;
create trigger diaries_after_insert after insert on public.diaries for each row execute function public.after_diary_insert();

create or replace function public.before_diary_like()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  new.user_id := auth.uid();
  if (select author_id from public.diaries where id = new.diary_id) = new.user_id then
    raise exception '自分の投稿にはいいねできません';
  end if;
  return new;
end $$;

create or replace function public.after_diary_like()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_author uuid;
begin
  if tg_op = 'INSERT' then
    update public.diaries set like_count = like_count + 1 where id = new.diary_id returning author_id into v_author;
    perform public.award_points(v_author, 1, 'いいねされた', 'dl:' || new.diary_id || ':' || new.user_id);
    return new;
  else
    update public.diaries set like_count = greatest(like_count - 1, 0) where id = old.diary_id;
    return old;
  end if;
end $$;

drop trigger if exists diary_likes_before on public.diary_likes;
create trigger diary_likes_before before insert on public.diary_likes for each row execute function public.before_diary_like();
drop trigger if exists diary_likes_after on public.diary_likes;
create trigger diary_likes_after after insert or delete on public.diary_likes for each row execute function public.after_diary_like();

-- ---------------------------------------------------------------------
-- J. サークル
-- ---------------------------------------------------------------------
-- 掲示板を自動で作る関数に「サークル」を追加
create or replace function public.create_board_for()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_fac text;
begin
  if tg_table_name = 'faculties' then
    insert into public.boards (kind, faculty_id, name) values ('faculty', new.id, new.name);
  elsif tg_table_name = 'departments' then
    select name into v_fac from public.faculties where id = new.faculty_id;
    insert into public.boards (kind, department_id, name) values ('department', new.id, v_fac || ' ' || new.name);
  elsif tg_table_name = 'courses' then
    insert into public.boards (kind, course_id, name)
    values ('course', new.id, new.name || coalesce('（' || nullif(btrim(new.teacher), '') || '）', ''));
  elsif tg_table_name = 'circles' then
    insert into public.boards (kind, circle_id, name) values ('circle', new.id, new.name);
  end if;
  return new;
end $$;

drop trigger if exists circles_board on public.circles;
create trigger circles_board after insert on public.circles for each row execute function public.create_board_for();

-- サークルの掲示板にはメンバーだけ書き込める
create or replace function public.can_post_board(p_board bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.me_active() and exists (
    select 1 from public.boards b, public.profiles p
    where b.id = p_board and p.id = auth.uid() and (
         b.kind in ('all', 'course')
      or (b.kind = 'faculty'    and b.faculty_id    = p.faculty_id)
      or (b.kind = 'department' and b.department_id = p.department_id)
      or (b.kind = 'circle'     and exists (select 1 from public.circle_members m
                                             where m.circle_id = b.circle_id and m.user_id = p.id))
    )
  )
$$;

create or replace function public.after_circle_member_change()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    update public.circles set member_count = member_count + 1 where id = new.circle_id;
    return new;
  else
    update public.circles set member_count = greatest(member_count - 1, 0) where id = old.circle_id;
    return old;
  end if;
end $$;

drop trigger if exists circle_members_after on public.circle_members;
create trigger circle_members_after after insert or delete on public.circle_members
  for each row execute function public.after_circle_member_change();

create or replace function public.create_circle(p_name text, p_description text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_name text := btrim(coalesce(p_name, '')); v_desc text := btrim(coalesce(p_description, '')); msg text; v_id bigint;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if public.level_for((select xp from public.profiles where id = auth.uid())) < 3 then
    raise exception 'サークルは Lv.3 から作れます';
  end if;
  if (select count(*) from public.circles where created_by = auth.uid()) >= 3 then
    raise exception 'サークルは1人3つまで作れます';
  end if;
  if char_length(v_name) < 2 or char_length(v_name) > 30 then raise exception 'サークル名は2〜30文字にしてください'; end if;
  if char_length(v_desc) > 300 then raise exception '説明は300文字までです'; end if;
  msg := coalesce(public.ng_check(v_name, false), public.ng_check(v_desc, false));
  if msg is not null then raise exception '%', msg; end if;
  if exists (select 1 from public.circles where lower(btrim(name)) = lower(v_name)) then
    raise exception '同じ名前のサークルがすでにあります';
  end if;
  insert into public.circles (name, description, created_by) values (v_name, v_desc, auth.uid()) returning id into v_id;
  insert into public.circle_members (circle_id, user_id, role) values (v_id, auth.uid(), 'owner');
  perform public.check_achievements(auth.uid());
  return v_id;
end $$;

create or replace function public.join_circle(p_circle bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if not exists (select 1 from public.circles where id = p_circle) then raise exception 'サークルが見つかりません'; end if;
  if (select count(*) from public.circle_members where user_id = auth.uid()) >= 20 then
    raise exception '入れるサークルは20個までです';
  end if;
  insert into public.circle_members (circle_id, user_id) values (p_circle, auth.uid()) on conflict do nothing;
  perform public.check_achievements(auth.uid());
end $$;

create or replace function public.leave_circle(p_circle bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.circle_members where circle_id = p_circle and user_id = auth.uid() and role = 'owner') then
    raise exception 'サークルを作った人は抜けられません（サークルの削除はできます）';
  end if;
  delete from public.circle_members where circle_id = p_circle and user_id = auth.uid();
end $$;

create or replace function public.delete_circle(p_circle bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not (public.is_admin() or exists (select 1 from public.circle_members
           where circle_id = p_circle and user_id = auth.uid() and role = 'owner')) then
    raise exception 'サークルを作った人か管理者だけが削除できます';
  end if;
  delete from public.circles where id = p_circle;
end $$;

-- ---------------------------------------------------------------------
-- K. ガチャ（ポイントだけで引ける。お金はかからない）
--    1回 30pt／10連 270pt（10連の最後の1回は R 以上が確定）
--    持っているアイテムが出たら 10pt 返ってくる
-- ---------------------------------------------------------------------
create or replace function public.purchase_item(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_points integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found then raise exception 'アイテムが見つかりません'; end if;
  if v_item.gacha_only then raise exception 'ガチャ限定のアイテムです'; end if;
  if v_item.price = 0 then raise exception 'このアイテムは無料で使えます'; end if;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'すでに持っています';
  end if;
  if v_points < v_item.price then raise exception 'ポイントが足りません'; end if;
  update public.profiles set points = points - v_item.price where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_item.price, '購入：' || v_item.name);
  insert into public.user_items (user_id, item_code) values (auth.uid(), p_code);
  return v_points - v_item.price;
end $$;

create or replace function public.pull_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.gacha_only and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.gacha_only and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := 'R'; end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.gacha_only and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

-- ---------------------------------------------------------------------
-- L. マイルーム
--    部屋は横5マス×縦4マス。家具は12個まで、同じ家具は1つまで
-- ---------------------------------------------------------------------
create or replace function public.owns_item(p_user uuid, p_code text, p_category text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.shop_items s
     where s.code = p_code and s.category = p_category
       and ((s.price = 0 and not s.gacha_only)
            or exists (select 1 from public.user_items u where u.user_id = p_user and u.item_code = s.code))
  )
$$;

create or replace function public.save_room(p_room jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_items jsonb := coalesce(p_room -> 'items', '[]'::jsonb);
  v_wall  text  := coalesce(p_room ->> 'wall', 'wall_cream');
  v_floor text  := coalesce(p_room ->> 'floor', 'floor_wood');
  v_clean jsonb := '[]'::jsonb;
  v_seen  text[] := '{}';
  v_pos   text[] := '{}';
  it jsonb;
  c text;
  x integer;
  y integer;
  v_room jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if jsonb_typeof(v_items) <> 'array' then raise exception '部屋のデータが正しくありません'; end if;
  if jsonb_array_length(v_items) > 12 then raise exception '家具は12個まで置けます'; end if;
  if not public.owns_item(auth.uid(), v_wall, 'wall') then raise exception '持っていない壁紙です'; end if;
  if not public.owns_item(auth.uid(), v_floor, 'floor') then raise exception '持っていない床です'; end if;
  for it in select value from jsonb_array_elements(v_items) loop
    if jsonb_typeof(it) <> 'object' then raise exception '部屋のデータが正しくありません'; end if;
    c := it ->> 'code';
    begin
      x := (it ->> 'x')::integer;
      y := (it ->> 'y')::integer;
    exception when others then
      raise exception '置く場所が正しくありません';
    end;
    if c is null or x is null or y is null or x < 0 or x > 4 or y < 0 or y > 3 then
      raise exception '置く場所が正しくありません';
    end if;
    if c = any (v_seen) then raise exception '同じ家具は1つまでです'; end if;
    if (x || ',' || y) = any (v_pos) then raise exception '同じ場所に2つは置けません'; end if;
    if not public.owns_item(auth.uid(), c, 'furniture') then raise exception '持っていない家具があります'; end if;
    v_seen := v_seen || c;
    v_pos  := v_pos || (x || ',' || y);
    v_clean := v_clean || jsonb_build_array(jsonb_build_object('code', c, 'x', x, 'y', y));
  end loop;
  v_room := jsonb_build_object('wall', v_wall, 'floor', v_floor, 'items', v_clean);
  update public.profiles set room = v_room where id = auth.uid();
  perform public.check_achievements(auth.uid());
  return v_room;
end $$;

create or replace function public.get_room(p_owner uuid)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare res jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select jsonb_build_object(
           'room', p.room,
           'like_count', p.room_like_count,
           'liked_today', exists (select 1 from public.room_likes l
                                   where l.liker_id = auth.uid() and l.owner_id = p.id
                                     and l.day = (now() at time zone 'Asia/Tokyo')::date))
    into res
    from public.profiles p
   where p.id = p_owner and p.nickname is not null and not p.is_banned;
  return res;
end $$;

create or replace function public.like_room(p_owner uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_day date := (now() at time zone 'Asia/Tokyo')::date; v_count integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_owner = auth.uid() then raise exception '自分のルームにはいいねできません'; end if;
  if public.is_blocked_between(auth.uid(), p_owner) then raise exception 'このルームにはいいねできません'; end if;
  if not exists (select 1 from public.profiles where id = p_owner and nickname is not null and not is_banned) then
    raise exception 'ルームが見つかりません';
  end if;
  insert into public.room_likes (liker_id, owner_id, day) values (auth.uid(), p_owner, v_day) on conflict do nothing;
  if not found then raise exception '今日はもういいねしました'; end if;
  update public.profiles set room_like_count = room_like_count + 1 where id = p_owner returning room_like_count into v_count;
  perform public.award_points(p_owner, 1, 'ルームにいいねされた', 'room:' || p_owner || ':' || auth.uid() || ':' || v_day);
  perform public.check_achievements(p_owner);
  return jsonb_build_object('like_count', v_count);
end $$;

-- 伝言板
create or replace function public.before_room_note_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.author_id := auth.uid();
  new.body := btrim(new.body);
  if not exists (select 1 from public.profiles where id = new.owner_id and nickname is not null and not is_banned) then
    raise exception 'ルームが見つかりません';
  end if;
  if public.is_blocked_between(new.author_id, new.owner_id) then
    raise exception 'この伝言板には書き込めません';
  end if;
  msg := public.ng_check(new.body, true);   -- 連絡先の交換も禁止（チャットと同じ）
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.room_notes where author_id = new.author_id
        and created_at > now() - interval '1 hour') >= 10 then
    raise exception '書き込みが多すぎます。少し時間をおいてください';
  end if;
  return new;
end $$;

drop trigger if exists room_notes_before_insert on public.room_notes;
create trigger room_notes_before_insert before insert on public.room_notes
  for each row execute function public.before_room_note_insert();

-- ---------------------------------------------------------------------
-- M. シーズンランキング（毎月1日にリセット。その月にもらったポイントで競う）
-- ---------------------------------------------------------------------
create or replace function public.season_ranking()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  v_start timestamptz := (date_trunc('month', now() at time zone 'Asia/Tokyo')) at time zone 'Asia/Tokyo';
  res jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  with scores as (
    select e.user_id, sum(e.amount)::integer as score
      from public.point_events e
     where e.amount > 0 and e.created_at >= v_start
     group by e.user_id
  ), ranked as (
    select s.user_id, s.score, p.faculty_id, rank() over (order by s.score desc)::integer as rnk
      from scores s join public.profiles p on p.id = s.user_id
     where not p.is_banned and p.nickname is not null
  )
  select jsonb_build_object(
    'month', to_char(now() at time zone 'Asia/Tokyo', 'YYYY"年"FMMM"月"'),
    'top', coalesce((select jsonb_agg(jsonb_build_object('id', t.user_id, 'score', t.score, 'rank', t.rnk) order by t.rnk)
                       from (select * from ranked order by rnk limit 30) t), '[]'::jsonb),
    'me', (select jsonb_build_object('score', score, 'rank', rnk) from ranked where user_id = auth.uid()),
    'faculties', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'name', f.name, 'score', f.score, 'members', f.members)
                                            order by f.score desc, f.sort)
                             from (select fa.id, fa.name, fa.sort, coalesce(sum(r.score), 0)::integer as score,
                                          count(r.user_id)::integer as members
                                     from public.faculties fa left join ranked r on r.faculty_id = fa.id
                                    group by fa.id, fa.name, fa.sort) f), '[]'::jsonb))
  into res;
  return res;
end $$;

-- ---------------------------------------------------------------------
-- N. 通報（ひとこと・伝言板にも対応）
-- ---------------------------------------------------------------------
create or replace function public.before_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions;
begin
  new.reporter_id := auth.uid();
  new.status := 'open';
  if (select count(*) from public.reports where reporter_id = new.reporter_id
        and created_at > now() - interval '1 day') >= 20 then
    raise exception '通報が多すぎます';
  end if;
  if new.target_type = 'thread' then
    if not public.can_read_thread(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.threads where id = new.target_id;
  elsif new.target_type = 'reply' then
    if not public.can_read_reply(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.replies where id = new.target_id;
  elsif new.target_type = 'diary' then
    select author_id into new.reported_user_id from public.diaries where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  elsif new.target_type = 'room_note' then
    select author_id into new.reported_user_id from public.room_notes where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  else
    select * into s from public.chat_sessions where id = new.target_id and new.reporter_id in (user_a, user_b);
    if not found then raise exception 'チャットが見つかりません'; end if;
    new.reported_user_id := case when s.user_a = new.reporter_id then s.user_b else s.user_a end;
  end if;
  if new.reported_user_id = new.reporter_id then raise exception '自分は通報できません'; end if;
  return new;
end $$;

-- ---------------------------------------------------------------------
-- O. 古いデータのお掃除に足あと・ルームいいねの記録を追加（cron.sql で毎日実行）
-- ---------------------------------------------------------------------
create or replace function public.cleanup_old_chats()
returns void language plpgsql security definer set search_path = '' as $$
begin
  delete from public.chat_messages m
   where m.created_at < now() - interval '30 days'
     and not exists (select 1 from public.reports r
                      where r.target_type = 'chat' and r.target_id = m.session_id and r.status = 'open');
  delete from public.chat_sessions s
   where s.status = 'ended' and s.ended_at < now() - interval '30 days'
     and not exists (select 1 from public.chat_messages m where m.session_id = s.id)
     and not exists (select 1 from public.reports r where r.target_type = 'chat' and r.target_id = s.id);
  delete from public.chat_queue where created_at < now() - interval '1 hour';
  delete from public.profile_visits where visited_at < now() - interval '30 days';
  delete from public.room_likes where created_at < now() - interval '7 days';
end $$;

-- ---------------------------------------------------------------------
-- P. 他の人に見せてよい情報（レベルとルームのいいね数を追加）
-- ---------------------------------------------------------------------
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
       p.room_like_count
  from public.profiles p
  left join public.faculties f   on f.id = p.faculty_id
  left join public.departments d on d.id = p.department_id
 where p.nickname is not null
   and public.me_active();

-- ---------------------------------------------------------------------
-- Q. RLS（行レベルセキュリティ）
-- ---------------------------------------------------------------------
alter table public.login_days        enable row level security;
alter table public.mission_pool      enable row level security;
alter table public.mission_claims    enable row level security;
alter table public.achievements      enable row level security;
alter table public.user_achievements enable row level security;
alter table public.profile_visits    enable row level security;
alter table public.diaries           enable row level security;
alter table public.diary_likes       enable row level security;
alter table public.circles           enable row level security;
alter table public.circle_members    enable row level security;
alter table public.gacha_rarity      enable row level security;
alter table public.gacha_pulls       enable row level security;
alter table public.room_likes        enable row level security;
alter table public.room_notes        enable row level security;

drop policy if exists login_days_self on public.login_days;
create policy login_days_self on public.login_days for select to authenticated using (user_id = auth.uid());

drop policy if exists mission_pool_read on public.mission_pool;
create policy mission_pool_read on public.mission_pool for select to authenticated using (true);

drop policy if exists achievements_read on public.achievements;
create policy achievements_read on public.achievements for select to authenticated using (true);
-- 実績はプロフィールで他の人にも見せる
drop policy if exists user_ach_read on public.user_achievements;
create policy user_ach_read on public.user_achievements for select to authenticated using (public.me_active());

drop policy if exists diaries_read on public.diaries;
create policy diaries_read   on public.diaries for select to authenticated using (public.me_active());
drop policy if exists diaries_insert on public.diaries;
create policy diaries_insert on public.diaries for insert to authenticated with check (author_id = auth.uid() and public.me_active());
drop policy if exists diaries_delete on public.diaries;
create policy diaries_delete on public.diaries for delete to authenticated using (author_id = auth.uid() or public.is_admin());

drop policy if exists dlikes_read on public.diary_likes;
create policy dlikes_read   on public.diary_likes for select to authenticated using (user_id = auth.uid());
drop policy if exists dlikes_insert on public.diary_likes;
create policy dlikes_insert on public.diary_likes for insert to authenticated with check (user_id = auth.uid() and public.me_active());
drop policy if exists dlikes_delete on public.diary_likes;
create policy dlikes_delete on public.diary_likes for delete to authenticated using (user_id = auth.uid());

drop policy if exists circles_read on public.circles;
create policy circles_read on public.circles for select to authenticated using (public.me_active());
drop policy if exists circle_members_read on public.circle_members;
create policy circle_members_read on public.circle_members for select to authenticated using (public.me_active());

drop policy if exists gacha_rarity_read on public.gacha_rarity;
create policy gacha_rarity_read on public.gacha_rarity for select to authenticated using (true);
drop policy if exists gacha_pulls_self on public.gacha_pulls;
create policy gacha_pulls_self on public.gacha_pulls for select to authenticated using (user_id = auth.uid());

drop policy if exists room_notes_read on public.room_notes;
create policy room_notes_read   on public.room_notes for select to authenticated using (public.me_active());
drop policy if exists room_notes_insert on public.room_notes;
create policy room_notes_insert on public.room_notes for insert to authenticated with check (author_id = auth.uid() and public.me_active());
drop policy if exists room_notes_delete on public.room_notes;
create policy room_notes_delete on public.room_notes for delete to authenticated
  using (author_id = auth.uid() or owner_id = auth.uid() or public.is_admin());
-- mission_claims・profile_visits・room_likes は画面から直接は読めない（関数経由だけ）

-- ---------------------------------------------------------------------
-- R. 権限（GRANT）：必要な操作だけを許可する
-- ---------------------------------------------------------------------
revoke all on public.login_days, public.mission_pool, public.mission_claims, public.achievements,
  public.user_achievements, public.profile_visits, public.diaries, public.diary_likes, public.circles,
  public.circle_members, public.gacha_rarity, public.gacha_pulls, public.room_likes, public.room_notes
  from anon, authenticated;

grant select on public.login_days, public.mission_pool, public.achievements, public.user_achievements,
  public.circles, public.circle_members, public.gacha_rarity, public.gacha_pulls to authenticated;
grant select, delete on public.diaries to authenticated;
grant insert (body) on public.diaries to authenticated;
grant select, delete on public.diary_likes to authenticated;
grant insert (diary_id) on public.diary_likes to authenticated;
grant select, delete on public.room_notes to authenticated;
grant insert (owner_id, body) on public.room_notes to authenticated;

revoke all on public.public_profiles from anon, authenticated;
grant select on public.public_profiles to authenticated;

-- 新しく作った関数は、まず全員から実行権限を外す
revoke all on function
  public.level_for(integer), public.grant_bonus_points(uuid, integer, text, text), public.check_achievements(uuid),
  public.after_point_event(), public.refresh_my_achievements(), public.equip_badge(text),
  public.login_bonus_for(integer), public.claim_login_bonus(), public.today_mission_codes(date),
  public.mission_progress(uuid, text, timestamptz), public.get_daily_missions(), public.claim_mission(text),
  public.visit_profile(uuid), public.my_footprints(), public.set_footprint_pref(boolean),
  public.before_diary_insert(), public.after_diary_insert(), public.before_diary_like(), public.after_diary_like(),
  public.after_circle_member_change(), public.create_circle(text, text), public.join_circle(bigint),
  public.leave_circle(bigint), public.delete_circle(bigint), public.pull_gacha(integer),
  public.owns_item(uuid, text, text), public.save_room(jsonb), public.get_room(uuid), public.like_room(uuid),
  public.before_room_note_insert(), public.season_ranking()
  from public, anon, authenticated;

-- public_profiles ビューの中で使う（ビューを読む人に実行権限が必要）
grant execute on function public.level_for(integer) to authenticated;

-- 画面から呼び出してよい関数
grant execute on function
  public.refresh_my_achievements(), public.equip_badge(text), public.claim_login_bonus(),
  public.get_daily_missions(), public.claim_mission(text), public.visit_profile(uuid), public.my_footprints(),
  public.set_footprint_pref(boolean), public.create_circle(text, text), public.join_circle(bigint),
  public.leave_circle(bigint), public.delete_circle(bigint), public.pull_gacha(integer), public.save_room(jsonb),
  public.get_room(uuid), public.like_room(uuid), public.season_ranking()
  to authenticated;
-- grant_bonus_points / check_achievements / owns_item などは画面からは呼べません

-- 完了！

-- ---------------------------------------------------------------------
-- 19. 困りごと相談（カテゴリ・解決済み・ベストアンサー）
--     update-2026-12-consult.sql と同じ内容
-- ---------------------------------------------------------------------
-- 1. スレッドに「カテゴリ」と「解決済み（ベストアンサー）」を追加
alter table public.threads
  add column if not exists category text not null default 'other',
  add column if not exists best_reply_id bigint references public.replies(id) on delete set null,
  add column if not exists solved_at timestamptz;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'threads_category_check') then
    alter table public.threads add constraint threads_category_check
      check (category in ('class', 'exam', 'campus', 'club', 'job', 'procedure', 'chat', 'other'));
  end if;
end $$;

create index if not exists threads_unsolved_idx on public.threads (created_at desc) where solved_at is null;

-- 画面からはカテゴリだけ選べる（解決済みは下の関数からしか変えられない）
grant insert (category) on public.threads to authenticated;

-- 2. ベストアンサーを選ぶ（相談した本人だけ。回答した人に +10pt）
create or replace function public.mark_best_answer(p_thread bigint, p_reply bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare t public.threads; r public.replies;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into t from public.threads where id = p_thread for update;
  if not found then raise exception '相談が見つかりません'; end if;
  if t.author_id <> auth.uid() then raise exception 'ベストアンサーを選べるのは相談した人だけです'; end if;
  if t.best_reply_id is not null then raise exception 'すでにベストアンサーが選ばれています'; end if;
  select * into r from public.replies where id = p_reply and thread_id = p_thread;
  if not found then raise exception '回答が見つかりません'; end if;
  if r.author_id = auth.uid() then raise exception '自分の回答はベストアンサーにできません'; end if;
  update public.threads set best_reply_id = p_reply, solved_at = now() where id = p_thread;
  perform public.award_points(r.author_id, 10, 'ベストアンサーに選ばれた', 'best:' || p_thread);
end $$;

-- 3. 回答なしで解決したとき用（相談した本人だけ）
create or replace function public.mark_solved(p_thread bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  update public.threads set solved_at = coalesce(solved_at, now())
   where id = p_thread and author_id = auth.uid();
  if not found then raise exception '解決済みにできるのは相談した人だけです'; end if;
end $$;

revoke all on function public.mark_best_answer(bigint, bigint) from public, anon;
revoke all on function public.mark_solved(bigint) from public, anon;
grant execute on function public.mark_best_answer(bigint, bigint), public.mark_solved(bigint) to authenticated;

-- =====================================================================
-- 20. シラバス一覧 → 時間割に追加（update-2026-12-syllabus.sql と同じ内容）
--     学科の一覧は supabase/seed-departments.sql、授業データは supabase/syllabus/<年度>.sql
-- =====================================================================
-- 1. 公式シラバスの授業（1行＝1つの開講クラス）
create table if not exists public.syllabus_courses (
  id            bigint generated always as identity primary key,
  source        text not null check (source ~ '^[a-z0-9_]{2,20}$'),   -- 取り込み元（cst=理工, chs=文理, eco=経済 など）
  year          smallint not null check (year between 2020 and 2100),
  source_key    text not null check (char_length(source_key) between 1 and 80), -- 取り込み元での授業の番号
  faculty_id    bigint not null references public.faculties(id) on delete cascade,
  department_id bigint references public.departments(id) on delete set null,  -- 開講した学科（学部共通なら空）
  scope         text not null default 'common' check (scope in ('major', 'common')), -- major=学科の専門科目 / common=共通科目
  code          text check (code is null or char_length(code) <= 40),
  name          text not null check (char_length(name) between 1 and 120),
  teachers      text check (teachers is null or char_length(teachers) <= 400),
  term          text not null check (term in ('前期', '後期', '通年', '集中', 'その他')),
  term_label    text check (term_label is null or char_length(term_label) <= 40),  -- 公式の表記（前期隔週 など）
  kind          text not null default 'regular' check (kind in ('regular', 'intensive', 'ondemand')),
  grade_min     smallint check (grade_min between 1 and 6),
  grade_max     smallint check (grade_max between 1 and 6),
  category      text check (category is null or char_length(category) <= 60),   -- 科目区分（専門教育科目 など）
  room          text check (room is null or char_length(room) <= 200),
  credits       text check (credits is null or char_length(credits) <= 10),
  note          text check (note is null or char_length(note) <= 400),
  syllabus_url  text check (syllabus_url is null or syllabus_url ~ '^https://'),
  source_url    text not null check (source_url ~ '^https://'),
  slot_status   text not null default 'unknown' check (slot_status in ('fixed', 'unknown')), -- fixed=曜日・時限が公式に確認できた
  active        boolean not null default true,     -- 取り直したときに公式から消えていたら false
  imported_at   timestamptz not null default now(),
  unique (source, year, source_key)
);
create index if not exists syllabus_courses_find_idx on public.syllabus_courses (year, faculty_id, term) where active;

-- 2. 曜日・時限（連続授業は span で何コマ続くか）
create table if not exists public.syllabus_slots (
  course_id bigint not null references public.syllabus_courses(id) on delete cascade,
  day       smallint not null check (day between 1 and 6),     -- 1=月 … 6=土
  period    smallint not null check (period between 1 and 7),
  span      smallint not null default 1 check (span between 1 and 4),
  primary key (course_id, day, period)
);

-- 3. 受講できる学科（行がなければ、その学部の全学科が対象）
create table if not exists public.syllabus_course_departments (
  course_id     bigint not null references public.syllabus_courses(id) on delete cascade,
  department_id bigint not null references public.departments(id) on delete cascade,
  primary key (course_id, department_id)
);
create index if not exists syllabus_course_departments_dept_idx on public.syllabus_course_departments (department_id);

-- 4. 時間割のマスがどの公式授業から来たか（追加だけ）
alter table public.timetable_entries
  add column if not exists syllabus_course_id bigint references public.syllabus_courses(id) on delete set null;
grant insert (syllabus_course_id) on public.timetable_entries to authenticated;

-- 5. 読み取りだけ許可（書き込みは管理者がSQLで取り込むときだけ）
alter table public.syllabus_courses enable row level security;
alter table public.syllabus_slots enable row level security;
alter table public.syllabus_course_departments enable row level security;
drop policy if exists syllabus_courses_read on public.syllabus_courses;
create policy syllabus_courses_read on public.syllabus_courses for select to authenticated using (true);
drop policy if exists syllabus_slots_read on public.syllabus_slots;
create policy syllabus_slots_read on public.syllabus_slots for select to authenticated using (true);
drop policy if exists syllabus_course_departments_read on public.syllabus_course_departments;
create policy syllabus_course_departments_read on public.syllabus_course_departments for select to authenticated using (true);
revoke all on public.syllabus_courses, public.syllabus_slots, public.syllabus_course_departments from anon, authenticated;
grant select on public.syllabus_courses, public.syllabus_slots, public.syllabus_course_departments to authenticated;

-- 6. 授業さがし（自分の学科の授業を先に並べる）
--    p_scope: 'major'=学科の専門 / 'common'=共通・学部全体 / 'all'
drop function if exists public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int);
create or replace function public.search_syllabus(
  p_year smallint, p_faculty bigint, p_department bigint default null,
  p_term text default null, p_grade smallint default null, p_scope text default 'all',
  p_q text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id bigint, year smallint, name text, teachers text, term text, term_label text, kind text,
  grade_min smallint, grade_max smallint, scope text, category text, room text, credits text,
  note text, syllabus_url text, source_url text, slot_status text, department_name text,
  for_me boolean, slots jsonb, total bigint)
language sql stable security invoker set search_path = '' as $$
  with base as (
    select c.*,
      (p_department is not null and (c.department_id = p_department
        or exists (select 1 from public.syllabus_course_departments x where x.course_id = c.id and x.department_id = p_department))) as dept_hit,
      not exists (select 1 from public.syllabus_course_departments x where x.course_id = c.id) as faculty_wide
    from public.syllabus_courses c
    where c.active and c.year = p_year and c.faculty_id = p_faculty
      and (p_term is null or c.term = p_term or (p_term in ('前期', '後期') and c.term = '通年'))
      and (p_grade is null or c.grade_min is null or c.grade_min <= p_grade)
      and (coalesce(btrim(p_q), '') = '' or c.name ilike '%' || btrim(p_q) || '%' or c.teachers ilike '%' || btrim(p_q) || '%'
           or c.code ilike btrim(p_q) || '%')
  ), picked as (
    select b.* from base b
    where case coalesce(p_scope, 'all')
            when 'major'  then b.scope = 'major' and (p_department is null or b.department_id = p_department)
            when 'common' then b.scope = 'common' and (p_department is null or b.dept_hit or b.faculty_wide)
            else (p_department is null or b.dept_hit or b.faculty_wide or b.scope = 'common') end
  )
  select p.id, p.year, p.name, p.teachers, p.term, p.term_label, p.kind, p.grade_min, p.grade_max, p.scope, p.category,
         p.room, p.credits, p.note, p.syllabus_url, p.source_url, p.slot_status, d.name,
         (p.dept_hit or p.faculty_wide),
         coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'period', s.period, 'span', s.span) order by s.day, s.period)
                   from public.syllabus_slots s where s.course_id = p.id), '[]'::jsonb),
         count(*) over ()
  from picked p left join public.departments d on d.id = p.department_id
  order by (p.scope = 'major' and p.department_id = p_department) desc, (p.dept_hit or p.faculty_wide) desc,
           p.grade_min nulls last, p.name, p.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- どの年度のデータがあるか（年度の選択肢用）
create or replace function public.syllabus_years(p_faculty bigint)
returns table (year smallint, courses bigint)
language sql stable security invoker set search_path = '' as $$
  select c.year, count(*) from public.syllabus_courses c where c.active and c.faculty_id = p_faculty group by c.year order by c.year desc;
$$;

-- 7. 公式の曜日・時限で、自分の時間割にまとめて追加する
--    重なる予定があれば何も追加せず、重なったマスを返す（上書きしない）
create or replace function public.add_syllabus_course(p_course bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.syllabus_courses; terms text[]; conflicts jsonb; added int := 0; already int := 0;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into c from public.syllabus_courses where id = p_course and active;
  if not found then raise exception '授業が見つかりません'; end if;
  if c.slot_status <> 'fixed' or not exists (select 1 from public.syllabus_slots where course_id = c.id) then
    raise exception '曜日・時限が未確認の授業です。時間割のマスを選んで手入力してください';
  end if;
  terms := case c.term when '通年' then array['前期', '後期'] when '前期' then array['前期'] when '後期' then array['後期'] end;
  if terms is null then raise exception '学期が決まっていない授業です。手入力してください'; end if;

  drop table if exists _cells;
  create temp table _cells on commit drop as
    select t.term, s.day, (s.period + g.k)::smallint as period
    from unnest(terms) as t(term)
    cross join public.syllabus_slots s
    cross join lateral generate_series(0, s.span - 1) as g(k)
    where s.course_id = c.id and s.period + g.k <= 7;

  select jsonb_agg(jsonb_build_object('term', e.term, 'day', e.day, 'period', e.period, 'course_name', e.course_name) order by e.term, e.day, e.period)
    into conflicts
  from public.timetable_entries e join _cells x on x.term = e.term and x.day = e.day and x.period = e.period
  where e.user_id = auth.uid() and e.year = c.year and e.syllabus_course_id is distinct from c.id;
  if conflicts is not null then
    return jsonb_build_object('added', 0, 'conflicts', conflicts);
  end if;

  select count(*) into already from public.timetable_entries e join _cells x on x.term = e.term and x.day = e.day and x.period = e.period
  where e.user_id = auth.uid() and e.year = c.year;

  insert into public.timetable_entries (user_id, year, term, day, period, course_name, room, teacher, syllabus_course_id)
  select auth.uid(), c.year, x.term, x.day, x.period, left(c.name, 60), nullif(left(split_part(c.room, '・', 1), 30), ''), nullif(left(split_part(c.teachers, '、', 1), 30), ''), c.id
  from _cells x
  on conflict (user_id, year, term, day, period) do nothing;
  get diagnostics added = row_count;
  return jsonb_build_object('added', added, 'already', already, 'conflicts', '[]'::jsonb, 'year', c.year, 'terms', to_jsonb(terms));
end $$;

revoke all on function public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int) from public, anon;
revoke all on function public.syllabus_years(bigint) from public, anon;
revoke all on function public.add_syllabus_course(bigint) from public, anon;
grant execute on function public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int),
  public.syllabus_years(bigint), public.add_syllabus_course(bigint) to authenticated;


-- =====================================================================
-- 21. 同期とつながる（update-2026-12-douki.sql と同じ内容）
-- =====================================================================
-- 1. プロフィールに入学年度と自己紹介カードを追加
alter table public.profiles
  add column if not exists entry_year    smallint check (entry_year is null or entry_year between 2000 and 2100),
  add column if not exists hometown      text check (hometown is null or char_length(hometown) <= 10),
  add column if not exists hobbies       text[] not null default '{}' check (cardinality(hobbies) <= 8),
  add column if not exists club_interest text check (club_interest is null or char_length(club_interest) <= 40),
  add column if not exists bio           text check (bio is null or char_length(bio) <= 120);

-- 自己紹介カードの更新（NGワード・連絡先の交換は禁止）
create or replace function public.update_my_intro(
  p_entry_year smallint, p_hometown text, p_hobbies text[], p_club text, p_bio text)
returns void language plpgsql security definer set search_path = '' as $$
declare msg text; h text; clean text[] := '{}';
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_entry_year is not null and (p_entry_year < extract(year from now())::int - 8 or p_entry_year > extract(year from now())::int + 1) then
    raise exception '入学年度を確認してください';
  end if;
  foreach h in array coalesce(p_hobbies, '{}') loop
    h := btrim(h);
    if h <> '' and char_length(h) <= 16 and not h = any(clean) then clean := clean || h; end if;
  end loop;
  if cardinality(clean) > 8 then raise exception '趣味は8つまでです'; end if;
  msg := coalesce(public.ng_check(nullif(btrim(p_hometown), ''), true), public.ng_check(array_to_string(clean, ' '), true),
                  public.ng_check(nullif(btrim(p_club), ''), true), public.ng_check(nullif(btrim(p_bio), ''), true));
  if msg is not null then raise exception '%', msg; end if;
  update public.profiles set entry_year = p_entry_year, hometown = nullif(btrim(p_hometown), ''), hobbies = clean,
    club_interest = nullif(btrim(p_club), ''), bio = nullif(btrim(p_bio), '')
  where id = auth.uid();
end $$;

-- 2. 部屋（同期ルーム・グループ）
create table if not exists public.talk_rooms (
  id            bigint generated always as identity primary key,
  kind          text not null check (kind in ('cohort', 'group')),
  faculty_id    bigint references public.faculties(id) on delete cascade,
  department_id bigint references public.departments(id) on delete cascade,
  entry_year    smallint,
  parent_id     bigint references public.talk_rooms(id) on delete cascade,   -- グループ → 同期ルーム
  name          text not null check (char_length(name) between 1 and 60),
  member_count  integer not null default 0,
  last_message_at timestamptz,
  created_at    timestamptz not null default now()
);
create unique index if not exists talk_rooms_cohort_unique on public.talk_rooms (department_id, entry_year) where kind = 'cohort';
create index if not exists talk_rooms_parent_idx on public.talk_rooms (parent_id) where kind = 'group';

create table if not exists public.talk_room_members (
  room_id      bigint not null references public.talk_rooms(id) on delete cascade,
  user_id      uuid not null references public.profiles(id) on delete cascade,
  joined_at    timestamptz not null default now(),
  last_read_at timestamptz not null default now(),
  primary key (room_id, user_id)
);
create index if not exists talk_room_members_user_idx on public.talk_room_members (user_id);

create table if not exists public.talk_messages (
  id         bigint generated always as identity primary key,
  room_id    bigint not null references public.talk_rooms(id) on delete cascade,
  sender_id  uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  body       text not null check (char_length(btrim(body)) between 1 and 500),
  created_at timestamptz not null default now()
);
create index if not exists talk_messages_room_idx on public.talk_messages (room_id, id desc);
create index if not exists talk_messages_sender_idx on public.talk_messages (sender_id, created_at desc);

-- 自分がその部屋のメンバーか
create or replace function public.is_room_member(p_room bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.talk_room_members where room_id = p_room and user_id = auth.uid())
$$;

-- 3. 読み書きのルール
alter table public.talk_rooms enable row level security;
alter table public.talk_room_members enable row level security;
alter table public.talk_messages enable row level security;
drop policy if exists talk_rooms_read on public.talk_rooms;
create policy talk_rooms_read on public.talk_rooms for select to authenticated
  using (public.me_active() and (public.is_room_member(id) or public.is_admin()));
drop policy if exists talk_members_read on public.talk_room_members;
create policy talk_members_read on public.talk_room_members for select to authenticated
  using (public.me_active() and (public.is_room_member(room_id) or public.is_admin()));
drop policy if exists talk_members_update on public.talk_room_members;
create policy talk_members_update on public.talk_room_members for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
drop policy if exists talk_messages_read on public.talk_messages;
create policy talk_messages_read on public.talk_messages for select to authenticated
  using (public.me_active() and (public.is_room_member(room_id) or public.is_admin()));
drop policy if exists talk_messages_insert on public.talk_messages;
create policy talk_messages_insert on public.talk_messages for insert to authenticated
  with check (sender_id = (select auth.uid()) and public.is_room_member(room_id));
drop policy if exists talk_messages_delete on public.talk_messages;
create policy talk_messages_delete on public.talk_messages for delete to authenticated
  using (sender_id = (select auth.uid()) or public.is_admin());

revoke all on public.talk_rooms, public.talk_room_members, public.talk_messages from anon, authenticated;
grant select on public.talk_rooms, public.talk_room_members, public.talk_messages to authenticated;
grant update (last_read_at) on public.talk_room_members to authenticated;
grant insert (room_id, body) on public.talk_messages to authenticated;
grant delete on public.talk_messages to authenticated;

-- 4. メッセージを送るとき：NGワード・連絡先の交換禁止・連投防止・チャット停止中は送れない
create or replace function public.before_talk_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare msg text;
begin
  new.sender_id := auth.uid();
  new.body := btrim(new.body);
  new.created_at := now();
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.profiles where id = new.sender_id and chat_banned) then
    raise exception '通報が多かったため、いまはメッセージを送れません';
  end if;
  msg := public.ng_check(new.body, true);
  if msg is not null then raise exception '%', msg; end if;
  if (select count(*) from public.talk_messages where sender_id = new.sender_id
        and created_at > now() - interval '20 seconds') >= 8 then
    raise exception '送信が速すぎます。少し待ってください';
  end if;
  return new;
end $$;

create or replace function public.after_talk_message()
returns trigger language plpgsql security definer set search_path = '' as $$
declare prev text; chat_today integer;
begin
  update public.talk_rooms set last_message_at = new.created_at where id = new.room_id;
  update public.talk_room_members set last_read_at = new.created_at where room_id = new.room_id and user_id = new.sender_id;
  -- ポイントはランダムチャットと同じ「1日30ptまで」の枠を使う
  if char_length(new.body) >= 5 then
    select body into prev from public.talk_messages
     where room_id = new.room_id and sender_id = new.sender_id and id <> new.id order by id desc limit 1;
    if prev is distinct from new.body then
      select coalesce(sum(amount), 0) into chat_today from public.point_events
       where user_id = new.sender_id and reason = 'チャットで会話' and created_at >= public.today_start_jst();
      if chat_today < public.daily_chat_point_cap() then
        perform public.award_points(new.sender_id, 1, 'チャットで会話', 'talk:' || new.id);
      end if;
    end if;
  end if;
  return new;
end $$;

drop trigger if exists talk_messages_before on public.talk_messages;
create trigger talk_messages_before before insert on public.talk_messages for each row execute function public.before_talk_message();
drop trigger if exists talk_messages_after on public.talk_messages;
create trigger talk_messages_after after insert on public.talk_messages for each row execute function public.after_talk_message();

-- 5. 同期ルームに参加（なければ作る）＋少人数グループに自動で入る
create or replace function public.join_douki()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.profiles; cohort public.talk_rooms; grp public.talk_rooms; n int; label text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.department_id is null or me.entry_year is null then
    raise exception '学科と入学年度を登録すると参加できます';
  end if;
  select f.name || ' ' || d.name || '・' || me.entry_year || '年度入学' into label
    from public.departments d join public.faculties f on f.id = d.faculty_id where d.id = me.department_id;

  insert into public.talk_rooms (kind, faculty_id, department_id, entry_year, name)
  values ('cohort', me.faculty_id, me.department_id, me.entry_year, label)
  on conflict (department_id, entry_year) where kind = 'cohort' do nothing;
  select * into cohort from public.talk_rooms where kind = 'cohort' and department_id = me.department_id and entry_year = me.entry_year;

  if not exists (select 1 from public.talk_room_members where room_id = cohort.id and user_id = me.id) then
    insert into public.talk_room_members (room_id, user_id) values (cohort.id, me.id);
    update public.talk_rooms set member_count = member_count + 1 where id = cohort.id;
  end if;

  -- すでにこの同期のグループに入っていれば、そのまま
  select g.* into grp from public.talk_rooms g join public.talk_room_members m on m.room_id = g.id and m.user_id = me.id
   where g.kind = 'group' and g.parent_id = cohort.id limit 1;
  if not found then
    -- 空きのある（6人未満の）グループを、人数の多い順に埋める
    select * into grp from public.talk_rooms
     where kind = 'group' and parent_id = cohort.id and member_count < 6
     order by member_count desc, id limit 1 for update skip locked;
    if not found then
      select count(*) + 1 into n from public.talk_rooms where kind = 'group' and parent_id = cohort.id;
      insert into public.talk_rooms (kind, faculty_id, department_id, entry_year, parent_id, name)
      values ('group', me.faculty_id, me.department_id, me.entry_year, cohort.id, 'グループ' || n)
      returning * into grp;
    end if;
    insert into public.talk_room_members (room_id, user_id) values (grp.id, me.id);
    update public.talk_rooms set member_count = member_count + 1 where id = grp.id;
  end if;
  return jsonb_build_object('cohort_id', cohort.id, 'group_id', grp.id);
end $$;

-- 部屋から抜ける（同期ルームを抜けると、その中のグループからも抜ける）
create or replace function public.leave_talk_room(p_room bigint)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.talk_rooms; ids bigint[];
begin
  select * into r from public.talk_rooms where id = p_room;
  if not found then return; end if;
  ids := array[r.id];
  if r.kind = 'cohort' then
    ids := ids || array(select g.id from public.talk_rooms g where g.parent_id = r.id);
  end if;
  with gone as (delete from public.talk_room_members where user_id = auth.uid() and room_id = any(ids) returning room_id)
  update public.talk_rooms t set member_count = greatest(member_count - 1, 0) from gone where t.id = gone.room_id;
end $$;

-- 6. 部屋のメンバーと自己紹介カード（共通点つき）。メンバーだけが見られる
create or replace function public.talk_room_people(p_room bigint)
returns table (user_id uuid, nickname text, equipped jsonb, hometown text, hobbies text[], club_interest text, bio text,
               same_hometown boolean, common_hobbies text[], same_club boolean, is_me boolean)
language sql stable security definer set search_path = '' as $$
  with me as (select * from public.profiles where id = auth.uid())
  select p.id, p.nickname, p.equipped, p.hometown, p.hobbies, p.club_interest, p.bio,
         p.hometown is not null and p.hometown = me.hometown,
         array(select x from unnest(p.hobbies) x where x = any(me.hobbies)),
         p.club_interest is not null and p.club_interest = me.club_interest,
         p.id = me.id
  from public.talk_room_members m join public.profiles p on p.id = m.user_id cross join me
  where m.room_id = p_room and public.is_room_member(p_room) and public.me_active()
    and not p.is_banned and p.nickname is not null
    and not public.is_blocked_between(me.id, p.id)
  order by (p.id = me.id) desc,
    ((p.hometown is not null and p.hometown = me.hometown)::int
     + cardinality(array(select x from unnest(p.hobbies) x where x = any(me.hobbies)))
     + (p.club_interest is not null and p.club_interest = me.club_interest)::int) desc,
    m.joined_at;
$$;

-- 7. 自分の部屋の一覧（未読の数つき）
create or replace function public.my_talk_rooms()
returns table (id bigint, kind text, name text, parent_id bigint, member_count integer, last_message_at timestamptz,
               unread bigint, last_body text, last_sender text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.name, r.parent_id, r.member_count, r.last_message_at,
         (select count(*) from public.talk_messages t where t.room_id = r.id and t.created_at > m.last_read_at and t.sender_id <> auth.uid()),
         (select left(t.body, 60) from public.talk_messages t where t.room_id = r.id order by t.id desc limit 1),
         (select p.nickname from public.talk_messages t join public.profiles p on p.id = t.sender_id where t.room_id = r.id order by t.id desc limit 1)
  from public.talk_room_members m join public.talk_rooms r on r.id = m.room_id
  where m.user_id = auth.uid() and public.me_active()
  order by (r.kind = 'cohort') desc, r.id;
$$;

revoke all on function public.update_my_intro(smallint, text, text[], text, text), public.join_douki(),
  public.leave_talk_room(bigint), public.talk_room_people(bigint), public.my_talk_rooms(), public.is_room_member(bigint) from public, anon;
grant execute on function public.update_my_intro(smallint, text, text[], text, text), public.join_douki(),
  public.leave_talk_room(bigint), public.talk_room_people(bigint), public.my_talk_rooms(), public.is_room_member(bigint) to authenticated;

-- 8. 通報：部屋のメッセージも通報できるようにする（3人以上から通報されたらメッセージ停止）
--    ※ ひとこと（diary）・ルームノート（room_note）の通報は本番の定義をそのまま引き継ぐ
alter table public.reports drop constraint if exists reports_target_type_check;
alter table public.reports add constraint reports_target_type_check check (target_type in ('thread', 'reply', 'chat', 'diary', 'room_note', 'talk'));

create or replace function public.before_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
declare s public.chat_sessions; t public.talk_messages;
begin
  new.reporter_id := auth.uid();
  new.status := 'open';
  if (select count(*) from public.reports where reporter_id = new.reporter_id
        and created_at > now() - interval '1 day') >= 20 then
    raise exception '通報が多すぎます';
  end if;
  if new.target_type = 'thread' then
    if not public.can_read_thread(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.threads where id = new.target_id;
  elsif new.target_type = 'reply' then
    if not public.can_read_reply(new.target_id) then raise exception '投稿が見つかりません'; end if;
    select author_id into new.reported_user_id from public.replies where id = new.target_id;
  elsif new.target_type = 'diary' then
    select author_id into new.reported_user_id from public.diaries where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  elsif new.target_type = 'room_note' then
    select author_id into new.reported_user_id from public.room_notes where id = new.target_id;
    if new.reported_user_id is null then raise exception '投稿が見つかりません'; end if;
  elsif new.target_type = 'talk' then
    select * into t from public.talk_messages where id = new.target_id;
    if not found or not public.is_room_member(t.room_id) then raise exception 'メッセージが見つかりません'; end if;
    new.reported_user_id := t.sender_id;
  else
    select * into s from public.chat_sessions where id = new.target_id and new.reporter_id in (user_a, user_b);
    if not found then raise exception 'チャットが見つかりません'; end if;
    new.reported_user_id := case when s.user_a = new.reporter_id then s.user_b else s.user_a end;
  end if;
  if new.reported_user_id = new.reporter_id then raise exception '自分は通報できません'; end if;
  return new;
end $$;

create or replace function public.after_report_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.target_type in ('chat', 'talk') and (
     select count(distinct reporter_id) from public.reports
      where target_type in ('chat', 'talk') and reported_user_id = new.reported_user_id
        and status = 'open' and created_at > now() - interval '30 days') >= 3 then
    update public.profiles set chat_banned = true where id = new.reported_user_id;
    delete from public.chat_queue where user_id = new.reported_user_id;
  end if;
  return new;
end $$;

-- 9. リアルタイム（新しいメッセージがすぐ届く）
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'talk_messages') then
    alter publication supabase_realtime add table public.talk_messages;
  end if;
end $$;

-- ショップで選んで購入できる全身スキン
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only) values
  ('skin_blueprint', 'avatar_skin', '製図ブルー', 60, 1, 'N', false),
  ('skin_matcha', 'avatar_skin', '抹茶ラテ', 60, 2, 'N', false),
  ('skin_polar', 'avatar_skin', 'しろくま', 90, 3, 'R', false),
  ('skin_neon_night', 'avatar_skin', '放課後ネオン', 100, 4, 'R', false),
  ('skin_jellyfish', 'avatar_skin', '深海クラゲ', 140, 5, 'SR', false),
  ('skin_meteor', 'avatar_skin', '流星ナイト', 180, 6, 'SR', false)
on conflict (code) do nothing;

-- =====================================================================
-- 22. 少人数グループをやめる（update-2026-12-douki-nogroup.sql と同じ内容）
-- =====================================================================
-- 参加：同期ルームだけに入る（group_id は前の画面との互換のため同期ルームのIDを返す）
create or replace function public.join_douki()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare me public.profiles; cohort public.talk_rooms; label text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into me from public.profiles where id = auth.uid();
  if me.department_id is null or me.entry_year is null then
    raise exception '学科と入学年度を登録すると参加できます';
  end if;
  select f.name || ' ' || d.name || '・' || me.entry_year || '年度入学' into label
    from public.departments d join public.faculties f on f.id = d.faculty_id where d.id = me.department_id;

  insert into public.talk_rooms (kind, faculty_id, department_id, entry_year, name)
  values ('cohort', me.faculty_id, me.department_id, me.entry_year, label)
  on conflict (department_id, entry_year) where kind = 'cohort' do nothing;
  select * into cohort from public.talk_rooms where kind = 'cohort' and department_id = me.department_id and entry_year = me.entry_year;

  if not exists (select 1 from public.talk_room_members where room_id = cohort.id and user_id = me.id) then
    insert into public.talk_room_members (room_id, user_id) values (cohort.id, me.id);
    update public.talk_rooms set member_count = member_count + 1 where id = cohort.id;
  end if;
  return jsonb_build_object('cohort_id', cohort.id, 'group_id', cohort.id);
end $$;

-- 自分のルーム一覧：同期ルームだけ
create or replace function public.my_talk_rooms()
returns table (id bigint, kind text, name text, parent_id bigint, member_count integer, last_message_at timestamptz,
               unread bigint, last_body text, last_sender text)
language sql stable security definer set search_path = '' as $$
  select r.id, r.kind, r.name, r.parent_id, r.member_count, r.last_message_at,
         (select count(*) from public.talk_messages t where t.room_id = r.id and t.created_at > m.last_read_at and t.sender_id <> auth.uid()),
         (select left(t.body, 60) from public.talk_messages t where t.room_id = r.id order by t.id desc limit 1),
         (select p.nickname from public.talk_messages t join public.profiles p on p.id = t.sender_id where t.room_id = r.id order by t.id desc limit 1)
  from public.talk_room_members m join public.talk_rooms r on r.id = m.room_id
  where m.user_id = auth.uid() and public.me_active() and r.kind = 'cohort'
  order by r.id;
$$;

revoke all on function public.join_douki(), public.my_talk_rooms() from public, anon;
grant execute on function public.join_douki(), public.my_talk_rooms() to authenticated;
-- アバターだけの抽選と、全身の形が異なるスキン
create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_pool text[];
  v_guarantee text;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select array_agg(s.code) into v_pool from public.shop_items s
   where s.gacha_only and (not coalesce(p_avatar_only, false) or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin'));
  select s.rarity into v_guarantee from public.shop_items s
   where s.code = any(v_pool) and s.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], s.rarity) limit 1;

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.code = any(v_pool) and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

revoke all on function public.pull_gacha(integer, boolean) from public, anon;
grant execute on function public.pull_gacha(integer, boolean) to authenticated;

create or replace function public.pull_gacha(p_count integer)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pull_gacha(p_count, false);
$$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only) values
  ('skin_robot_cube', 'avatar_skin', 'カクカクロボ', 90, 7, 'R', false),
  ('skin_cloud_float', 'avatar_skin', 'もくもく雲', 90, 8, 'R', false),
  ('skin_ghost_cloak', 'avatar_skin', 'ふわふわおばけ', 120, 9, 'SR', false),
  ('skin_penguin_coat', 'avatar_skin', 'ペンギンコート', 140, 10, 'SR', false)
on conflict (code) do nothing;

-- 動物スキンと、アバターガチャ限定のカタログ
alter table public.shop_items add column if not exists avatar_gacha_only boolean not null default false;

create or replace function public.purchase_item(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_points integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found then raise exception 'アイテムが見つかりません'; end if;
  if v_item.gacha_only or v_item.avatar_gacha_only then raise exception 'ガチャ限定のアイテムです'; end if;
  if v_item.price = 0 then raise exception 'このアイテムは無料で使えます'; end if;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'すでに持っています';
  end if;
  if v_points < v_item.price then raise exception 'ポイントが足りません'; end if;
  update public.profiles set points = points - v_item.price where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_item.price, '購入：' || v_item.name);
  insert into public.user_items (user_id, item_code) values (auth.uid(), p_code);
  return v_points - v_item.price;
end $$;

create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_pool text[];
  v_guarantee text;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select array_agg(s.code) into v_pool from public.shop_items s
   where (s.gacha_only or (p_avatar_only is true and s.avatar_gacha_only))
     and (not coalesce(p_avatar_only, false) or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin'));
  select s.rarity into v_guarantee from public.shop_items s
   where s.code = any(v_pool) and s.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], s.rarity) limit 1;

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.code = any(v_pool) and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only) values
  ('skin_animal_rabbit', 'avatar_skin', 'うさぎ', 70, 11, 'N', false, false),
  ('skin_animal_frog', 'avatar_skin', 'カエル', 70, 12, 'N', false, false),
  ('skin_animal_shiba', 'avatar_skin', '柴犬', 90, 13, 'R', false, false),
  ('skin_animal_calico', 'avatar_skin', '三毛猫', 90, 14, 'R', false, false),
  ('skin_animal_koala', 'avatar_skin', 'コアラ', 100, 15, 'R', false, false),
  ('skin_animal_squirrel', 'avatar_skin', 'リス', 100, 16, 'R', false, false),
  ('skin_animal_fox', 'avatar_skin', 'キツネ', 110, 17, 'R', false, false),
  ('skin_animal_panda', 'avatar_skin', 'パンダ', 120, 18, 'SR', false, true),
  ('skin_animal_owl', 'avatar_skin', 'フクロウ', 130, 19, 'SR', false, true),
  ('skin_animal_lion', 'avatar_skin', 'ライオン', 150, 20, 'SSR', false, true)
on conflict (code) do nothing;

-- =====================================================================
-- 23. ポイントの調整（update-2026-12-points-30.sql と同じ内容）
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

-- =====================================================================
-- 24. ガチャのアイテム100個（update-2026-12-items-100.sql と同じ内容。絵は site/js/avatar-extra.js）
-- =====================================================================
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only) values
  ('col_vanilla', 'avatar_color', 'バニラ', 100, 100, 'N', true, false),
  ('col_mocha', 'avatar_color', 'モカ', 100, 101, 'N', true, false),
  ('col_lemon', 'avatar_color', 'レモン', 100, 102, 'N', true, false),
  ('col_matcha', 'avatar_color', 'まっちゃ', 100, 103, 'N', true, false),
  ('col_soda', 'avatar_color', 'ソーダ', 100, 104, 'N', true, false),
  ('col_grape', 'avatar_color', 'ぶどう', 100, 105, 'N', true, false),
  ('col_tomato', 'avatar_color', 'トマト', 100, 106, 'N', true, false),
  ('col_snow', 'avatar_color', 'ゆき', 100, 107, 'N', true, false),
  ('col_charcoal', 'avatar_color', 'すみ', 100, 108, 'N', true, false),
  ('col_coral', 'avatar_color', 'コーラル', 100, 109, 'N', true, false),
  ('col_wasabi', 'avatar_color', 'わさび', 100, 110, 'N', true, false),
  ('col_azuki', 'avatar_color', 'あずき', 100, 111, 'N', true, false),
  ('col_ruby', 'avatar_color', 'ルビー', 200, 112, 'R', true, false),
  ('col_sapphire', 'avatar_color', 'サファイア', 200, 113, 'R', true, false),
  ('col_emerald', 'avatar_color', 'エメラルド', 200, 114, 'R', true, false),
  ('col_amber', 'avatar_color', 'こはく', 200, 115, 'R', true, false),
  ('col_cotton', 'avatar_color', 'わたあめ', 200, 116, 'R', true, false),
  ('col_yuyake', 'avatar_color', 'ゆうやけ', 200, 117, 'R', true, false),
  ('col_mintchoco', 'avatar_color', 'チョコミント', 200, 118, 'R', true, false),
  ('col_mochi', 'avatar_color', 'さくらもち', 200, 119, 'R', true, false),
  ('col_pearl', 'avatar_color', 'しんじゅ', 400, 120, 'SR', true, false),
  ('col_lava', 'avatar_color', 'ようがん', 400, 121, 'SR', true, false),
  ('col_deepsea', 'avatar_color', 'しんかい', 400, 122, 'SR', true, false),
  ('col_platinum', 'avatar_color', 'プラチナ', 800, 123, 'SSR', true, false),
  ('bg_dot_pink', 'avatar_bg', '水玉ピンク', 100, 124, 'N', true, false),
  ('bg_dot_blue', 'avatar_bg', '水玉ブルー', 100, 125, 'N', true, false),
  ('bg_stripe', 'avatar_bg', 'レモンストライプ', 100, 126, 'N', true, false),
  ('bg_check', 'avatar_bg', 'グリーンチェック', 100, 127, 'N', true, false),
  ('bg_mint', 'avatar_bg', 'ミント', 100, 128, 'N', true, false),
  ('bg_lavender', 'avatar_bg', 'ラベンダー', 100, 129, 'N', true, false),
  ('bg_cloudy', 'avatar_bg', 'くもり空', 100, 130, 'N', true, false),
  ('bg_grass', 'avatar_bg', 'そうげん', 100, 131, 'N', true, false),
  ('bg_hearts', 'avatar_bg', 'ハートいっぱい', 200, 132, 'R', true, false),
  ('bg_stars', 'avatar_bg', 'きらきら星', 200, 133, 'R', true, false),
  ('bg_rainbow', 'avatar_bg', 'にじ', 200, 134, 'R', true, false),
  ('bg_snowfall', 'avatar_bg', 'ゆきふる夜', 200, 135, 'R', true, false),
  ('bg_mountain', 'avatar_bg', 'やま', 200, 136, 'R', true, false),
  ('bg_beach', 'avatar_bg', 'ビーチ', 200, 137, 'R', true, false),
  ('bg_board', 'avatar_bg', 'こくばん', 200, 138, 'R', true, false),
  ('bg_citynight', 'avatar_bg', 'よるの街', 400, 139, 'SR', true, false),
  ('bg_fireworks', 'avatar_bg', 'はなび', 400, 140, 'SR', true, false),
  ('bg_xmas', 'avatar_bg', 'クリスマスの夜', 400, 141, 'SR', true, false),
  ('bg_planet', 'avatar_bg', 'うちゅう', 400, 142, 'SR', true, false),
  ('bg_galaxy', 'avatar_bg', 'ぎんが', 800, 143, 'SSR', true, false),
  ('fr_pink', 'avatar_frame', 'ピンク', 100, 144, 'N', true, false),
  ('fr_blue', 'avatar_frame', 'ブルー', 100, 145, 'N', true, false),
  ('fr_green', 'avatar_frame', 'グリーン', 100, 146, 'N', true, false),
  ('fr_purple', 'avatar_frame', 'パープル', 100, 147, 'N', true, false),
  ('fr_orange', 'avatar_frame', 'オレンジ', 100, 148, 'N', true, false),
  ('fr_black', 'avatar_frame', 'ブラック', 100, 149, 'N', true, false),
  ('fr_dashed', 'avatar_frame', 'てんせん', 200, 150, 'R', true, false),
  ('fr_double', 'avatar_frame', 'にじゅう', 200, 151, 'R', true, false),
  ('fr_dots', 'avatar_frame', 'ドット', 200, 152, 'R', true, false),
  ('fr_candy', 'avatar_frame', 'キャンディ', 200, 153, 'R', true, false),
  ('fr_leaf', 'avatar_frame', 'はっぱ', 200, 154, 'R', true, false),
  ('fr_star', 'avatar_frame', 'ほしかざり', 400, 155, 'SR', true, false),
  ('fr_heart', 'avatar_frame', 'ハートかざり', 400, 156, 'SR', true, false),
  ('fr_ice', 'avatar_frame', 'こおり', 400, 157, 'SR', true, false),
  ('fr_flame', 'avatar_frame', 'ほのお', 800, 158, 'SSR', true, false),
  ('fr_aurora', 'avatar_frame', 'オーロラ', 800, 159, 'SSR', true, false),
  ('out_beanie_red', 'avatar_outfit', 'ニット帽（赤）', 100, 160, 'N', true, false),
  ('out_beanie_navy', 'avatar_outfit', 'ニット帽（紺）', 100, 161, 'N', true, false),
  ('out_cap_blue', 'avatar_outfit', 'キャップ（青）', 100, 162, 'N', true, false),
  ('out_cap_black', 'avatar_outfit', 'キャップ（黒）', 100, 163, 'N', true, false),
  ('out_hairband', 'avatar_outfit', 'ヘアバンド', 100, 164, 'N', true, false),
  ('out_round_glasses', 'avatar_outfit', 'まるメガネ', 100, 165, 'N', true, false),
  ('out_starpin', 'avatar_outfit', '星のヘアピン', 100, 166, 'N', true, false),
  ('out_leaf', 'avatar_outfit', 'あたまのはっぱ', 100, 167, 'N', true, false),
  ('out_bandaid', 'avatar_outfit', 'ばんそうこう', 100, 168, 'N', true, false),
  ('out_mustache', 'avatar_outfit', 'おひげ', 100, 169, 'N', true, false),
  ('out_beret', 'avatar_outfit', 'ベレー帽', 200, 170, 'R', true, false),
  ('out_strawhat', 'avatar_outfit', 'むぎわら帽子', 200, 171, 'R', true, false),
  ('out_bunny_ears', 'avatar_outfit', 'うさみみ', 200, 172, 'R', true, false),
  ('out_dog_ears', 'avatar_outfit', 'いぬみみ', 200, 173, 'R', true, false),
  ('out_bear_ears', 'avatar_outfit', 'くまみみ', 200, 174, 'R', true, false),
  ('out_heart_glasses', 'avatar_outfit', 'ハートメガネ', 200, 175, 'R', true, false),
  ('out_star_glasses', 'avatar_outfit', '星メガネ', 200, 176, 'R', true, false),
  ('out_earmuffs', 'avatar_outfit', 'イヤーマフ', 200, 177, 'R', true, false),
  ('out_bowtie', 'avatar_outfit', 'ちょうネクタイ', 200, 178, 'R', true, false),
  ('out_scarf', 'avatar_outfit', 'マフラー', 200, 179, 'R', true, false),
  ('out_santa', 'avatar_outfit', 'サンタ帽', 400, 180, 'SR', true, false),
  ('out_tophat', 'avatar_outfit', 'シルクハット', 400, 181, 'SR', true, false),
  ('out_chef', 'avatar_outfit', 'コック帽', 400, 182, 'SR', true, false),
  ('out_fox_ears', 'avatar_outfit', 'きつねみみ', 400, 183, 'SR', true, false),
  ('out_monocle', 'avatar_outfit', 'モノクル', 400, 184, 'SR', true, false),
  ('out_tiara', 'avatar_outfit', 'ティアラ', 400, 185, 'SR', true, false),
  ('out_rep_cap', 'avatar_outfit', 'レペゼンキャップ', 800, 186, 'SSR', true, false),
  ('out_wings', 'avatar_outfit', '天使のはね', 800, 187, 'SSR', true, false),
  ('skin_snowman', 'avatar_skin', 'ゆきだるま', 150, 188, 'R', false, true),
  ('skin_strawberry', 'avatar_skin', 'いちご', 150, 189, 'R', false, true),
  ('skin_melonsoda', 'avatar_skin', 'メロンソーダ', 150, 190, 'R', false, true),
  ('skin_pumpkin', 'avatar_skin', 'かぼちゃ', 150, 191, 'R', false, true),
  ('skin_santa', 'avatar_skin', 'サンタさん', 150, 192, 'SR', false, true),
  ('skin_reindeer', 'avatar_skin', 'トナカイ', 150, 193, 'SR', false, true),
  ('skin_ninja', 'avatar_skin', 'にんじゃ', 150, 194, 'SR', false, true),
  ('skin_astronaut', 'avatar_skin', 'うちゅうひこうし', 150, 195, 'SR', false, true),
  ('skin_yozakura', 'avatar_skin', 'よざくら', 150, 196, 'SR', false, true),
  ('skin_rep_usagi', 'avatar_skin', 'レペゼンうさぎ', 150, 197, 'SSR', false, true),
  ('skin_king', 'avatar_skin', 'おうさま', 150, 198, 'SSR', false, true),
  ('skin_phoenix', 'avatar_skin', 'ほうおう', 150, 199, 'SSR', false, true)
on conflict (code) do nothing;

-- =====================================================================
-- 25. 投稿のタイトルをなくす（update-2026-12-no-title.sql と同じ内容）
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

-- ガチャで当たる投稿の文字。従来の呼び出しは従来の景品だけを対象にする。
create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean, p_include_text_rewards boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_pool text[];
  v_guarantee text;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select array_agg(s.code) into v_pool from public.shop_items s
   where (s.gacha_only or (p_avatar_only is true and s.avatar_gacha_only))
     and (not coalesce(p_avatar_only, false)
          or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin')
          or (p_include_text_rewards is true and s.category = 'text_style' and s.avatar_gacha_only));
  select s.rarity into v_guarantee from public.shop_items s
   where s.code = any(v_pool) and s.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], s.rarity) limit 1;

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.code = any(v_pool) and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

revoke all on function public.pull_gacha(integer, boolean, boolean) from public, anon;
grant execute on function public.pull_gacha(integer, boolean, boolean) to authenticated;

create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pull_gacha(p_count, p_avatar_only, false);
$$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only) values
  ('ts_arcade',    'text_style', 'レトロドット', 150, 20, 'R',   false, true),
  ('ts_manga',     'text_style', 'マンガ筆文字', 150, 21, 'SR',  false, true),
  ('ts_neon',      'text_style', 'ネオンサイン', 150, 22, 'SR',  false, true),
  ('ts_gold_leaf', 'text_style', '金箔レペゼン', 150, 23, 'SSR', false, true)
on conflict (code) do nothing;

-- =====================================================================
-- 26. 投稿を目立たせる（update-2026-12-boost.sql と同じ内容）
-- =====================================================================
alter table public.threads add column if not exists boosted_until timestamptz;
create index if not exists threads_boosted_idx on public.threads (board_id, boosted_until) where boosted_until is not null;

create or replace function public.boost_cost() returns integer language sql immutable set search_path = '' as $$ select 50 $$;
create or replace function public.boost_slots() returns integer language sql immutable set search_path = '' as $$ select 3 $$;

create or replace function public.boost_thread(p_thread bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare t public.threads; v_points integer; v_until timestamptz := now() + interval '24 hours';
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select points into v_points from public.profiles where id = auth.uid() for update;   -- 同時に押しても二重に減らない
  select * into t from public.threads where id = p_thread for update;
  if not found then raise exception '投稿が見つかりません'; end if;
  if t.author_id <> auth.uid() then raise exception '目立たせられるのは自分の投稿だけです'; end if;
  if t.boosted_until > now() then raise exception 'この投稿はもう目立たせ中です'; end if;
  if exists (select 1 from public.threads where author_id = auth.uid() and boosted_until > now()) then
    raise exception '目立たせられるのは1人1件までです（いまの投稿が終わったらまた使えます）';
  end if;
  perform pg_advisory_xact_lock(hashtext('boost:' || t.board_id));   -- 枠の数え間違いを防ぐ
  if (select count(*) from public.threads where board_id = t.board_id and boosted_until > now()) >= public.boost_slots() then
    raise exception 'この掲示板の目立たせ枠（%件）がいっぱいです。少し時間をおいてください', public.boost_slots();
  end if;
  if v_points < public.boost_cost() then raise exception 'ポイントが足りません（%pt 必要です）', public.boost_cost(); end if;
  update public.profiles set points = points - public.boost_cost() where id = auth.uid();
  insert into public.point_events (user_id, amount, reason, ref)
    values (auth.uid(), -public.boost_cost(), '投稿を目立たせる', 'boost:' || t.id || ':' || (extract(epoch from clock_timestamp()) * 1000000)::bigint);
  update public.threads set boosted_until = v_until where id = t.id;
  return jsonb_build_object('boosted_until', v_until, 'points', v_points - public.boost_cost());
end $$;

create or replace function public.boost_status(p_board bigint)
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'used', (select count(*) from public.threads where board_id = p_board and boosted_until > now()),
    'slots', public.boost_slots(), 'cost', public.boost_cost(),
    'mine', (select id from public.threads where author_id = auth.uid() and boosted_until > now() limit 1))
  where public.me_active() and public.can_read_board(p_board)
$$;

revoke all on function public.boost_thread(bigint), public.boost_status(bigint) from public, anon;
grant execute on function public.boost_thread(bigint), public.boost_status(bigint) to authenticated;

-- =====================================================================
-- 27. 運営からのお知らせ（update-2026-12-announcements.sql と同じ内容）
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

-- =====================================================================
-- 28. お知らせの写真（update-2026-12-notice-images.sql と同じ内容）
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

-- =====================================================================
-- 29. スレッドを立ててもポイントなし（update-2026-12-no-thread-points.sql と同じ内容）
-- =====================================================================
create or replace function public.after_thread_insert()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  return new;   -- 以前はここで 5pt あげていた
end $$;

-- =====================================================================
-- 30. ログインボーナス（update-2026-12-login-bonus.sql と同じ内容）
-- =====================================================================
create or replace function public.login_bonus_for(p_streak integer)
returns integer language sql immutable set search_path = '' as $$
  select least(10 + (greatest(p_streak, 1) - 1) * 2, 30) + case when p_streak % 7 = 0 then 20 else 0 end
$$;

-- =====================================================================
-- 31. ログインボーナス30pt上限・1日の上限50pt（update-2026-12-login-bonus.sql と同じ内容）
-- =====================================================================
create or replace function public.login_bonus_for(p_streak integer)
returns integer language sql immutable set search_path = '' as $$
  select least(10 + (greatest(p_streak, 1) - 1) * 2, 30)
$$;

create or replace function public.daily_point_cap()
returns integer language sql immutable set search_path = '' as $$ select 50 $$;
create or replace function public.daily_chat_point_cap()
returns integer language sql immutable set search_path = '' as $$ select 50 $$;

-- =====================================================================
-- 32. 投稿の写真（update-2026-12-post-images.sql と同じ内容）
-- =====================================================================
alter table public.threads add column if not exists image_path text;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'threads_image_path_check') then
    alter table public.threads add constraint threads_image_path_check
      check (image_path is null or image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$');
  end if;
end $$;
grant insert (image_path) on public.threads to authenticated;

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

-- =====================================================================
-- 33. 写真だけの投稿・返信／返信の写真（update-2026-12-photo-only.sql と同じ内容）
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

-- キャラガチャ用の景品。既存の景品と所持データはそのまま使える。
alter table public.shop_items add column if not exists character_gacha boolean not null default false;
alter table public.shop_items drop constraint if exists shop_items_category_check;
alter table public.shop_items add constraint shop_items_category_check check (category in (
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style',
  'furniture', 'wall', 'floor', 'character_skin'));

create or replace function public.equip_item(p_category text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_eq jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_category is null or p_category not in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style') then
    raise exception '不正なカテゴリです';
  end if;
  if p_code is null then
    update public.profiles set equipped = equipped - p_category where id = auth.uid() returning equipped into v_eq;
    return v_eq;
  end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found or not (v_item.category = p_category
       or (p_category = 'avatar_skin' and v_item.category = 'character_skin' and v_item.character_gacha)) then
    raise exception 'アイテムが見つかりません';
  end if;
  if v_item.price > 0 and not exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'まだ持っていないアイテムです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, array[p_category], to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean, p_include_text_rewards boolean, p_character_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_pool text[];
  v_guarantee text;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select array_agg(s.code) into v_pool from public.shop_items s
   where case when p_character_only is true
     then s.character_gacha and s.category = 'character_skin'
     else not s.character_gacha
       and (s.gacha_only or (p_avatar_only is true and s.avatar_gacha_only))
       and (not coalesce(p_avatar_only, false)
            or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin')
            or (p_include_text_rewards is true and s.category = 'text_style' and s.avatar_gacha_only))
     end;
  select s.rarity into v_guarantee from public.shop_items s
   where s.code = any(v_pool) and s.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], s.rarity) limit 1;

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.code = any(v_pool) and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

revoke all on function public.pull_gacha(integer, boolean, boolean, boolean) from public, anon, authenticated;

create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean, p_include_text_rewards boolean)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pull_gacha(p_count, p_avatar_only, p_include_text_rewards, false);
$$;

create or replace function public.pull_character_gacha(p_count integer)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pull_gacha(p_count, true, false, true);
$$;

revoke all on function public.pull_character_gacha(integer) from public, anon;
grant execute on function public.pull_character_gacha(integer) to authenticated;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('character_calico', 'character_skin', '三毛猫', 150, 400, 'N', false, true, true),
  ('character_shiba', 'character_skin', '柴犬', 150, 401, 'N', false, true, true),
  ('character_sparrow', 'character_skin', 'スズメ', 150, 402, 'N', false, true, true),
  ('character_onigiri', 'character_skin', 'おにぎり', 150, 403, 'N', false, true, true),
  ('character_red-panda', 'character_skin', 'レッサーパンダ', 150, 404, 'R', false, true, true),
  ('character_capybara', 'character_skin', 'カピバラ', 150, 405, 'R', false, true, true),
  ('character_king-penguin', 'character_skin', 'オウサマペンギン', 150, 406, 'R', false, true, true),
  ('character_pudding', 'character_skin', 'プリン', 150, 407, 'R', false, true, true),
  ('character_shoebill', 'character_skin', 'ハシビロコウ', 150, 408, 'SR', false, true, true),
  ('character_fennec', 'character_skin', 'フェネック', 150, 409, 'SR', false, true, true),
  ('character_axolotl', 'character_skin', 'ウーパールーパー', 150, 410, 'SR', false, true, true),
  ('character_dumbo-octopus', 'character_skin', 'メンダコ', 150, 411, 'SR', false, true, true),
  ('character_pangolin', 'character_skin', 'センザンコウ', 150, 412, 'SSR', false, true, true),
  ('character_leafy-seadragon', 'character_skin', 'リーフィーシードラゴン', 150, 413, 'SSR', false, true, true),
  ('character_saiga', 'character_skin', 'サイガ', 150, 414, 'SSR', false, true, true),
  ('character_aye-aye', 'character_skin', 'アイアイ', 150, 415, 'SSR', false, true, true)
on conflict (code) do update set category = excluded.category
where shop_items.character_gacha;

-- キャラガチャに「着ぐるみペゼまる」9種類を追加（行の追加だけ。既存の景品と所持データはそのまま）
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('character_peze-panda', 'character_skin', 'ペゼまる（パンダ）', 150, 416, 'N', false, true, true),
  ('character_peze-caramel', 'character_skin', 'ペゼまる（プリン）', 150, 417, 'N', false, true, true),
  ('character_peze-clownfish', 'character_skin', 'ペゼまる（カクレクマノミ）', 150, 418, 'R', false, true, true),
  ('character_peze-knight', 'character_skin', 'ペゼまる（騎士）', 150, 419, 'R', false, true, true),
  ('character_peze-wizard', 'character_skin', 'ペゼまる（星の魔法使い）', 150, 420, 'SR', false, true, true),
  ('character_peze-centaur', 'character_skin', 'ペゼまる（ケンタウロス）', 150, 421, 'SR', false, true, true),
  ('character_peze-ninetail', 'character_skin', 'ペゼまる（九尾のきつね）', 150, 422, 'SR', false, true, true),
  ('character_peze-dragon', 'character_skin', 'ペゼまる（ドラゴン）', 150, 423, 'SSR', false, true, true),
  ('character_peze-phoenix', 'character_skin', 'ペゼまる（鳳凰）', 150, 424, 'SSR', false, true, true)
on conflict (code) do nothing;

-- 着ぐるみペゼまる 第2弾（16種類・ガチャ）と、投稿の文字（14種類・ショップ）を追加
-- 書体は text_font という新しい種類にする（まだ対応していない本番の画面には出さず、買っても変わらない事故を防ぐ）。つける場所は text_style と同じ
alter table public.shop_items drop constraint if exists shop_items_category_check;
alter table public.shop_items add constraint shop_items_category_check check (category in (
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style',
  'furniture', 'wall', 'floor', 'character_skin', 'text_font'));

create or replace function public.equip_item(p_category text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_eq jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_category is null or p_category not in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style') then
    raise exception '不正なカテゴリです';
  end if;
  if p_code is null then
    update public.profiles set equipped = equipped - p_category where id = auth.uid() returning equipped into v_eq;
    return v_eq;
  end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found or not (v_item.category = p_category
       or (p_category = 'avatar_skin' and v_item.category = 'character_skin' and v_item.character_gacha)
       or (p_category = 'text_style' and v_item.category = 'text_font')) then
    raise exception 'アイテムが見つかりません';
  end if;
  if v_item.price > 0 and not exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'まだ持っていないアイテムです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, array[p_category], to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('character_peze-momotaro', 'character_skin', 'ペゼまる（桃太郎）', 150, 425, 'N', false, true, true),
  ('character_peze-redhood', 'character_skin', 'ペゼまる（赤ずきん）', 150, 426, 'N', false, true, true),
  ('character_peze-santa', 'character_skin', 'ペゼまる（サンタクロース）', 150, 427, 'N', false, true, true),
  ('character_peze-ninja', 'character_skin', 'ペゼまる（忍者）', 150, 428, 'N', false, true, true),
  ('character_peze-pirate', 'character_skin', 'ペゼまる（海賊）', 150, 429, 'R', false, true, true),
  ('character_peze-vampire', 'character_skin', 'ペゼまる（吸血鬼）', 150, 430, 'R', false, true, true),
  ('character_peze-astronaut', 'character_skin', 'ペゼまる（宇宙飛行士）', 150, 431, 'R', false, true, true),
  ('character_peze-kappa', 'character_skin', 'ペゼまる（河童）', 150, 432, 'R', false, true, true),
  ('character_peze-mermaid', 'character_skin', 'ペゼまる（人魚）', 150, 433, 'SR', false, true, true),
  ('character_peze-kaguya', 'character_skin', 'ペゼまる（かぐや姫）', 150, 434, 'SR', false, true, true),
  ('character_peze-tengu', 'character_skin', 'ペゼまる（天狗）', 150, 435, 'SR', false, true, true),
  ('character_peze-pharaoh', 'character_skin', 'ペゼまる（ファラオ）', 150, 436, 'SR', false, true, true),
  ('character_peze-unicorn', 'character_skin', 'ペゼまる（ユニコーン）', 150, 437, 'SSR', false, true, true),
  ('character_peze-haniwa', 'character_skin', 'ペゼまる（はにわ）', 150, 438, 'SSR', false, true, true),
  ('character_peze-amabie', 'character_skin', 'ペゼまる（アマビエ）', 150, 439, 'SSR', false, true, true),
  ('character_peze-isopod', 'character_skin', 'ペゼまる（グソクムシ）', 150, 440, 'SSR', false, true, true)
on conflict (code) do nothing;

insert into public.shop_items (code, category, name, price, sort) values
  ('ts_round', 'text_font', 'まるもじ', 80, 30),
  ('ts_pen', 'text_font', 'ペン習字', 80, 31),
  ('ts_marker', 'text_font', 'マーカー手書き', 100, 32),
  ('ts_pop', 'text_font', 'ポップ体', 100, 33),
  ('ts_novel', 'text_font', '文豪みんちょう', 120, 34),
  ('ts_fude', 'text_font', '毛筆', 150, 35),
  ('ts_cafe', 'text_font', '純喫茶', 150, 36),
  ('ts_diary', 'text_font', 'ゆるかわ日記', 150, 37),
  ('ts_shout', 'text_font', 'さけび', 180, 38),
  ('ts_antique', 'text_font', '古書', 180, 39),
  ('ts_wabi', 'text_font', 'かすれ活字', 200, 40),
  ('ts_stick', 'text_font', 'カクカク棒文字', 200, 41),
  ('ts_rail', 'text_font', '線路もじ', 250, 42),
  ('ts_solid', 'text_font', '立体もじ', 250, 43)
on conflict (code) do nothing;

-- 投稿の文字（21種類）と名前の飾り（14種類）をガチャの景品に追加。前からあるガチャ限定の文字4種類も、また出るようにする
-- 名前の飾りは name_deco という新しい種類にする（まだ対応していない本番の画面には出さない）。つける場所は name_style と同じ
alter table public.shop_items drop constraint if exists shop_items_category_check;
alter table public.shop_items add constraint shop_items_category_check check (category in (
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style',
  'furniture', 'wall', 'floor', 'character_skin', 'text_font', 'name_deco'));

create or replace function public.equip_item(p_category text, p_code text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_item public.shop_items; v_eq jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_category is null or p_category not in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style') then
    raise exception '不正なカテゴリです';
  end if;
  if p_code is null then
    update public.profiles set equipped = equipped - p_category where id = auth.uid() returning equipped into v_eq;
    return v_eq;
  end if;
  select * into v_item from public.shop_items where code = p_code;
  if not found or not (v_item.category = p_category
       or (p_category = 'avatar_skin' and v_item.category = 'character_skin' and v_item.character_gacha)
       or (p_category = 'text_style' and v_item.category = 'text_font')
       or (p_category = 'name_style' and v_item.category = 'name_deco')) then
    raise exception 'アイテムが見つかりません';
  end if;
  if v_item.price > 0 and not exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'まだ持っていないアイテムです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, array[p_category], to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('ts_milk', 'text_font', 'やわらか丸', 150, 50, 'N', false, true, true),
  ('ts_kiwi', 'text_font', '絵本', 150, 51, 'N', false, true, true),
  ('ts_yomogi', 'text_font', 'ノートの走り書き', 150, 52, 'N', false, true, true),
  ('ts_letter', 'text_font', '細ペンの手紙', 150, 53, 'R', false, true, true),
  ('ts_doll', 'text_font', 'ひな人形', 150, 54, 'R', false, true, true),
  ('ts_haru', 'text_font', '春の海', 150, 55, 'R', false, true, true),
  ('ts_tokumin', 'text_font', '老舗のれん', 150, 56, 'R', false, true, true),
  ('ts_rock', 'text_font', 'ロック', 150, 57, 'SR', false, true, true),
  ('ts_film', 'text_font', '映画字幕', 150, 58, 'SR', false, true, true),
  ('ts_mai', 'text_font', '巻物', 150, 59, 'SR', false, true, true),
  ('ts_ink', 'text_font', 'にじみ活字', 150, 60, 'SR', false, true, true),
  ('ts_wide', 'text_font', 'ゆったり', 150, 61, 'N', false, true, true),
  ('ts_whisper', 'text_font', 'ひそひそ声', 150, 62, 'N', false, true, true),
  ('ts_hl_yellow', 'text_font', '蛍光ペン（黄）', 150, 63, 'N', false, true, true),
  ('ts_hl_pink', 'text_font', '蛍光ペン（ピンク）', 150, 64, 'N', false, true, true),
  ('ts_hl_mint', 'text_font', '蛍光ペン（ミント）', 150, 65, 'N', false, true, true),
  ('ts_note', 'text_font', 'ノートの罫線', 150, 66, 'N', false, true, true),
  ('ts_wave', 'text_font', 'なみなみ下線', 150, 67, 'R', false, true, true),
  ('ts_dots', 'text_font', '強調の点々', 150, 68, 'R', false, true, true),
  ('ts_shift', 'text_font', '二色ずれ印刷', 150, 69, 'SR', false, true, true),
  ('ts_outline', 'text_font', 'ふちどり', 150, 70, 'SR', false, true, true),
  ('ns_hl', 'name_deco', '蛍光ペンの名前', 150, 10, 'N', false, true, true),
  ('ns_wave', 'name_deco', 'なみなみの名前', 150, 11, 'N', false, true, true),
  ('ns_leaf', 'name_deco', 'わかば色', 150, 12, 'N', false, true, true),
  ('ns_ocean', 'name_deco', '海の色', 150, 13, 'R', false, true, true),
  ('ns_grape', 'name_deco', 'ぶどう色', 150, 14, 'R', false, true, true),
  ('ns_sunset', 'name_deco', '夕焼け色', 150, 15, 'R', false, true, true),
  ('ns_silver', 'name_deco', 'ぎんいろの名前', 150, 16, 'R', false, true, true),
  ('ns_shift', 'name_deco', '二色ずれの名前', 150, 17, 'SR', false, true, true),
  ('ns_star', 'name_deco', '星つき', 150, 18, 'SR', false, true, true),
  ('ns_sakura', 'name_deco', '桜つき', 150, 19, 'SR', false, true, true),
  ('ns_outline', 'name_deco', 'ふちどりの名前', 150, 20, 'SR', false, true, true),
  ('ns_hanko', 'name_deco', 'はんこ', 150, 21, 'SR', false, true, true),
  ('ns_label', 'name_deco', 'ラベルシール', 150, 22, 'SR', false, true, true),
  ('ns_board', 'name_deco', '電光掲示板', 150, 23, 'SSR', false, true, true)
on conflict (code) do nothing;

update public.shop_items set character_gacha = true where code in ('ts_arcade', 'ts_manga', 'ts_neon', 'ts_gold_leaf');

-- 今のガチャは、キャラだけでなく character_gacha の印がついた景品すべてから出る
create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean, p_include_text_rewards boolean, p_character_only boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_code text;
  v_dup boolean;
  v_pool text[];
  v_guarantee text;
  v_has_rare boolean := false;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = auth.uid() and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, 'ガチャ（' || p_count || '回）');

  select array_agg(s.code) into v_pool from public.shop_items s
   where case when p_character_only is true
     then s.character_gacha
     else not s.character_gacha
       and (s.gacha_only or (p_avatar_only is true and s.avatar_gacha_only))
       and (not coalesce(p_avatar_only, false)
            or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin')
            or (p_include_text_rewards is true and s.category = 'text_style' and s.avatar_gacha_only))
     end;
  select s.rarity into v_guarantee from public.shop_items s
   where s.code = any(v_pool) and s.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], s.rarity) limit 1;

  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity);
  if v_total is null then raise exception 'ガチャの準備ができていません'; end if;

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.shop_items s where s.code = any(v_pool) and s.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    select s.code into v_code from public.shop_items s
     where s.code = any(v_pool) and s.rarity = v_rarity order by random() limit 1;

    insert into public.user_items (user_id, item_code) values (auth.uid(), v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (auth.uid(), v_code, v_rarity, v_dup);
    v_res := v_res || jsonb_build_array(jsonb_build_object('code', v_code, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(auth.uid());
  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

-- ガチャに生き物のキャラ12種類を追加（行の追加だけ）
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('character_hamster', 'character_skin', 'ハムスター', 150, 441, 'N', false, true, true),
  ('character_chick', 'character_skin', 'ひよこ', 150, 442, 'N', false, true, true),
  ('character_tree-frog', 'character_skin', 'アマガエル', 150, 443, 'N', false, true, true),
  ('character_hedgehog', 'character_skin', 'ハリネズミ', 150, 444, 'R', false, true, true),
  ('character_owl', 'character_skin', 'コノハズク', 150, 445, 'R', false, true, true),
  ('character_seal', 'character_skin', 'ゴマフアザラシ', 150, 446, 'R', false, true, true),
  ('character_clione', 'character_skin', 'クリオネ', 150, 447, 'SR', false, true, true),
  ('character_sunfish', 'character_skin', 'マンボウ', 150, 448, 'SR', false, true, true),
  ('character_chameleon', 'character_skin', 'カメレオン', 150, 449, 'SR', false, true, true),
  ('character_whale-shark', 'character_skin', 'ジンベエザメ', 150, 450, 'SSR', false, true, true),
  ('character_platypus', 'character_skin', 'カモノハシ', 150, 451, 'SSR', false, true, true),
  ('character_morpho', 'character_skin', 'モルフォチョウ', 150, 452, 'SSR', false, true, true)
on conflict (code) do nothing;

-- =====================================================================
-- 34. 大学裏技ガチャ（update-2026-12-tips.sql と同じ内容）
-- =====================================================================

-- 裏技カード
create table if not exists public.tips (
  id          bigint generated always as identity primary key,
  title       text not null check (char_length(title) between 2 and 40),
  body        text not null check (char_length(body) between 5 and 400),
  category    text not null default 'その他'
              check (category in ('勉強', 'お金・おトク', 'ごはん', 'キャンパス', '就活・バイト', '生活', 'その他')),
  rarity      text check (rarity in ('N', 'R', 'SR', 'SSR')),
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  author_id   uuid references public.profiles(id) on delete set null,
  created_at  timestamptz not null default now(),
  reviewed_at timestamptz,
  check (status <> 'approved' or rarity is not null)
);
create index if not exists tips_status_rarity on public.tips (status, rarity);
create index if not exists tips_author on public.tips (author_id);

-- 持っている裏技
create table if not exists public.user_tips (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  tip_id     bigint not null references public.tips(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, tip_id)
);
create index if not exists user_tips_tip on public.user_tips (tip_id);

-- 「情報が古いかも」の報告（1人1回）
create table if not exists public.tip_flags (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  tip_id     bigint not null references public.tips(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, tip_id)
);

alter table public.tips      enable row level security;
alter table public.user_tips enable row level security;
alter table public.tip_flags enable row level security;

-- 読めるのは：自分が持っている（承認済みの）裏技／自分が投稿した裏技／管理者は全部
drop policy if exists tips_select on public.tips;
create policy tips_select on public.tips for select to authenticated using (
  author_id = auth.uid()
  or public.is_admin()
  or (status = 'approved' and exists (select 1 from public.user_tips u where u.tip_id = tips.id and u.user_id = auth.uid()))
);
drop policy if exists user_tips_select on public.user_tips;
create policy user_tips_select on public.user_tips for select to authenticated using (user_id = auth.uid());
drop policy if exists tip_flags_select on public.tip_flags;
create policy tip_flags_select on public.tip_flags for select to authenticated using (user_id = auth.uid() or public.is_admin());

-- 画面からの書きこみは不可（すべて下の関数で行う）
revoke all on public.tips, public.user_tips, public.tip_flags from anon, authenticated;
grant select on public.tips, public.user_tips, public.tip_flags to authenticated;

-- ---------------------------------------------------------------------
-- 図鑑の数（レア度ごとの全体数と、自分が持っている数）
create or replace function public.tip_catalog()
returns table (rarity text, total integer, owned integer)
language sql stable security definer set search_path = '' as $$
  select r.rarity,
         (select count(*)::int from public.tips t where t.status = 'approved' and t.rarity = r.rarity),
         (select count(*)::int from public.user_tips u join public.tips t on t.id = u.tip_id
           where u.user_id = auth.uid() and t.status = 'approved' and t.rarity = r.rarity)
    from (values ('N'), ('R'), ('SR'), ('SSR')) as r(rarity)
   where public.me_active();
$$;

-- 裏技を投稿（運営が確認してから図鑑に入る。1日5件まで）
create or replace function public.submit_tip(p_title text, p_body text, p_category text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_title text := btrim(coalesce(p_title, ''));
  v_body  text := btrim(coalesce(p_body, ''));
  v_msg   text;
  v_id    bigint;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if char_length(v_title) < 2 or char_length(v_title) > 40 then raise exception 'タイトルは2〜40文字にしてください'; end if;
  if char_length(v_body) < 5 or char_length(v_body) > 400 then raise exception '内容は5〜400文字にしてください'; end if;
  v_msg := coalesce(public.ng_check(v_title, true), public.ng_check(v_body, true));
  if v_msg is not null then raise exception '%', v_msg; end if;
  if (select count(*) from public.tips where author_id = auth.uid() and created_at >= public.today_start_jst()) >= 5 then
    raise exception '裏技の投稿は1日5件までです';
  end if;
  insert into public.tips (title, body, category, author_id)
  values (v_title, v_body, coalesce(nullif(p_category, ''), 'その他'), auth.uid())
  returning id into v_id;
  return v_id;
end $$;

-- 運営の審査（承認＝レア度を決めて図鑑へ／却下）。初めて承認されたら投稿者に30pt
create or replace function public.review_tip(p_id bigint, p_approve boolean, p_rarity text,
                                             p_title text default null, p_body text default null, p_category text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  t public.tips;
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  select * into t from public.tips where id = p_id for update;
  if not found then raise exception '裏技が見つかりません'; end if;
  if p_approve and (p_rarity is null or p_rarity not in ('N', 'R', 'SR', 'SSR')) then raise exception 'レア度を選んでください'; end if;
  update public.tips set
    status      = case when p_approve then 'approved' else 'rejected' end,
    rarity      = case when p_approve then p_rarity else rarity end,
    title       = coalesce(nullif(btrim(p_title), ''), title),
    body        = coalesce(nullif(btrim(p_body), ''), body),
    category    = coalesce(nullif(p_category, ''), category),
    reviewed_at = now()
  where id = p_id;
  if p_approve and t.author_id is not null then
    -- 投稿した人は、その裏技を最初から持っている
    insert into public.user_tips (user_id, tip_id) values (t.author_id, p_id) on conflict do nothing;
    perform public.grant_bonus_points(t.author_id, 30, '裏技が採用されました', 'tip:' || p_id);
  end if;
end $$;

-- 運営が直接追加（承認済みで入る。ポイントは出ない）
create or replace function public.admin_add_tip(p_title text, p_body text, p_category text, p_rarity text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare v_id bigint;
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  insert into public.tips (title, body, category, rarity, status, reviewed_at)
  values (btrim(p_title), btrim(p_body), coalesce(nullif(p_category, ''), 'その他'), p_rarity, 'approved', now())
  returning id into v_id;
  return v_id;
end $$;

-- 「情報が古いかも」報告（持っている人だけ）
create or replace function public.flag_tip(p_id bigint)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if not exists (select 1 from public.user_tips where user_id = auth.uid() and tip_id = p_id) then
    raise exception '持っている裏技だけ報告できます';
  end if;
  insert into public.tip_flags (user_id, tip_id) values (auth.uid(), p_id) on conflict do nothing;
end $$;

-- 裏技ガチャ（1回20pt／10回180pt・10回はR以上1つ確定・かぶりは5pt返却）
create or replace function public.pull_tip_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_cost integer;
  v_points integer;
  v_total numeric;
  v_roll numeric;
  v_acc numeric;
  v_rarity text;
  v_guarantee text;
  v_has_rare boolean := false;
  v_id bigint;
  v_dup boolean;
  v_res jsonb := '[]'::jsonb;
  r record;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  if not exists (select 1 from public.tips where status = 'approved') then raise exception '裏技ガチャの準備ができていません'; end if;
  v_cost := case when p_count = 1 then 20 else 180 end;
  select points into v_points from public.profiles where id = auth.uid() for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.point_events where user_id = auth.uid() and reason like '裏技ガチャ（%回）'
       and created_at > now() - interval '1 minute') >= 20 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  update public.profiles set points = points - v_cost where id = auth.uid();
  insert into public.point_events (user_id, amount, reason) values (auth.uid(), -v_cost, '裏技ガチャ（' || p_count || '回）');

  select t.rarity into v_guarantee from public.tips t
   where t.status = 'approved' and t.rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], t.rarity) limit 1;
  select sum(g.weight) into v_total from public.gacha_rarity g
   where exists (select 1 from public.tips t where t.status = 'approved' and t.rarity = g.rarity);

  for i in 1 .. p_count loop
    v_roll := random() * v_total;
    v_acc := 0;
    v_rarity := null;
    for r in select g.rarity, g.weight from public.gacha_rarity g
              where exists (select 1 from public.tips t where t.status = 'approved' and t.rarity = g.rarity)
              order by g.weight desc loop
      v_acc := v_acc + r.weight;
      if v_roll < v_acc then v_rarity := r.rarity; exit; end if;
    end loop;
    if v_rarity is null then
      select g.rarity into v_rarity from public.gacha_rarity g
       where exists (select 1 from public.tips t where t.status = 'approved' and t.rarity = g.rarity)
       order by g.weight asc limit 1;
    end if;
    if p_count = 10 and i = 10 and not v_has_rare and v_rarity = 'N' then v_rarity := coalesce(v_guarantee, v_rarity); end if;
    if v_rarity <> 'N' then v_has_rare := true; end if;

    -- まだ持っていない裏技を少し出やすくする（同じレア度の中で、未所持を優先して半分の確率で選ぶ）
    select t.id into v_id from public.tips t
     where t.status = 'approved' and t.rarity = v_rarity
     order by (case when random() < 0.5 and not exists (select 1 from public.user_tips u where u.user_id = auth.uid() and u.tip_id = t.id) then 0 else 1 end), random()
     limit 1;

    insert into public.user_tips (user_id, tip_id) values (auth.uid(), v_id) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 5 where id = auth.uid();
      insert into public.point_events (user_id, amount, reason, bonus) values (auth.uid(), 5, '裏技ガチャ（かぶり）', true);
    end if;
    v_res := v_res || (select jsonb_build_array(jsonb_build_object(
      'id', t.id, 'rarity', t.rarity, 'title', t.title, 'body', t.body, 'category', t.category, 'dup', v_dup))
      from public.tips t where t.id = v_id);
  end loop;

  return jsonb_build_object('items', v_res, 'points', (select points from public.profiles where id = auth.uid()));
end $$;

revoke execute on function public.tip_catalog(), public.submit_tip(text, text, text),
  public.review_tip(bigint, boolean, text, text, text, text), public.admin_add_tip(text, text, text, text),
  public.flag_tip(bigint), public.pull_tip_gacha(integer) from public, anon;
grant execute on function public.tip_catalog(), public.submit_tip(text, text, text),
  public.review_tip(bigint, boolean, text, text, text, text), public.admin_add_tip(text, text, text, text),
  public.flag_tip(bigint), public.pull_tip_gacha(integer) to authenticated;

-- =====================================================================
-- 35. 大学裏技ガチャを一時停止（2026-12-26）
--   画面から外した。表とデータ（裏技30枚など）は残し、画面から使えないようにした。
--   再開するときは 34. の最後の grant 文と「grant select on public.tips, public.user_tips, public.tip_flags to authenticated;」を流し、
--   画面（git の 00fdf59 の site/ 部分）を戻す。
-- =====================================================================
revoke execute on function public.tip_catalog(), public.submit_tip(text, text, text),
  public.review_tip(bigint, boolean, text, text, text, text), public.admin_add_tip(text, text, text, text),
  public.flag_tip(bigint), public.pull_tip_gacha(integer) from authenticated;
revoke select on public.tips, public.user_tips, public.tip_flags from authenticated;

-- =====================================================================
-- 36. ミニゲーム「単位ドロップ」（update-2026-12-drop-game.sql と同じ内容）
--   追加だけ（今のサイトは壊さない）
--   ポイント：スコア100ごとに1pt、1回15ptまで、ゲーム全体で1日50ptまで
--   ズル対策：開始の記録が必要／10秒未満は無効／時間に対してありえない高得点は無効
-- =====================================================================

create table if not exists public.game_sessions (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references public.profiles(id) on delete cascade,
  game        text not null default 'drop' check (game in ('drop')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  score       integer,
  points      integer
);
create index if not exists game_sessions_user on public.game_sessions (user_id, started_at desc);

create table if not exists public.game_bests (
  user_id    uuid not null references public.profiles(id) on delete cascade,
  game       text not null check (game in ('drop')),
  best       integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (user_id, game)
);

alter table public.game_sessions enable row level security;
alter table public.game_bests    enable row level security;
drop policy if exists game_sessions_select on public.game_sessions;
create policy game_sessions_select on public.game_sessions for select to authenticated using (user_id = auth.uid());
drop policy if exists game_bests_select on public.game_bests;
create policy game_bests_select on public.game_bests for select to authenticated using (user_id = auth.uid());
revoke all on public.game_sessions, public.game_bests from anon, authenticated;
grant select on public.game_sessions, public.game_bests to authenticated;

-- 今日ゲームでもらったポイント
create or replace function public.game_points_today(p_user uuid)
returns integer language sql stable security definer set search_path = '' as $$
  select coalesce(sum(points), 0)::int from public.game_sessions
   where user_id = p_user and finished_at >= public.today_start_jst();
$$;
revoke execute on function public.game_points_today(uuid) from public, anon, authenticated;

-- ゲーム開始（開始時刻を記録して、合言葉＝idを返す）
create or replace function public.game_start(p_game text default 'drop')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_game is distinct from 'drop' then raise exception 'ゲームが見つかりません'; end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at > now() - interval '3 seconds') > 0 then
    raise exception '少し待ってからもう一度どうぞ';
  end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at >= public.today_start_jst()) >= 300 then
    raise exception '今日はたくさん遊びました！また明日';
  end if;
  insert into public.game_sessions (user_id, game) values (auth.uid(), p_game) returning id into v_id;
  return v_id;
end $$;

-- ゲーム終了（スコアを送る → ポイント・自己ベスト）
create or replace function public.game_finish(p_id uuid, p_score integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.game_sessions;
  v_secs numeric;
  v_score integer := greatest(coalesce(p_score, 0), 0);
  v_pts integer := 0;
  v_left integer;
  v_best integer;
  v_new_best boolean := false;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into s from public.game_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'ゲームの記録が見つかりません'; end if;
  if s.finished_at is not null then raise exception 'このゲームはもう終わっています'; end if;
  v_secs := extract(epoch from now() - s.started_at);

  -- ありえないスコアや短すぎ・長すぎるゲームはポイントなし（スコアも記録しない）
  if v_secs < 10 or v_secs > 3600 or v_score > 50000 or v_score > v_secs * 60 + 200 then
    update public.game_sessions set finished_at = now(), score = 0, points = 0 where id = p_id;
    return jsonb_build_object('points', 0, 'score', 0, 'invalid', true,
      'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = s.game), 0),
      'today', public.game_points_today(auth.uid()));
  end if;

  v_left := greatest(50 - public.game_points_today(auth.uid()), 0);
  v_pts := least(v_score / 100, 15, v_left);
  update public.game_sessions set finished_at = now(), score = v_score, points = v_pts where id = p_id;
  if v_pts > 0 then
    perform public.grant_bonus_points(auth.uid(), v_pts, '単位ドロップ', 'game:' || p_id);
  end if;

  select best into v_best from public.game_bests where user_id = auth.uid() and game = s.game;
  if v_best is null or v_score > v_best then
    v_new_best := v_best is not null or v_score > 0;
    insert into public.game_bests (user_id, game, best, updated_at) values (auth.uid(), s.game, v_score, now())
    on conflict (user_id, game) do update set best = excluded.best, updated_at = now();
    v_best := v_score;
  end if;

  return jsonb_build_object('points', v_pts, 'score', v_score, 'best', v_best, 'new_best', v_new_best,
    'today', public.game_points_today(auth.uid()));
end $$;

-- ランキング（自己ベストの上位10人。名前だけ・メールは出さない）
create or replace function public.game_ranking(p_game text default 'drop')
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select p.nickname, b.best, b.user_id = auth.uid()
    from public.game_bests b join public.profiles p on p.id = b.user_id
   where b.game = p_game and b.best > 0 and p.nickname is not null and not p.is_banned and public.me_active()
   order by b.best desc, b.updated_at asc
   limit 10;
$$;

-- 今日の残りポイントなど（画面の表示用）
create or replace function public.game_status(p_game text default 'drop')
returns jsonb language sql stable security definer set search_path = '' as $$
  select case when public.me_active() then jsonb_build_object(
    'today', public.game_points_today(auth.uid()),
    'cap', 50,
    'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = p_game), 0)) end;
$$;

revoke execute on function public.game_start(text), public.game_finish(uuid, integer), public.game_ranking(text), public.game_status(text) from public, anon;
grant execute on function public.game_start(text), public.game_finish(uuid, integer), public.game_ranking(text), public.game_status(text) to authenticated;

-- =====================================================================
-- 37. 単位ドロップ：週間ランキングとごほうび（update-2026-12-drop-weekly.sql と同じ内容）
--   週は日本時間の月曜0時〜。先週の1〜3位に 100 / 50 / 30pt（500点以上のとき）
--   配るのは「誰かがゲーム画面を開いたとき」に自動で1回だけ（同じ週・同じ順位は二重に配らない）
-- =====================================================================

create index if not exists game_sessions_finished on public.game_sessions (game, finished_at);

-- ごほうびを配り終わった週の記録（画面からは見えない）
create table if not exists public.game_week_payouts (
  week    text primary key,
  paid_at timestamptz not null default now()
);
alter table public.game_week_payouts enable row level security;
revoke all on public.game_week_payouts from anon, authenticated;

-- その週の始まり（日本時間の月曜0時）
create or replace function public.game_week_start(p_ts timestamptz default now())
returns timestamptz language sql stable set search_path = '' as $$
  select (date_trunc('week', p_ts at time zone 'Asia/Tokyo')) at time zone 'Asia/Tokyo';
$$;

-- ある週のランキング（その週のいちばん高いスコア）
create or replace function public.game_week_top(p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select s.user_id, p.nickname, max(s.score)::int,
         (row_number() over (order by max(s.score) desc, min(s.finished_at) asc))::int
    from public.game_sessions s join public.profiles p on p.id = s.user_id
   where s.game = 'drop' and s.finished_at >= p_start and s.finished_at < p_start + interval '7 days'
     and s.score > 0 and p.nickname is not null and not p.is_banned
   group by s.user_id, p.nickname
   order by max(s.score) desc, min(s.finished_at) asc
   limit p_limit;
$$;
revoke execute on function public.game_week_top(timestamptz, integer) from public, anon, authenticated;

-- 先週の1〜3位にごほうびを配る（何回呼ばれても1回分だけ）
create or replace function public.game_pay_last_week()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := public.game_week_start() - interval '7 days';
  v_key text := to_char(v_start at time zone 'Asia/Tokyo', 'YYYY-MM-DD');
  v_reward integer[] := array[100, 50, 30];
  r record;
begin
  -- この週の分をまだ配っていなければ、印をつけてから配る（同時に呼ばれても1回だけ）
  insert into public.game_week_payouts (week) values (v_key) on conflict do nothing;
  if not found then return; end if;
  for r in select * from public.game_week_top(v_start, 3) loop
    if r.best >= 500 then
      perform public.grant_bonus_points(r.user_id, v_reward[r.rank], '単位ドロップ 週間' || r.rank || '位', 'gameweek:' || v_key || ':' || r.rank);
    end if;
  end loop;
end $$;
revoke execute on function public.game_pay_last_week() from public, anon, authenticated;

-- 今週のランキング（上位10人）
create or replace function public.game_week_ranking()
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid()
    from public.game_week_top(public.game_week_start(), 10) t
   where public.me_active();
$$;

-- 先週の結果（1〜3位）
create or replace function public.game_last_week()
returns table (nickname text, best integer, is_me boolean, reward integer)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid(),
         case when t.best >= 500 then (array[100, 50, 30])[t.rank] else 0 end
    from public.game_week_top(public.game_week_start() - interval '7 days', 3) t
   where public.me_active();
$$;

-- 画面を開いたとき：先週のごほうびを配ってから、今日の状況を返す
create or replace function public.game_status(p_game text default 'drop')
returns jsonb language plpgsql volatile security definer set search_path = '' as $$
begin
  if not public.me_active() then return null; end if;
  perform public.game_pay_last_week();
  return jsonb_build_object(
    'today', public.game_points_today(auth.uid()),
    'cap', 50,
    'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = p_game), 0),
    'week_best', coalesce((select max(score) from public.game_sessions where user_id = auth.uid() and game = p_game
                            and finished_at >= public.game_week_start()), 0));
end $$;

revoke execute on function public.game_week_ranking(), public.game_last_week() from public, anon;
grant execute on function public.game_week_ranking(), public.game_last_week(), public.game_status(text) to authenticated;

-- =====================================================================
-- 38. 運営への意見（update-2026-12-feedback.sql と同じ内容）
--   追加だけ（今のサイトは壊さない）
-- =====================================================================

create table if not exists public.feedback (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete set null,
  category   text not null default 'その他' check (category in ('要望', '不具合', '感想', 'その他')),
  body       text not null check (char_length(body) between 2 and 1000),
  status     text not null default 'new' check (status in ('new', 'read', 'done')),
  admin_note text check (admin_note is null or char_length(admin_note) <= 500),
  created_at timestamptz not null default now()
);
create index if not exists feedback_status on public.feedback (status, created_at desc);
create index if not exists feedback_user on public.feedback (user_id, created_at desc);

alter table public.feedback enable row level security;
drop policy if exists feedback_select on public.feedback;
create policy feedback_select on public.feedback for select to authenticated using (user_id = auth.uid() or public.is_admin());
revoke all on public.feedback from anon, authenticated;
grant select on public.feedback to authenticated;

-- 意見を送る（1日10件まで）
create or replace function public.send_feedback(p_category text, p_body text)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_body text := btrim(coalesce(p_body, ''));
  v_id bigint;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if char_length(v_body) < 2 or char_length(v_body) > 1000 then raise exception '2〜1000文字で書いてください'; end if;
  if (select count(*) from public.feedback where user_id = auth.uid() and created_at >= public.today_start_jst()) >= 10 then
    raise exception '意見は1日10件までです。また明日お願いします';
  end if;
  insert into public.feedback (user_id, category, body)
  values (auth.uid(), case when p_category in ('要望', '不具合', '感想', 'その他') then p_category else 'その他' end, v_body)
  returning id into v_id;
  return v_id;
end $$;

-- 管理者：状態を変える（未読→読んだ→対応ずみ）・運営メモ（本人にも見える返事）
create or replace function public.admin_update_feedback(p_id bigint, p_status text, p_note text default null)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  if p_status not in ('new', 'read', 'done') then raise exception '状態が正しくありません'; end if;
  update public.feedback
     set status = p_status,
         admin_note = case when p_note is null then admin_note else nullif(btrim(p_note), '') end
   where id = p_id;
end $$;

revoke execute on function public.send_feedback(text, text), public.admin_update_feedback(bigint, text, text) from public, anon;
grant execute on function public.send_feedback(text, text), public.admin_update_feedback(bigint, text, text) to authenticated;

-- =====================================================================
-- 39. update-2026-12-friend-requests.sql の内容（本番には適用済み。2026-12-26 の公開前チェックで schema.sql に追記）
-- =====================================================================
-- =====================================================================
-- フレンド依頼（2026-12）
--   ・プロフィールから「フレンド依頼」を送る → 相手が承認すると、はじめてフレンドになる
--   ・メッセージ（start_friend_chat）はもともとフレンド同士だけ。そのしくみはそのまま
--   ・すでにある表（friendships など）は変えない。新しい表と処理を追加するだけ
-- 何度実行しても同じ結果になるように書いてある
-- =====================================================================

-- 1. フレンド依頼の表（from が送った人、to が受け取った人）
create table if not exists public.friend_requests (
  from_id    uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  to_id      uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (from_id, to_id),
  check (from_id <> to_id)
);
create index if not exists friend_requests_to_idx on public.friend_requests (to_id, created_at desc);

alter table public.friend_requests enable row level security;
-- 見られるのは、送った本人と受け取った本人だけ
drop policy if exists friend_requests_read on public.friend_requests;
create policy friend_requests_read on public.friend_requests for select to authenticated
  using (public.me_active() and (select auth.uid()) in (from_id, to_id));
-- 書きこみは下の処理（関数）からだけ
revoke all on public.friend_requests from anon, authenticated;
grant select on public.friend_requests to authenticated;

-- 2. フレンドにする（中で使う）
create or replace function public.make_friends(p_x uuid, p_y uuid)
returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into public.friendships (user_low, user_high) values (least(p_x, p_y), greatest(p_x, p_y)) on conflict do nothing;
  delete from public.friend_requests where (from_id = p_x and to_id = p_y) or (from_id = p_y and to_id = p_x);
  perform public.check_achievements(p_x);
  perform public.check_achievements(p_y);
end $$;
revoke all on function public.make_friends(uuid, uuid) from public, anon, authenticated;

-- 3. 依頼を送る。相手からも依頼が来ていたら、その場でフレンドになる
--    返り値：'sent'（送った） / 'friends'（フレンドになった）
create or replace function public.send_friend_request(p_to uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_to is null or p_to = me then raise exception '自分には送れません'; end if;
  if not exists (select 1 from public.profiles where id = p_to and not is_banned and nickname is not null) then
    raise exception 'このユーザーは見つかりません';
  end if;
  if public.is_blocked_between(me, p_to) then raise exception 'この相手には送れません'; end if;
  if exists (select 1 from public.friendships where user_low = least(me, p_to) and user_high = greatest(me, p_to)) then
    return 'friends';
  end if;
  if exists (select 1 from public.friend_requests where from_id = p_to and to_id = me) then
    perform public.make_friends(me, p_to);
    return 'friends';
  end if;
  -- 送りすぎ防止：1日30件まで
  if (select count(*) from public.friend_requests where from_id = me and created_at > now() - interval '1 day') >= 30 then
    raise exception 'フレンド依頼は1日30件までです';
  end if;
  insert into public.friend_requests (from_id, to_id) values (me, p_to) on conflict do nothing;
  return 'sent';
end $$;

-- 4. 届いた依頼を承認する
create or replace function public.accept_friend_request(p_from uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if not exists (select 1 from public.friend_requests where from_id = p_from and to_id = me) then
    raise exception 'この依頼は見つかりません（取り消された可能性があります）';
  end if;
  if public.is_blocked_between(me, p_from) then
    delete from public.friend_requests where from_id = p_from and to_id = me;
    raise exception 'この相手とはフレンドになれません';
  end if;
  perform public.make_friends(me, p_from);
end $$;

-- 5. 届いた依頼を断る（相手には知らせない）
create or replace function public.decline_friend_request(p_from uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friend_requests where from_id = p_from and to_id = auth.uid();
$$;

-- 6. 自分が送った依頼を取り消す
create or replace function public.cancel_friend_request(p_to uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friend_requests where from_id = auth.uid() and to_id = p_to;
$$;

-- 7. フレンドをやめる（チャットのブロックとは別。相手には知らせない）
create or replace function public.remove_friend(p_friend uuid)
returns void language sql security definer set search_path = '' as $$
  delete from public.friendships where user_low = least(auth.uid(), p_friend) and user_high = greatest(auth.uid(), p_friend);
$$;

revoke all on function public.send_friend_request(uuid), public.accept_friend_request(uuid),
  public.decline_friend_request(uuid), public.cancel_friend_request(uuid), public.remove_friend(uuid) from public, anon;
grant execute on function public.send_friend_request(uuid), public.accept_friend_request(uuid),
  public.decline_friend_request(uuid), public.cancel_friend_request(uuid), public.remove_friend(uuid) to authenticated;

-- 8. ブロックしたら、その人との依頼も消す
create or replace function public.after_block_clear_requests()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friend_requests
   where (from_id = new.blocker_id and to_id = new.blocked_id) or (from_id = new.blocked_id and to_id = new.blocker_id);
  return new;
end $$;
drop trigger if exists blocks_clear_requests on public.blocks;
create trigger blocks_clear_requests after insert on public.blocks
  for each row execute function public.after_block_clear_requests();

-- =====================================================================
-- 40. update-2026-12-26-character-mix.sql の内容（本番には適用済み。2026-12-26 の公開前チェックで schema.sql に追記）
-- =====================================================================
begin;

-- 新しいキャラクター12種（ガチャ限定のスキン）
insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only, character_gacha) values
  ('character_taiyaki', 'character_skin', 'たい焼き', 150, 453, 'N', false, true, true),
  ('character_cream-soda', 'character_skin', 'クリームソーダ', 150, 454, 'N', false, true, true),
  ('character_java-sparrow', 'character_skin', '文鳥', 150, 455, 'N', false, true, true),
  ('character_tanuki', 'character_skin', 'タヌキ', 150, 456, 'R', false, true, true),
  ('character_otter', 'character_skin', 'コツメカワウソ', 150, 457, 'R', false, true, true),
  ('character_long-tailed-tit', 'character_skin', 'シマエナガ', 150, 458, 'R', false, true, true),
  ('character_tamandua', 'character_skin', 'ミナミコアリクイ', 150, 459, 'SR', false, true, true),
  ('character_garden-eel', 'character_skin', 'チンアナゴ', 150, 460, 'SR', false, true, true),
  ('character_flying-squirrel', 'character_skin', 'モモンガ', 150, 461, 'SR', false, true, true),
  ('character_okapi', 'character_skin', 'オカピ', 150, 462, 'SSR', false, true, true),
  ('character_dugong', 'character_skin', 'ジュゴン', 150, 463, 'SSR', false, true, true),
  ('character_aardvark', 'character_skin', 'ツチブタ', 150, 464, 'SSR', false, true, true)
on conflict (code) do nothing;

commit;

-- =====================================================================
-- 41. update-2026-12-26-gacha-tier-order.sql の内容（本番には適用済み。2026-12-26 の公開前チェックで schema.sql に追記）
-- =====================================================================
begin;

-- キャラガチャの景品を、定番・個性派・特別デザイン・目玉衣装で整理する。
with tiers(rarity, codes) as (values
  ('SSR', array[
    'character_peze-dragon', 'character_peze-phoenix', 'character_peze-unicorn', 'character_peze-ninetail'
  ]),
  ('SR', array[
    'ns_board', 'ts_gold_leaf', 'character_pangolin', 'character_leafy-seadragon', 'character_saiga',
    'character_aye-aye', 'character_peze-haniwa', 'character_peze-amabie', 'character_peze-isopod', 'character_whale-shark',
    'character_platypus', 'character_morpho', 'character_okapi', 'character_dugong', 'character_aardvark',
    'ns_shift', 'ns_star', 'ns_sakura', 'ns_outline', 'ns_hanko',
    'ts_manga', 'ts_neon', 'ts_rock', 'ts_film', 'ts_mai',
    'ts_ink', 'ts_shift', 'ts_outline', 'character_shoebill', 'character_dumbo-octopus',
    'character_peze-wizard', 'character_peze-centaur', 'character_peze-mermaid', 'character_peze-kaguya', 'character_peze-tengu',
    'character_peze-pharaoh', 'character_clione', 'character_sunfish', 'character_chameleon', 'character_tamandua',
    'character_garden-eel', 'character_peze-knight', 'character_peze-astronaut'
  ]),
  ('R', array[
    'ns_label', 'character_fennec', 'character_axolotl', 'character_flying-squirrel', 'ns_silver',
    'ts_arcade', 'ts_letter', 'ts_doll', 'ts_haru', 'ts_tokumin',
    'ts_wave', 'ts_dots', 'character_red-panda', 'character_capybara', 'character_king-penguin',
    'character_peze-clownfish', 'character_peze-pirate', 'character_peze-vampire', 'character_peze-kappa', 'character_hedgehog',
    'character_owl', 'character_seal', 'character_tanuki', 'character_otter', 'character_long-tailed-tit',
    'character_peze-panda', 'character_peze-caramel', 'character_peze-momotaro', 'character_peze-redhood', 'character_peze-santa',
    'character_peze-ninja'
  ]),
  ('N', array[
    'ns_ocean', 'ns_grape', 'ns_sunset', 'character_pudding', 'ns_hl',
    'ns_wave', 'ns_leaf', 'ts_milk', 'ts_kiwi', 'ts_yomogi',
    'ts_wide', 'ts_whisper', 'ts_hl_yellow', 'ts_hl_pink', 'ts_hl_mint',
    'ts_note', 'character_calico', 'character_shiba', 'character_sparrow', 'character_onigiri',
    'character_hamster', 'character_chick', 'character_tree-frog', 'character_taiyaki', 'character_cream-soda',
    'character_java-sparrow'
  ])
), catalog as (
  select tiers.rarity, unnest(tiers.codes) as code
  from tiers
)
update public.shop_items as item
set rarity = catalog.rarity
from catalog
where item.code = catalog.code
  and item.character_gacha
  and item.rarity is distinct from catalog.rarity;

commit;

-- =====================================================================
-- 42. プロフィールの「ひとこと」（update-2026-12-bio.sql と同じ内容）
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

-- =====================================================================
-- 43. ミニゲーム「ペゼまるフライト」（update-2026-12-flap-game.sql と同じ内容）
--   ・ゲームの種類に 'flap' を追加（'drop' はそのまま）
--   ・開始／終了／週間ランキング／ごほうびをゲームごとに
--   ・単位ドロップ用の今の関数（game_week_ranking() など）は名前も動きもそのまま
--   ポイント：フライトは1本くぐるごとに1pt、1回15ptまで（ゲーム全体で1日50ptまでは共通）
-- =====================================================================

alter table public.game_sessions drop constraint if exists game_sessions_game_check;
alter table public.game_sessions add constraint game_sessions_game_check check (game in ('drop', 'flap'));
alter table public.game_bests drop constraint if exists game_bests_game_check;
alter table public.game_bests add constraint game_bests_game_check check (game in ('drop', 'flap'));

-- ゲーム開始
create or replace function public.game_start(p_game text default 'drop')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_game is null or p_game not in ('drop', 'flap') then raise exception 'ゲームが見つかりません'; end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at > now() - interval '2 seconds') > 0 then
    raise exception '少し待ってからもう一度どうぞ';
  end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at >= public.today_start_jst()) >= 400 then
    raise exception '今日はたくさん遊びました！また明日';
  end if;
  insert into public.game_sessions (user_id, game) values (auth.uid(), p_game) returning id into v_id;
  return v_id;
end $$;

-- ゲーム終了（ゲームごとに「ありえない点数」とポイントの決め方を変える）
create or replace function public.game_finish(p_id uuid, p_score integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.game_sessions;
  v_secs numeric;
  v_score integer := greatest(coalesce(p_score, 0), 0);
  v_pts integer := 0;
  v_left integer;
  v_best integer;
  v_new_best boolean := false;
  v_bad boolean;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into s from public.game_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'ゲームの記録が見つかりません'; end if;
  if s.finished_at is not null then raise exception 'このゲームはもう終わっています'; end if;
  v_secs := extract(epoch from now() - s.started_at);

  if s.game = 'flap' then
    -- いちばん速くなっても1本くぐるのに約1秒かかる（余裕をみて 1.2本/秒まで）。0点のゲームは短くてもOK
    v_bad := v_secs > 3600 or v_score > 2000 or (v_score > 0 and v_score > v_secs * 1.2 + 3);
  else
    v_bad := v_secs < 10 or v_secs > 3600 or v_score > 50000 or v_score > v_secs * 60 + 200;
  end if;
  if v_bad then
    update public.game_sessions set finished_at = now(), score = 0, points = 0 where id = p_id;
    return jsonb_build_object('points', 0, 'score', 0, 'invalid', true,
      'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = s.game), 0),
      'today', public.game_points_today(auth.uid()));
  end if;

  v_left := greatest(50 - public.game_points_today(auth.uid()), 0);
  v_pts := least(case when s.game = 'flap' then v_score else v_score / 100 end, 15, v_left);
  update public.game_sessions set finished_at = now(), score = v_score, points = v_pts where id = p_id;
  if v_pts > 0 then
    perform public.grant_bonus_points(auth.uid(), v_pts,
      case when s.game = 'flap' then 'ペゼまるフライト' else '単位ドロップ' end, 'game:' || p_id);
  end if;

  select best into v_best from public.game_bests where user_id = auth.uid() and game = s.game;
  if v_best is null or v_score > v_best then
    v_new_best := v_best is not null or v_score > 0;
    insert into public.game_bests (user_id, game, best, updated_at) values (auth.uid(), s.game, v_score, now())
    on conflict (user_id, game) do update set best = excluded.best, updated_at = now();
    v_best := v_score;
  end if;

  return jsonb_build_object('points', v_pts, 'score', v_score, 'best', v_best, 'new_best', v_new_best,
    'today', public.game_points_today(auth.uid()));
end $$;

-- ある週・あるゲームのランキング
create or replace function public.game_week_top_for(p_game text, p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select s.user_id, p.nickname, max(s.score)::int,
         (row_number() over (order by max(s.score) desc, min(s.finished_at) asc))::int
    from public.game_sessions s join public.profiles p on p.id = s.user_id
   where s.game = p_game and s.finished_at >= p_start and s.finished_at < p_start + interval '7 days'
     and s.score > 0 and p.nickname is not null and not p.is_banned
   group by s.user_id, p.nickname
   order by max(s.score) desc, min(s.finished_at) asc
   limit p_limit;
$$;
revoke execute on function public.game_week_top_for(text, timestamptz, integer) from public, anon, authenticated;

-- 単位ドロップ用の今の関数は、新しい関数を使う形に（名前・結果は同じ）
create or replace function public.game_week_top(p_start timestamptz, p_limit integer)
returns table (user_id uuid, nickname text, best integer, rank integer)
language sql stable security definer set search_path = '' as $$
  select * from public.game_week_top_for('drop', p_start, p_limit);
$$;

-- 先週のごほうび（ゲームごと。フライトは10本以上のとき）
create or replace function public.game_pay_last_week()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := public.game_week_start() - interval '7 days';
  v_week text := to_char(v_start at time zone 'Asia/Tokyo', 'YYYY-MM-DD');
  v_reward integer[] := array[100, 50, 30];
  g record;
  r record;
begin
  for g in select * from (values ('drop', '', 500, '単位ドロップ'), ('flap', ':flap', 10, 'ペゼまるフライト')) as t(game, suffix, min_score, label) loop
    -- 単位ドロップは前と同じ印（週だけ）、フライトは「週:flap」
    insert into public.game_week_payouts (week) values (v_week || g.suffix) on conflict do nothing;
    if not found then continue; end if;
    for r in select * from public.game_week_top_for(g.game, v_start, 3) loop
      if r.best >= g.min_score then
        perform public.grant_bonus_points(r.user_id, v_reward[r.rank], g.label || ' 週間' || r.rank || '位',
          'gameweek:' || v_week || g.suffix || ':' || r.rank);
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function public.game_pay_last_week() from public, anon, authenticated;

-- 今週のランキング・先週の結果（ゲームを選べる版）
create or replace function public.game_week_ranking_for(p_game text)
returns table (nickname text, best integer, is_me boolean)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid()
    from public.game_week_top_for(p_game, public.game_week_start(), 10) t
   where public.me_active();
$$;

create or replace function public.game_last_week_for(p_game text)
returns table (nickname text, best integer, is_me boolean, reward integer)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid(),
         case when t.best >= (case when p_game = 'flap' then 10 else 500 end) then (array[100, 50, 30])[t.rank] else 0 end
    from public.game_week_top_for(p_game, public.game_week_start() - interval '7 days', 3) t
   where public.me_active();
$$;

revoke execute on function public.game_week_ranking_for(text), public.game_last_week_for(text) from public, anon;
grant execute on function public.game_week_ranking_for(text), public.game_last_week_for(text) to authenticated;

-- 2026-12-27: キャラだけのガチャと、文字・名前の飾りの購入。
begin;

-- 新しい画面の抽選に使うキャラとレア度。旧画面が参照する景品の設定はそのまま使える。
create or replace view public.icon_gacha_catalog
with (security_invoker = true) as
select c.code, c.category, c.name, c.sort, c.rarity, r.weight
from (
  select s.code, s.category, s.name, s.sort,
    case when s.rarity = 'SR' and s.code in (
      'character_sunfish', 'character_chameleon', 'character_garden-eel',
      'character_peze-haniwa', 'character_peze-wizard', 'character_peze-kaguya',
      'character_peze-tengu', 'character_peze-pharaoh', 'character_peze-knight',
      'character_peze-astronaut'
    ) then 'R' else s.rarity end as rarity
  from public.shop_items s
  where s.character_gacha and s.category = 'character_skin'
) c
join public.gacha_rarity r on r.rarity = c.rarity and r.weight > 0;

revoke all on public.icon_gacha_catalog from public, anon, authenticated;
grant select on public.icon_gacha_catalog to authenticated;

create or replace function public.pull_icon_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_points integer;
  v_rarity text;
  v_code text;
  v_name text;
  v_dup boolean;
  v_guarantee text;
  v_has_rare boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_roll double precision;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = v_user for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = v_user and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  select rarity into v_guarantee from public.icon_gacha_catalog
   where rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], rarity) limit 1;

  update public.profiles set points = points - v_cost where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_cost, 'ガチャ（' || p_count || '回）');

  for i in 1 .. p_count loop
    v_roll := random();
    with tiers as (select distinct rarity, weight from public.icon_gacha_catalog),
    weighted as (
      select rarity, sum(weight) over (order by rarity) as cumulative, sum(weight) over () as total from tiers
    )
    select rarity into v_rarity from weighted
     where cumulative > v_roll * total order by cumulative limit 1;
    if v_rarity is null then raise exception 'ガチャの準備ができていません'; end if;
    if i = 10 and not v_has_rare and v_rarity = 'N' then
      v_rarity := coalesce(v_guarantee, v_rarity);
    end if;
    v_has_rare := v_has_rare or v_rarity <> 'N';

    select code, name into v_code, v_name from public.icon_gacha_catalog where rarity = v_rarity order by random() limit 1;
    if v_code is null then raise exception 'ガチャの準備ができていません'; end if;
    insert into public.user_items (user_id, item_code) values (v_user, v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = v_user;
      insert into public.point_events (user_id, amount, reason, bonus) values (v_user, 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (v_user, v_code, v_rarity, v_dup);
    v_results := v_results || jsonb_build_array(jsonb_build_object('code', v_code, 'name', v_name, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results, 'points', (select points from public.profiles where id = v_user));
end $$;

-- きせかえから購入できるのは、このガチャに入っていた文字・名前の飾りだけ。
create or replace function public.purchase_gacha_style(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_item public.shop_items;
  v_points integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into v_item from public.shop_items
   where code = p_code and character_gacha and price > 0
     and category in ('text_font', 'text_style', 'name_deco', 'name_style');
  if not found then raise exception '購入できる飾りが見つかりません'; end if;
  select points into v_points from public.profiles where id = v_user for update;
  if exists (select 1 from public.user_items where user_id = v_user and item_code = p_code) then
    raise exception 'すでに持っています';
  end if;
  if v_points < v_item.price then raise exception 'ポイントが足りません'; end if;
  update public.profiles set points = points - v_item.price where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_item.price, '購入：' || v_item.name);
  insert into public.user_items (user_id, item_code) values (v_user, p_code);
  return v_points - v_item.price;
end $$;

revoke all on function public.pull_icon_gacha(integer), public.purchase_gacha_style(text) from public, anon;
grant execute on function public.pull_icon_gacha(integer), public.purchase_gacha_style(text) to authenticated;

commit;

-- =====================================================================
-- 44. ミニゲーム「単位キャッチ」（update-2026-12-catch-game.sql と同じ内容）
--   追加だけ（単位ドロップ・ペゼまるフライトの動きはそのまま）
--   ポイント：スコア8ごとに1pt、1回15ptまで（ゲーム全体で1日50ptまでは共通）
--   ズル対策：1秒あたり12点をこえるスコアは無効（いちばん速い時でも1秒に約10点まで）
--   週間ごほうび：100点以上のとき
-- =====================================================================

alter table public.game_sessions drop constraint if exists game_sessions_game_check;
alter table public.game_sessions add constraint game_sessions_game_check check (game in ('drop', 'flap', 'catch'));
alter table public.game_bests drop constraint if exists game_bests_game_check;
alter table public.game_bests add constraint game_bests_game_check check (game in ('drop', 'flap', 'catch'));

create or replace function public.game_start(p_game text default 'drop')
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_id uuid;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_game is null or p_game not in ('drop', 'flap', 'catch') then raise exception 'ゲームが見つかりません'; end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at > now() - interval '2 seconds') > 0 then
    raise exception '少し待ってからもう一度どうぞ';
  end if;
  if (select count(*) from public.game_sessions where user_id = auth.uid() and started_at >= public.today_start_jst()) >= 400 then
    raise exception '今日はたくさん遊びました！また明日';
  end if;
  insert into public.game_sessions (user_id, game) values (auth.uid(), p_game) returning id into v_id;
  return v_id;
end $$;

create or replace function public.game_finish(p_id uuid, p_score integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  s public.game_sessions;
  v_secs numeric;
  v_score integer := greatest(coalesce(p_score, 0), 0);
  v_pts integer := 0;
  v_left integer;
  v_best integer;
  v_new_best boolean := false;
  v_bad boolean;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into s from public.game_sessions where id = p_id and user_id = auth.uid() for update;
  if not found then raise exception 'ゲームの記録が見つかりません'; end if;
  if s.finished_at is not null then raise exception 'このゲームはもう終わっています'; end if;
  v_secs := extract(epoch from now() - s.started_at);

  if s.game = 'flap' then
    v_bad := v_secs > 3600 or v_score > 2000 or (v_score > 0 and v_score > v_secs * 1.2 + 3);
  elsif s.game = 'catch' then
    v_bad := v_secs > 3600 or v_score > 20000 or (v_score > 0 and v_score > v_secs * 12 + 20);
  else
    v_bad := v_secs < 10 or v_secs > 3600 or v_score > 50000 or v_score > v_secs * 60 + 200;
  end if;
  if v_bad then
    update public.game_sessions set finished_at = now(), score = 0, points = 0 where id = p_id;
    return jsonb_build_object('points', 0, 'score', 0, 'invalid', true,
      'best', coalesce((select best from public.game_bests where user_id = auth.uid() and game = s.game), 0),
      'today', public.game_points_today(auth.uid()));
  end if;

  v_left := greatest(50 - public.game_points_today(auth.uid()), 0);
  v_pts := least(case s.game when 'flap' then v_score when 'catch' then v_score / 8 else v_score / 100 end, 15, v_left);
  update public.game_sessions set finished_at = now(), score = v_score, points = v_pts where id = p_id;
  if v_pts > 0 then
    perform public.grant_bonus_points(auth.uid(), v_pts,
      case s.game when 'flap' then 'ペゼまるフライト' when 'catch' then '単位キャッチ' else '単位ドロップ' end, 'game:' || p_id);
  end if;

  select best into v_best from public.game_bests where user_id = auth.uid() and game = s.game;
  if v_best is null or v_score > v_best then
    v_new_best := v_best is not null or v_score > 0;
    insert into public.game_bests (user_id, game, best, updated_at) values (auth.uid(), s.game, v_score, now())
    on conflict (user_id, game) do update set best = excluded.best, updated_at = now();
    v_best := v_score;
  end if;

  return jsonb_build_object('points', v_pts, 'score', v_score, 'best', v_best, 'new_best', v_new_best,
    'today', public.game_points_today(auth.uid()));
end $$;

create or replace function public.game_pay_last_week()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_start timestamptz := public.game_week_start() - interval '7 days';
  v_week text := to_char(v_start at time zone 'Asia/Tokyo', 'YYYY-MM-DD');
  v_reward integer[] := array[100, 50, 30];
  g record;
  r record;
begin
  for g in select * from (values ('drop', '', 500, '単位ドロップ'), ('flap', ':flap', 10, 'ペゼまるフライト'),
                                 ('catch', ':catch', 100, '単位キャッチ')) as t(game, suffix, min_score, label) loop
    insert into public.game_week_payouts (week) values (v_week || g.suffix) on conflict do nothing;
    if not found then continue; end if;
    for r in select * from public.game_week_top_for(g.game, v_start, 3) loop
      if r.best >= g.min_score then
        perform public.grant_bonus_points(r.user_id, v_reward[r.rank], g.label || ' 週間' || r.rank || '位',
          'gameweek:' || v_week || g.suffix || ':' || r.rank);
      end if;
    end loop;
  end loop;
end $$;
revoke execute on function public.game_pay_last_week() from public, anon, authenticated;

create or replace function public.game_last_week_for(p_game text)
returns table (nickname text, best integer, is_me boolean, reward integer)
language sql stable security definer set search_path = '' as $$
  select t.nickname, t.best, t.user_id = auth.uid(),
         case when t.best >= (case p_game when 'flap' then 10 when 'catch' then 100 else 500 end) then (array[100, 50, 30])[t.rank] else 0 end
    from public.game_week_top_for(p_game, public.game_week_start() - interval '7 days', 3) t
   where public.me_active();
$$;

-- =====================================================================
-- 45. 掲示板：1週間返信もいいねもない投稿は自動で消える（update-2026-12-thread-expiry.sql と同じ内容）
--   ・threads.alive_until … この時間を過ぎたら消える（投稿・返信・いいねのたびに「今から7日後」にのびる）
--   ・目立たせ中（boosted_until が未来）の投稿は消さない
--   ・1時間ごとに自動で掃除（pg_cron）。返信・いいねは投稿といっしょに消える（cascade）
--   ・写真はデータベースから直接消せないので「あとで消すリスト」(storage_trash) に入れ、
--     管理者が管理画面を開いたときに自動で消す
--   追加だけ（今のサイトは壊さない）
-- =====================================================================

alter table public.threads add column if not exists alive_until timestamptz;

-- 今ある投稿：最後の投稿・返信・いいねから7日後
update public.threads t
   set alive_until = greatest(
         t.created_at,
         coalesce((select max(r.created_at) from public.replies r where r.thread_id = t.id), t.created_at),
         coalesce((select max(l.created_at) from public.thread_likes l where l.thread_id = t.id), t.created_at),
         coalesce((select max(l.created_at) from public.reply_likes l join public.replies r on r.id = l.reply_id where r.thread_id = t.id), t.created_at)
       ) + interval '7 days'
 where alive_until is null;
alter table public.threads alter column alive_until set default (now() + interval '7 days');
create index if not exists threads_alive_until on public.threads (alive_until);

-- 返信・いいねがついたら、その投稿を「今から7日後」までのばす
create or replace function public.bump_thread_alive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_thread bigint;
begin
  if tg_table_name = 'reply_likes' then
    select thread_id into v_thread from public.replies where id = new.reply_id;
  else
    v_thread := new.thread_id;
  end if;
  if v_thread is not null then
    update public.threads set alive_until = greatest(coalesce(alive_until, now()), now() + interval '7 days') where id = v_thread;
  end if;
  return null;
end $$;
revoke execute on function public.bump_thread_alive() from public, anon, authenticated;

drop trigger if exists replies_bump_alive on public.replies;
create trigger replies_bump_alive after insert on public.replies for each row execute function public.bump_thread_alive();
drop trigger if exists thread_likes_bump_alive on public.thread_likes;
create trigger thread_likes_bump_alive after insert on public.thread_likes for each row execute function public.bump_thread_alive();
drop trigger if exists reply_likes_bump_alive on public.reply_likes;
create trigger reply_likes_bump_alive after insert on public.reply_likes for each row execute function public.bump_thread_alive();

-- 写真の「あとで消すリスト」（管理者だけが見られる）
create table if not exists public.storage_trash (
  id         bigint generated always as identity primary key,
  bucket     text not null,
  path       text not null,
  created_at timestamptz not null default now()
);
alter table public.storage_trash enable row level security;
drop policy if exists storage_trash_admin on public.storage_trash;
create policy storage_trash_admin on public.storage_trash for select to authenticated using (public.is_admin());
revoke all on public.storage_trash from anon, authenticated;
grant select on public.storage_trash to authenticated;

-- 管理者：写真を消し終わったらリストから外す
create or replace function public.admin_clear_storage_trash(p_ids bigint[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then raise exception '管理者だけができます'; end if;
  delete from public.storage_trash where id = any(p_ids);
end $$;
revoke execute on function public.admin_clear_storage_trash(bigint[]) from public, anon;
grant execute on function public.admin_clear_storage_trash(bigint[]) to authenticated;

-- 期限切れの投稿を消す（1時間ごとに自動で実行。画面からは呼べない）
create or replace function public.purge_stale_threads()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_ids bigint[];
begin
  select array_agg(id) into v_ids from public.threads
   where alive_until < now() and coalesce(boosted_until, '-infinity'::timestamptz) < now();
  if v_ids is null then return 0; end if;
  insert into public.storage_trash (bucket, path)
  select 'post-images', image_path from public.threads where id = any(v_ids) and image_path is not null
  union all
  select 'post-images', image_path from public.replies where thread_id = any(v_ids) and image_path is not null;
  delete from public.threads where id = any(v_ids);
  return coalesce(array_length(v_ids, 1), 0);
end $$;
revoke execute on function public.purge_stale_threads() from public, anon, authenticated;

-- 1時間ごと（毎時7分）に掃除
select cron.unschedule(jobid) from cron.job where jobname = 'purge-stale-threads';
select cron.schedule('purge-stale-threads', '7 * * * *', $$ select public.purge_stale_threads(); $$);

-- 2026-12: 学部掲示板を所属者向けにする。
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

-- 2026-12: 学部を選んで作れる掲示板。
begin;

alter table public.boards drop constraint if exists boards_kind_check;
alter table public.boards add constraint boards_kind_check
  check (kind in ('all', 'faculty', 'department', 'course', 'circle', 'casual'));

alter table public.boards add column if not exists topic_faculty_id bigint
  references public.faculties(id) on delete set null;

create or replace function public.can_post_board(p_board bigint)
returns boolean language sql stable security definer set search_path = '' as $$
  select public.me_active() and exists (
    select 1 from public.boards b, public.profiles p
    where b.id = p_board and p.id = auth.uid() and (
         b.kind in ('all', 'course', 'casual')
      or (b.kind = 'faculty'    and b.faculty_id    = p.faculty_id)
      or (b.kind = 'department' and b.department_id = p.department_id)
      or (b.kind = 'circle'     and exists (select 1 from public.circle_members m
                                             where m.circle_id = b.circle_id and m.user_id = p.id))
    )
  )
$$;

create or replace function public.create_casual_board(p_name text, p_faculty_id bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_name text := btrim(regexp_replace(coalesce(p_name, ''), '[[:space:]　]+', ' ', 'g'));
  v_board bigint;
  v_error text;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if char_length(v_name) not between 1 and 60 then
    raise exception '掲示板名を1〜60文字で入力してください';
  end if;
  if p_faculty_id is not null and not exists (select 1 from public.faculties where id = p_faculty_id) then
    raise exception '学部を選び直してください';
  end if;
  v_error := public.ng_check(v_name, false);
  if v_error is not null then raise exception '%', v_error; end if;

  -- 同じ学部・名前で作成を重ねても、一つの掲示板を開く。
  perform pg_advisory_xact_lock(hashtextextended(
    'casual-board:' || coalesce(p_faculty_id::text, '') || ':' || lower(v_name), 0));
  select id into v_board from public.boards
   where kind = 'casual' and lower(name) = lower(v_name)
     and topic_faculty_id is not distinct from p_faculty_id order by id limit 1;

  if v_board is null then
    insert into public.boards (kind, name, topic_faculty_id)
    values ('casual', v_name, p_faculty_id) returning id into v_board;
  end if;
  return v_board;
end;
$$;

revoke all on function public.create_casual_board(text, bigint) from public, anon;
grant execute on function public.create_casual_board(text, bigint) to authenticated;

commit;

begin;
-- =====================================================================
-- 46. ガチャ：かぶりでたまる「かけら」と、1日1回の無料ガチャ（update-2026-12-28-gacha-shards-free.sql と同じ内容）
--   ・gacha_shards … かけらの数（画面からは自分の分を読むだけ）。交換はあとで作る
--   ・gacha_free_pulls … 無料ガチャを引いた日（日本時間）
--   ・icon_gacha_roll … 抽選の本体（中だけで使う）。pull_icon_gacha / pull_icon_gacha_free から呼ぶ
--   追加だけ（今のサイトは壊さない）
-- =====================================================================

-- かけら：かぶったときにレア度に応じてたまる。交換は後で作る。画面からは読むだけ
create table if not exists public.gacha_shards (
  user_id uuid primary key references public.profiles(id) on delete cascade,
  shards integer not null default 0 check (shards >= 0),
  updated_at timestamptz not null default now()
);
alter table public.gacha_shards enable row level security;
revoke all on public.gacha_shards from public, anon, authenticated;
grant select on public.gacha_shards to authenticated;
drop policy if exists gacha_shards_select_own on public.gacha_shards;
create policy gacha_shards_select_own on public.gacha_shards for select to authenticated using (user_id = auth.uid());

-- 無料ガチャを引いた日（日本時間の日付）。1人1日1回
create table if not exists public.gacha_free_pulls (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day date not null,
  created_at timestamptz not null default now(),
  primary key (user_id, day)
);
alter table public.gacha_free_pulls enable row level security;
revoke all on public.gacha_free_pulls from public, anon, authenticated;
grant select on public.gacha_free_pulls to authenticated;
drop policy if exists gacha_free_pulls_select_own on public.gacha_free_pulls;
create policy gacha_free_pulls_select_own on public.gacha_free_pulls for select to authenticated using (user_id = auth.uid());

-- かぶったときにもらえるかけらの数
create or replace function public.gacha_shard_amount(p_rarity text)
returns integer language sql immutable set search_path = '' as $$
  select case p_rarity when 'SSR' then 30 when 'SR' then 10 when 'R' then 3 else 1 end
$$;

-- 抽選の本体（中だけで使う。画面からは呼べない）
-- p_refund = true のとき、かぶりで10pt戻す（有料ガチャ）。無料ガチャはかけらだけ
create or replace function public.icon_gacha_roll(p_user uuid, p_count integer, p_refund boolean)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_rarity text;
  v_code text;
  v_name text;
  v_dup boolean;
  v_guarantee text;
  v_has_rare boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_roll double precision;
  v_shards integer;
  v_refund integer;
  i integer;
begin
  select rarity into v_guarantee from public.icon_gacha_catalog
   where rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], rarity) limit 1;

  for i in 1 .. p_count loop
    v_roll := random();
    with tiers as (select distinct rarity, weight from public.icon_gacha_catalog),
    weighted as (
      select rarity, sum(weight) over (order by rarity) as cumulative, sum(weight) over () as total from tiers
    )
    select rarity into v_rarity from weighted
     where cumulative > v_roll * total order by cumulative limit 1;
    if v_rarity is null then raise exception 'ガチャの準備ができていません'; end if;
    if i = 10 and not v_has_rare and v_rarity = 'N' then
      v_rarity := coalesce(v_guarantee, v_rarity);
    end if;
    v_has_rare := v_has_rare or v_rarity <> 'N';

    select code, name into v_code, v_name from public.icon_gacha_catalog where rarity = v_rarity order by random() limit 1;
    if v_code is null then raise exception 'ガチャの準備ができていません'; end if;
    insert into public.user_items (user_id, item_code) values (p_user, v_code) on conflict do nothing;
    v_dup := not found;
    v_shards := 0; v_refund := 0;
    if v_dup then
      v_shards := public.gacha_shard_amount(v_rarity);
      insert into public.gacha_shards (user_id, shards) values (p_user, v_shards)
        on conflict (user_id) do update set shards = public.gacha_shards.shards + excluded.shards, updated_at = now();
      if p_refund then
        v_refund := 10;
        update public.profiles set points = points + 10 where id = p_user;
        insert into public.point_events (user_id, amount, reason, bonus) values (p_user, 10, 'ガチャ（かぶり）', true);
      end if;
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (p_user, v_code, v_rarity, v_dup);
    v_results := v_results || jsonb_build_array(jsonb_build_object(
      'code', v_code, 'name', v_name, 'rarity', v_rarity, 'dup', v_dup, 'shards', v_shards, 'refund', v_refund));
  end loop;
  return v_results;
end $$;
revoke all on function public.icon_gacha_roll(uuid, integer, boolean) from public, anon, authenticated;

-- 有料ガチャ（今までと同じ動き＋かぶりでかけら）
create or replace function public.pull_icon_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_points integer;
  v_results jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = v_user for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = v_user and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;

  update public.profiles set points = points - v_cost where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_cost, 'ガチャ（' || p_count || '回）');
  v_results := public.icon_gacha_roll(v_user, p_count, true);

  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results,
    'points', (select points from public.profiles where id = v_user),
    'shards', coalesce((select shards from public.gacha_shards where user_id = v_user), 0));
end $$;

-- 1日1回の無料ガチャ（日本時間で日付が変わると、また引ける）
create or replace function public.pull_icon_gacha_free()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_day date := (now() at time zone 'Asia/Tokyo')::date;
  v_results jsonb;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  perform 1 from public.profiles where id = v_user for update;
  insert into public.gacha_free_pulls (user_id, day) values (v_user, v_day) on conflict do nothing;
  if not found then raise exception '今日の無料ガチャはもう引きました。また明日！'; end if;
  v_results := public.icon_gacha_roll(v_user, 1, false);
  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results,
    'points', (select points from public.profiles where id = v_user),
    'shards', coalesce((select shards from public.gacha_shards where user_id = v_user), 0));
end $$;

-- ガチャ画面用：今日の無料ガチャが引けるか・かけらの数
create or replace function public.icon_gacha_status()
returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object(
    'free_available', not exists (select 1 from public.gacha_free_pulls
       where user_id = auth.uid() and day = (now() at time zone 'Asia/Tokyo')::date),
    'shards', coalesce((select shards from public.gacha_shards where user_id = auth.uid()), 0))
$$;

revoke all on function public.pull_icon_gacha(integer), public.pull_icon_gacha_free(), public.icon_gacha_status(), public.gacha_shard_amount(text) from public, anon;
grant execute on function public.pull_icon_gacha(integer), public.pull_icon_gacha_free(), public.icon_gacha_status() to authenticated;

commit;

-- =====================================================================
-- 47. 管理画面：いまオンラインか（update-2026-12-29-admin-online.sql と同じ内容）
--   最後に開いていた時刻だけを残す。見られるのは管理者だけ
-- =====================================================================
create table if not exists public.user_presence (
  user_id      uuid primary key references public.profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);
alter table public.user_presence enable row level security;
revoke all on public.user_presence from public, anon, authenticated;

create or replace function public.touch_online()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null or not exists (select 1 from public.profiles where id = auth.uid()) then return; end if;
  insert into public.user_presence as u (user_id, last_seen_at) values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now()
    where u.last_seen_at < now() - interval '30 seconds';
end $$;

-- p_ids を渡すとその人たちの分、渡さないと「いまオンラインの人」（3分以内）だけを返す
create or replace function public.admin_presence(p_ids uuid[] default null)
returns table (user_id uuid, seconds_ago integer)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.is_admin(), false) then raise exception '管理者だけが使えます'; end if;
  return query
    select p.user_id, greatest(0, extract(epoch from now() - p.last_seen_at))::integer
      from public.user_presence p
     where case when p_ids is null then p.last_seen_at > now() - interval '3 minutes' else p.user_id = any(p_ids) end
     order by p.last_seen_at desc
     limit 500;
end $$;

revoke execute on function public.touch_online(), public.admin_presence(uuid[]) from public, anon;
grant execute on function public.touch_online(), public.admin_presence(uuid[]) to authenticated;

-- =====================================================================
-- 48. ペゼとおしゃべり（update-2027-01-01-ai-chat.sql と同じ内容）
-- =====================================================================
-- ペゼとおしゃべり（AIチャット）：使った回数だけを数える。会話の中身は保存しない
create table if not exists public.ai_chat_usage (
  user_id uuid not null references public.profiles(id) on delete cascade,
  day     date not null,
  used    integer not null default 0 check (used >= 0),
  primary key (user_id, day)
);
create index if not exists ai_chat_usage_day on public.ai_chat_usage (day);
alter table public.ai_chat_usage enable row level security;   -- ポリシーなし＝画面から直接は読めない・書けない
revoke all on public.ai_chat_usage from public, anon, authenticated;

-- きょう、あと何回話せるか（1人1日20回）
create or replace function public.ai_chat_left()
returns integer language plpgsql stable security definer set search_path = '' as $$
begin
  if not coalesce(public.me_active(), false) then raise exception 'ログインが必要です'; end if;
  return greatest(0, 20 - coalesce((select used from public.ai_chat_usage
    where user_id = auth.uid() and day = (now() at time zone 'Asia/Tokyo')::date), 0));
end $$;

-- 1回分を使う。返り値＝残り回数。使えないときは -1（自分の分がない）／ -2（全員分の上限400回）
create or replace function public.ai_chat_take()
returns integer language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'Asia/Tokyo')::date; n integer;
begin
  if not coalesce(public.me_active(), false) then raise exception 'ログインが必要です'; end if;
  if coalesce((select sum(used) from public.ai_chat_usage where day = today), 0) >= 400 then return -2; end if;
  delete from public.ai_chat_usage where user_id = auth.uid() and day < today;
  insert into public.ai_chat_usage as u (user_id, day, used) values (auth.uid(), today, 1)
  on conflict (user_id, day) do update set used = u.used + 1 where u.used < 20
  returning used into n;
  if n is null then return -1; end if;
  return 20 - n;
end $$;

revoke execute on function public.ai_chat_left(), public.ai_chat_take() from public, anon;
grant execute on function public.ai_chat_left(), public.ai_chat_take() to authenticated;

-- =====================================================================
-- 49. 自動で消さない投稿（update-2027-01-01-keep-threads.sql と同じ内容）
-- =====================================================================
-- テスト情報・教科書の「ゆずります」「さがしてます」は、自動で消さない
--   alive_until が空（null）の投稿は、掃除の対象にならない
create or replace function public.is_keep_thread(p_title text, p_body text)
returns boolean language sql immutable set search_path = '' as $$
  select coalesce(p_title, '') ~ '^\s*【(テスト情報|ゆずります|さがしてます)】'
      or coalesce(p_body, '') ~ '^\s*【(テスト情報|ゆずります|さがしてます)】';
$$;

create or replace function public.set_thread_alive()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.is_keep_thread(new.title, new.body) then new.alive_until := null;
  elsif new.alive_until is null then new.alive_until := now() + interval '7 days';
  end if;
  return new;
end $$;
revoke execute on function public.set_thread_alive(), public.is_keep_thread(text, text) from public, anon, authenticated;
drop trigger if exists threads_set_alive on public.threads;
create trigger threads_set_alive before insert or update of title, body on public.threads
  for each row execute function public.set_thread_alive();

-- 返信・いいねでのばすのは、期限がある投稿だけ
create or replace function public.bump_thread_alive()
returns trigger language plpgsql security definer set search_path = '' as $$
declare v_thread bigint;
begin
  if tg_table_name = 'reply_likes' then
    select thread_id into v_thread from public.replies where id = new.reply_id;
  else
    v_thread := new.thread_id;
  end if;
  if v_thread is not null then
    update public.threads set alive_until = greatest(alive_until, now() + interval '7 days')
     where id = v_thread and alive_until is not null;
  end if;
  return null;
end $$;
revoke execute on function public.bump_thread_alive() from public, anon, authenticated;

update public.threads set alive_until = null where public.is_keep_thread(title, body) and alive_until is not null;

-- ---------- 50. 友だち招待（update-2027-01-invite.sql と同じ） ----------
-- =====================================================================
-- 友だち招待（2027-01）
--   ・1人に1つ招待コードを作り、招待リンク（?invite=コード）を友だちに送る
--   ・友だちがそのリンクから登録して、プロフィールと規約の同意まで終えたら
--     招待した人に 100pt、招待された人に 50pt（ボーナス扱い：1日の上限には数えない）
--   ・不正防止：登録して7日以内の人だけ／1人1回だけ／自分は不可／ポイントがもらえるのは1人1日10人まで
--   ・すでにある表は変えない。新しい表と処理を追加するだけ（何度実行しても同じ結果）
-- =====================================================================

-- 1. 招待コード（1人1つ）
create table if not exists public.invite_codes (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
drop policy if exists invite_codes_read_own on public.invite_codes;
create policy invite_codes_read_own on public.invite_codes for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.invite_codes from anon, authenticated;
grant select on public.invite_codes to authenticated;

-- 2. だれがだれを招待したか（招待された人1人につき1行）
create table if not exists public.invites (
  invitee_id  uuid primary key references public.profiles(id) on delete cascade,
  inviter_id  uuid not null references public.profiles(id) on delete cascade,
  rewarded    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (invitee_id <> inviter_id)
);
create index if not exists invites_inviter_idx on public.invites (inviter_id, created_at desc);
alter table public.invites enable row level security;
-- 見られるのは、招待した本人と招待された本人だけ
drop policy if exists invites_read_own on public.invites;
create policy invites_read_own on public.invites for select to authenticated
  using ((select auth.uid()) in (inviter_id, invitee_id));
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;

-- 3. 自分の招待コード（なければ作る）と、招待した人数
create or replace function public.my_invite()
returns table (code text, invited integer, rewarded integer)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_code text;
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 見まちがえやすい I O 0 1 は使わない
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select ic.code into v_code from public.invite_codes ic where ic.user_id = me;
  while v_code is null loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(letters, 1 + floor(random() * length(letters))::int, 1);
    end loop;
    begin
      insert into public.invite_codes (user_id, code) values (me, v_code);
    exception when unique_violation then
      select ic.code into v_code from public.invite_codes ic where ic.user_id = me;   -- 同時に作られたとき・コードがかぶったとき
    end;
  end loop;
  return query
    select v_code,
           (select count(*)::int from public.invites i where i.inviter_id = me),
           (select count(*)::int from public.invites i where i.inviter_id = me and i.rewarded);
end $$;

-- 4. 招待コードを使う（登録を終えた直後に画面から呼ぶ）
--    返り値：'ok'（ポイントをもらった） / 'ok_no_reward'（記録したが、招待した人が今日の上限） /
--            'already'（もう使った） / 'old'（登録から7日すぎた） / 'invalid'（コードがない・自分のコード）
create or replace function public.claim_invite(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_inviter uuid;
  v_today int;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.invites where invitee_id = me) then return 'already'; end if;
  if (select created_at from public.profiles where id = me) < now() - interval '7 days' then return 'old'; end if;
  select ic.user_id into v_inviter from public.invite_codes ic where ic.code = upper(trim(coalesce(p_code, '')));
  if v_inviter is null or v_inviter = me then return 'invalid'; end if;
  if exists (select 1 from public.profiles where id = v_inviter and is_banned) then return 'invalid'; end if;

  select count(*) into v_today from public.invites
   where inviter_id = v_inviter and rewarded and created_at >= public.today_start_jst();

  insert into public.invites (invitee_id, inviter_id, rewarded) values (me, v_inviter, v_today < 10)
  on conflict (invitee_id) do nothing;
  if not found then return 'already'; end if;

  if v_today < 10 then
    perform public.grant_bonus_points(v_inviter, 100, '友だちを招待', 'invite:' || me::text);
    perform public.grant_bonus_points(me, 50, '招待されて登録', 'invited:' || me::text);
    return 'ok';
  end if;
  return 'ok_no_reward';
end $$;

revoke all on function public.my_invite(), public.claim_invite(text) from public, anon;
grant execute on function public.my_invite(), public.claim_invite(text) to authenticated;

-- ---------- 51. いいねした人の一覧 ----------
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
