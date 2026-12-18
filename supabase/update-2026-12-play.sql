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
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'name_style', 'text_style',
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
