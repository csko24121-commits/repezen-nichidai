begin;

-- 新しい画面の抽選に使うキャラとレア度。旧画面が参照する景品の設定はそのまま使える。
create or replace view public.icon_gacha_catalog
with (security_invoker = true) as
select c.code, c.category, c.name, c.sort, c.rarity, r.weight
from (
  select s.code, s.category, s.name, s.sort,
    case when s.rarity = 'SR' and s.code in (
      'character_sunfish', 'character_chameleon', 'character_garden-eel',
      'character_peze-haniwa', 'character_peze-wizard', 'character_peze-kaguya',
      'character_peze-tengu', 'character_peze-pharaoh', 'character_peze-knight',
      'character_peze-astronaut'
    ) then 'R' else s.rarity end as rarity
  from public.shop_items s
  where s.character_gacha and s.category = 'character_skin'
) c
join public.gacha_rarity r on r.rarity = c.rarity and r.weight > 0;

revoke all on public.icon_gacha_catalog from public, anon, authenticated;
grant select on public.icon_gacha_catalog to authenticated;

create or replace function public.pull_icon_gacha(p_count integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_cost integer;
  v_points integer;
  v_rarity text;
  v_code text;
  v_name text;
  v_dup boolean;
  v_guarantee text;
  v_has_rare boolean := false;
  v_results jsonb := '[]'::jsonb;
  v_roll double precision;
  i integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if p_count is null or p_count not in (1, 10) then raise exception '回数が正しくありません'; end if;
  v_cost := case when p_count = 1 then 30 else 270 end;
  select points into v_points from public.profiles where id = v_user for update;
  if v_points < v_cost then raise exception 'ポイントが足りません'; end if;
  if (select count(*) from public.gacha_pulls where user_id = v_user and created_at > now() - interval '1 minute') >= 30 then
    raise exception 'ガチャを引くのが速すぎます。少し待ってください';
  end if;
  select rarity into v_guarantee from public.icon_gacha_catalog
   where rarity in ('R', 'SR', 'SSR')
   order by array_position(array['R', 'SR', 'SSR'], rarity) limit 1;

  update public.profiles set points = points - v_cost where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_cost, 'ガチャ（' || p_count || '回）');

  for i in 1 .. p_count loop
    v_roll := random();
    with tiers as (select distinct rarity, weight from public.icon_gacha_catalog),
    weighted as (
      select rarity, sum(weight) over (order by rarity) as cumulative, sum(weight) over () as total from tiers
    )
    select rarity into v_rarity from weighted
     where cumulative > v_roll * total order by cumulative limit 1;
    if v_rarity is null then raise exception 'ガチャの準備ができていません'; end if;
    if i = 10 and not v_has_rare and v_rarity = 'N' then
      v_rarity := coalesce(v_guarantee, v_rarity);
    end if;
    v_has_rare := v_has_rare or v_rarity <> 'N';

    select code, name into v_code, v_name from public.icon_gacha_catalog where rarity = v_rarity order by random() limit 1;
    if v_code is null then raise exception 'ガチャの準備ができていません'; end if;
    insert into public.user_items (user_id, item_code) values (v_user, v_code) on conflict do nothing;
    v_dup := not found;
    if v_dup then
      update public.profiles set points = points + 10 where id = v_user;
      insert into public.point_events (user_id, amount, reason, bonus) values (v_user, 10, 'ガチャ（かぶり）', true);
    end if;
    insert into public.gacha_pulls (user_id, item_code, rarity, dup) values (v_user, v_code, v_rarity, v_dup);
    v_results := v_results || jsonb_build_array(jsonb_build_object('code', v_code, 'name', v_name, 'rarity', v_rarity, 'dup', v_dup));
  end loop;

  perform public.check_achievements(v_user);
  return jsonb_build_object('items', v_results, 'points', (select points from public.profiles where id = v_user));
end $$;

-- きせかえから購入できるのは、このガチャに入っていた文字・名前の飾りだけ。
create or replace function public.purchase_gacha_style(p_code text)
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_user uuid := auth.uid();
  v_item public.shop_items;
  v_points integer;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into v_item from public.shop_items
   where code = p_code and character_gacha and price > 0
     and category in ('text_font', 'text_style', 'name_deco', 'name_style');
  if not found then raise exception '購入できる飾りが見つかりません'; end if;
  select points into v_points from public.profiles where id = v_user for update;
  if exists (select 1 from public.user_items where user_id = v_user and item_code = p_code) then
    raise exception 'すでに持っています';
  end if;
  if v_points < v_item.price then raise exception 'ポイントが足りません'; end if;
  update public.profiles set points = points - v_item.price where id = v_user;
  insert into public.point_events (user_id, amount, reason) values (v_user, -v_item.price, '購入：' || v_item.name);
  insert into public.user_items (user_id, item_code) values (v_user, p_code);
  return v_points - v_item.price;
end $$;

revoke all on function public.pull_icon_gacha(integer), public.purchase_gacha_style(text) from public, anon;
grant execute on function public.pull_icon_gacha(integer), public.purchase_gacha_style(text) to authenticated;

commit;
