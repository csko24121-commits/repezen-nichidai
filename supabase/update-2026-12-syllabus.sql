-- =====================================================================
--  レペゼン日大 「シラバス一覧 → 時間割に追加」機能（2026年12月）
--  ・追加だけなので、今のサイトは壊れません。何回実行しても大丈夫です。
--  ・このあと supabase/syllabus/<年度>.sql（授業データ）を実行します。
--  ※ 作業ブランチ用。本番への適用は運営者の確認後に行うこと。
-- =====================================================================

-- 1. 公式シラバスの授業（1行＝1つの開講クラス）
create table if not exists public.syllabus_courses (
  id            bigint generated always as identity primary key,
  source        text not null check (source ~ '^[a-z0-9_]{2,20}$'),   -- 取り込み元（cst=理工, chs=文理, eco=経済 など）
  year          smallint not null check (year between 2020 and 2100),
  source_key    text not null check (char_length(source_key) between 1 and 80), -- 取り込み元での授業の番号
  faculty_id    bigint not null references public.faculties(id) on delete cascade,
  department_id bigint references public.departments(id) on delete set null,  -- 開講した学科（学部共通なら空）
  scope         text not null default 'common' check (scope in ('major', 'common')), -- major=学科の専門科目 / common=共通科目
  code          text check (code is null or char_length(code) <= 40),
  name          text not null check (char_length(name) between 1 and 120),
  teachers      text check (teachers is null or char_length(teachers) <= 400),
  term          text not null check (term in ('前期', '後期', '通年', '集中', 'その他')),
  term_label    text check (term_label is null or char_length(term_label) <= 40),  -- 公式の表記（前期隔週 など）
  kind          text not null default 'regular' check (kind in ('regular', 'intensive', 'ondemand')),
  grade_min     smallint check (grade_min between 1 and 6),
  grade_max     smallint check (grade_max between 1 and 6),
  category      text check (category is null or char_length(category) <= 60),   -- 科目区分（専門教育科目 など）
  room          text check (room is null or char_length(room) <= 200),
  credits       text check (credits is null or char_length(credits) <= 10),
  note          text check (note is null or char_length(note) <= 400),
  syllabus_url  text check (syllabus_url is null or syllabus_url ~ '^https://'),
  source_url    text not null check (source_url ~ '^https://'),
  slot_status   text not null default 'unknown' check (slot_status in ('fixed', 'unknown')), -- fixed=曜日・時限が公式に確認できた
  active        boolean not null default true,     -- 取り直したときに公式から消えていたら false
  imported_at   timestamptz not null default now(),
  unique (source, year, source_key)
);
create index if not exists syllabus_courses_find_idx on public.syllabus_courses (year, faculty_id, term) where active;

-- 2. 曜日・時限（連続授業は span で何コマ続くか）
create table if not exists public.syllabus_slots (
  course_id bigint not null references public.syllabus_courses(id) on delete cascade,
  day       smallint not null check (day between 1 and 6),     -- 1=月 … 6=土
  period    smallint not null check (period between 1 and 7),
  span      smallint not null default 1 check (span between 1 and 4),
  primary key (course_id, day, period)
);

-- 3. 受講できる学科（行がなければ、その学部の全学科が対象）
create table if not exists public.syllabus_course_departments (
  course_id     bigint not null references public.syllabus_courses(id) on delete cascade,
  department_id bigint not null references public.departments(id) on delete cascade,
  primary key (course_id, department_id)
);
create index if not exists syllabus_course_departments_dept_idx on public.syllabus_course_departments (department_id);

-- 4. 時間割のマスがどの公式授業から来たか（追加だけ）
alter table public.timetable_entries
  add column if not exists syllabus_course_id bigint references public.syllabus_courses(id) on delete set null;
grant insert (syllabus_course_id) on public.timetable_entries to authenticated;

-- 5. 読み取りだけ許可（書き込みは管理者がSQLで取り込むときだけ）
alter table public.syllabus_courses enable row level security;
alter table public.syllabus_slots enable row level security;
alter table public.syllabus_course_departments enable row level security;
drop policy if exists syllabus_courses_read on public.syllabus_courses;
create policy syllabus_courses_read on public.syllabus_courses for select to authenticated using (true);
drop policy if exists syllabus_slots_read on public.syllabus_slots;
create policy syllabus_slots_read on public.syllabus_slots for select to authenticated using (true);
drop policy if exists syllabus_course_departments_read on public.syllabus_course_departments;
create policy syllabus_course_departments_read on public.syllabus_course_departments for select to authenticated using (true);
revoke all on public.syllabus_courses, public.syllabus_slots, public.syllabus_course_departments from anon, authenticated;
grant select on public.syllabus_courses, public.syllabus_slots, public.syllabus_course_departments to authenticated;

-- 6. 授業さがし（自分の学科の授業を先に並べる）
--    p_scope: 'major'=学科の専門 / 'common'=共通・学部全体 / 'all'
drop function if exists public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int);
create or replace function public.search_syllabus(
  p_year smallint, p_faculty bigint, p_department bigint default null,
  p_term text default null, p_grade smallint default null, p_scope text default 'all',
  p_q text default null, p_limit int default 50, p_offset int default 0)
returns table (
  id bigint, year smallint, name text, teachers text, term text, term_label text, kind text,
  grade_min smallint, grade_max smallint, scope text, category text, room text, credits text,
  note text, syllabus_url text, source_url text, slot_status text, department_name text,
  for_me boolean, slots jsonb, total bigint)
