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
