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
