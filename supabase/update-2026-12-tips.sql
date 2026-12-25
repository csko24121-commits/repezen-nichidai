-- =====================================================================
-- 34. 大学裏技ガチャ（裏技カード・図鑑・投稿・審査・「古いかも」報告）
--   追加だけ（今のサイトは壊さない）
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
