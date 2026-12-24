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
