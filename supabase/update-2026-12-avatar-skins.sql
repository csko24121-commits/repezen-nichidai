-- ショップで選んで購入できる全身スキン
begin;

alter table public.shop_items drop constraint if exists shop_items_category_check;
alter table public.shop_items add constraint shop_items_category_check check (category in (
  'avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin', 'name_style', 'text_style',
  'furniture', 'wall', 'floor'));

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
  if not found or v_item.category <> p_category then raise exception 'アイテムが見つかりません'; end if;
  if v_item.price > 0 and not exists (select 1 from public.user_items where user_id = auth.uid() and item_code = p_code) then
    raise exception 'まだ持っていないアイテムです';
  end if;
  update public.profiles set equipped = jsonb_set(equipped, array[p_category], to_jsonb(p_code))
   where id = auth.uid() returning equipped into v_eq;
  return v_eq;
end $$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only) values
  ('skin_blueprint', 'avatar_skin', '製図ブルー', 60, 1, 'N', false),
  ('skin_matcha', 'avatar_skin', '抹茶ラテ', 60, 2, 'N', false),
  ('skin_polar', 'avatar_skin', 'しろくま', 90, 3, 'R', false),
  ('skin_neon_night', 'avatar_skin', '放課後ネオン', 100, 4, 'R', false),
  ('skin_jellyfish', 'avatar_skin', '深海クラゲ', 140, 5, 'SR', false),
  ('skin_meteor', 'avatar_skin', '流星ナイト', 180, 6, 'SR', false)
on conflict (code) do nothing;

commit;
