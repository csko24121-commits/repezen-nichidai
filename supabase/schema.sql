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
  category text not null check (category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'name_style', 'text_style')),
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
  if p_category not in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'name_style', 'text_style') then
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
