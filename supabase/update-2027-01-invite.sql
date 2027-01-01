-- =====================================================================
-- 友だち招待（2027-01）
--   ・1人に1つ招待コードを作り、招待リンク（?invite=コード）を友だちに送る
--   ・友だちがそのリンクから登録して、プロフィールと規約の同意まで終えたら
--     招待した人に 100pt、招待された人に 50pt（ボーナス扱い：1日の上限には数えない）
--   ・不正防止：登録して7日以内の人だけ／1人1回だけ／自分は不可／ポイントがもらえるのは1人1日10人まで
--   ・すでにある表は変えない。新しい表と処理を追加するだけ（何度実行しても同じ結果）
-- =====================================================================

-- 1. 招待コード（1人1つ）
create table if not exists public.invite_codes (
  user_id    uuid primary key references public.profiles(id) on delete cascade,
  code       text not null unique check (code ~ '^[A-Z2-9]{8}$'),
  created_at timestamptz not null default now()
);
alter table public.invite_codes enable row level security;
drop policy if exists invite_codes_read_own on public.invite_codes;
create policy invite_codes_read_own on public.invite_codes for select to authenticated
  using ((select auth.uid()) = user_id);
revoke all on public.invite_codes from anon, authenticated;
grant select on public.invite_codes to authenticated;

-- 2. だれがだれを招待したか（招待された人1人につき1行）
create table if not exists public.invites (
  invitee_id  uuid primary key references public.profiles(id) on delete cascade,
  inviter_id  uuid not null references public.profiles(id) on delete cascade,
  rewarded    boolean not null default false,
  created_at  timestamptz not null default now(),
  check (invitee_id <> inviter_id)
);
create index if not exists invites_inviter_idx on public.invites (inviter_id, created_at desc);
alter table public.invites enable row level security;
-- 見られるのは、招待した本人と招待された本人だけ
drop policy if exists invites_read_own on public.invites;
create policy invites_read_own on public.invites for select to authenticated
  using ((select auth.uid()) in (inviter_id, invitee_id));
revoke all on public.invites from anon, authenticated;
grant select on public.invites to authenticated;

-- 3. 自分の招待コード（なければ作る）と、招待した人数
create or replace function public.my_invite()
returns table (code text, invited integer, rewarded integer)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_code text;
  letters constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';   -- 見まちがえやすい I O 0 1 は使わない
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select ic.code into v_code from public.invite_codes ic where ic.user_id = me;
  while v_code is null loop
    v_code := '';
    for i in 1..8 loop
      v_code := v_code || substr(letters, 1 + floor(random() * length(letters))::int, 1);
    end loop;
    begin
      insert into public.invite_codes (user_id, code) values (me, v_code);
    exception when unique_violation then
      select ic.code into v_code from public.invite_codes ic where ic.user_id = me;   -- 同時に作られたとき・コードがかぶったとき
    end;
  end loop;
  return query
    select v_code,
           (select count(*)::int from public.invites i where i.inviter_id = me),
           (select count(*)::int from public.invites i where i.inviter_id = me and i.rewarded);
end $$;

-- 4. 招待コードを使う（登録を終えた直後に画面から呼ぶ）
--    返り値：'ok'（ポイントをもらった） / 'ok_no_reward'（記録したが、招待した人が今日の上限） /
--            'already'（もう使った） / 'old'（登録から7日すぎた） / 'invalid'（コードがない・自分のコード）
create or replace function public.claim_invite(p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  v_inviter uuid;
  v_today int;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  if exists (select 1 from public.invites where invitee_id = me) then return 'already'; end if;
  if (select created_at from public.profiles where id = me) < now() - interval '7 days' then return 'old'; end if;
  select ic.user_id into v_inviter from public.invite_codes ic where ic.code = upper(trim(coalesce(p_code, '')));
  if v_inviter is null or v_inviter = me then return 'invalid'; end if;
  if exists (select 1 from public.profiles where id = v_inviter and is_banned) then return 'invalid'; end if;

  select count(*) into v_today from public.invites
   where inviter_id = v_inviter and rewarded and created_at >= public.today_start_jst();

  insert into public.invites (invitee_id, inviter_id, rewarded) values (me, v_inviter, v_today < 10)
  on conflict (invitee_id) do nothing;
  if not found then return 'already'; end if;

  if v_today < 10 then
    perform public.grant_bonus_points(v_inviter, 100, '友だちを招待', 'invite:' || me::text);
    perform public.grant_bonus_points(me, 50, '招待されて登録', 'invited:' || me::text);
    return 'ok';
  end if;
  return 'ok_no_reward';
end $$;

revoke all on function public.my_invite(), public.claim_invite(text) from public, anon;
grant execute on function public.my_invite(), public.claim_invite(text) to authenticated;