language sql stable security invoker set search_path = '' as $$
  with base as (
    select c.*,
      (p_department is not null and (c.department_id = p_department
        or exists (select 1 from public.syllabus_course_departments x where x.course_id = c.id and x.department_id = p_department))) as dept_hit,
      not exists (select 1 from public.syllabus_course_departments x where x.course_id = c.id) as faculty_wide
    from public.syllabus_courses c
    where c.active and c.year = p_year and c.faculty_id = p_faculty
      and (p_term is null or c.term = p_term or (p_term in ('前期', '後期') and c.term = '通年'))
      and (p_grade is null or c.grade_min is null or c.grade_min <= p_grade)
      and (coalesce(btrim(p_q), '') = '' or c.name ilike '%' || btrim(p_q) || '%' or c.teachers ilike '%' || btrim(p_q) || '%'
           or c.code ilike btrim(p_q) || '%')
  ), picked as (
    select b.* from base b
    where case coalesce(p_scope, 'all')
            when 'major'  then b.scope = 'major' and (p_department is null or b.department_id = p_department)
            when 'common' then b.scope = 'common' and (p_department is null or b.dept_hit or b.faculty_wide)
            else (p_department is null or b.dept_hit or b.faculty_wide or b.scope = 'common') end
  )
  select p.id, p.year, p.name, p.teachers, p.term, p.term_label, p.kind, p.grade_min, p.grade_max, p.scope, p.category,
         p.room, p.credits, p.note, p.syllabus_url, p.source_url, p.slot_status, d.name,
         (p.dept_hit or p.faculty_wide),
         coalesce((select jsonb_agg(jsonb_build_object('day', s.day, 'period', s.period, 'span', s.span) order by s.day, s.period)
                   from public.syllabus_slots s where s.course_id = p.id), '[]'::jsonb),
         count(*) over ()
  from picked p left join public.departments d on d.id = p.department_id
  order by (p.scope = 'major' and p.department_id = p_department) desc, (p.dept_hit or p.faculty_wide) desc,
           p.grade_min nulls last, p.name, p.id
  limit least(greatest(p_limit, 1), 100) offset greatest(p_offset, 0);
$$;

-- どの年度のデータがあるか（年度の選択肢用）
create or replace function public.syllabus_years(p_faculty bigint)
returns table (year smallint, courses bigint)
language sql stable security invoker set search_path = '' as $$
  select c.year, count(*) from public.syllabus_courses c where c.active and c.faculty_id = p_faculty group by c.year order by c.year desc;
$$;

-- 7. 公式の曜日・時限で、自分の時間割にまとめて追加する
--    重なる予定があれば何も追加せず、重なったマスを返す（上書きしない）
create or replace function public.add_syllabus_course(p_course bigint)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.syllabus_courses; terms text[]; conflicts jsonb; added int := 0; already int := 0;
begin
  if not public.me_active() then raise exception 'ログインが必要です'; end if;
  select * into c from public.syllabus_courses where id = p_course and active;
  if not found then raise exception '授業が見つかりません'; end if;
  if c.slot_status <> 'fixed' or not exists (select 1 from public.syllabus_slots where course_id = c.id) then
    raise exception '曜日・時限が未確認の授業です。時間割のマスを選んで手入力してください';
  end if;
  terms := case c.term when '通年' then array['前期', '後期'] when '前期' then array['前期'] when '後期' then array['後期'] end;
  if terms is null then raise exception '学期が決まっていない授業です。手入力してください'; end if;

  drop table if exists _cells;
  create temp table _cells on commit drop as
    select t.term, s.day, (s.period + g.k)::smallint as period
    from unnest(terms) as t(term)
    cross join public.syllabus_slots s
    cross join lateral generate_series(0, s.span - 1) as g(k)
    where s.course_id = c.id and s.period + g.k <= 7;

  select jsonb_agg(jsonb_build_object('term', e.term, 'day', e.day, 'period', e.period, 'course_name', e.course_name) order by e.term, e.day, e.period)
    into conflicts
  from public.timetable_entries e join _cells x on x.term = e.term and x.day = e.day and x.period = e.period
  where e.user_id = auth.uid() and e.year = c.year and e.syllabus_course_id is distinct from c.id;
  if conflicts is not null then
    return jsonb_build_object('added', 0, 'conflicts', conflicts);
  end if;

  select count(*) into already from public.timetable_entries e join _cells x on x.term = e.term and x.day = e.day and x.period = e.period
  where e.user_id = auth.uid() and e.year = c.year;

  insert into public.timetable_entries (user_id, year, term, day, period, course_name, room, teacher, syllabus_course_id)
  select auth.uid(), c.year, x.term, x.day, x.period, left(c.name, 60), nullif(left(split_part(c.room, '・', 1), 30), ''), nullif(left(split_part(c.teachers, '、', 1), 30), ''), c.id
  from _cells x
  on conflict (user_id, year, term, day, period) do nothing;
  get diagnostics added = row_count;
  return jsonb_build_object('added', added, 'already', already, 'conflicts', '[]'::jsonb, 'year', c.year, 'terms', to_jsonb(terms));
end $$;

revoke all on function public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int) from public, anon;
revoke all on function public.syllabus_years(bigint) from public, anon;
revoke all on function public.add_syllabus_course(bigint) from public, anon;
grant execute on function public.search_syllabus(smallint, bigint, bigint, text, smallint, text, text, int, int),
  public.syllabus_years(bigint), public.add_syllabus_course(bigint) to authenticated;

-- 完了！
