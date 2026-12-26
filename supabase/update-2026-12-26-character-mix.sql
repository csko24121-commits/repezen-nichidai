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
