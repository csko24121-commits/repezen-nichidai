begin;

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

notify pgrst, 'reload schema';

commit;
