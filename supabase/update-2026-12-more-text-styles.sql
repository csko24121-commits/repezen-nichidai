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
