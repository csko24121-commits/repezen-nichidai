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
