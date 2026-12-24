begin;

-- ガチャで当たる投稿の文字。従来の呼び出しは従来の景品だけを対象にする。
create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean, p_include_text_rewards boolean)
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
   where (s.gacha_only or (p_avatar_only is true and s.avatar_gacha_only))
     and (not coalesce(p_avatar_only, false)
          or s.category in ('avatar_color', 'avatar_outfit', 'avatar_bg', 'avatar_frame', 'avatar_skin')
          or (p_include_text_rewards is true and s.category = 'text_style' and s.avatar_gacha_only));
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

revoke all on function public.pull_gacha(integer, boolean, boolean) from public, anon;
grant execute on function public.pull_gacha(integer, boolean, boolean) to authenticated;

create or replace function public.pull_gacha(p_count integer, p_avatar_only boolean)
returns jsonb language sql security definer set search_path = '' as $$
  select public.pull_gacha(p_count, p_avatar_only, false);
$$;

insert into public.shop_items (code, category, name, price, sort, rarity, gacha_only, avatar_gacha_only) values
  ('ts_arcade',    'text_style', 'レトロドット', 150, 20, 'R',   false, true),
  ('ts_manga',     'text_style', 'マンガ筆文字', 150, 21, 'SR',  false, true),
  ('ts_neon',      'text_style', 'ネオンサイン', 150, 22, 'SR',  false, true),
  ('ts_gold_leaf', 'text_style', '金箔レペゼン', 150, 23, 'SSR', false, true)
on conflict (code) do nothing;

notify pgrst, 'reload schema';

commit;
