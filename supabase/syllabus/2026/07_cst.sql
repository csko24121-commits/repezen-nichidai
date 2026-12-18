-- 自動生成ファイル（tools/syllabus/build_sql.py 2026）。手で直さないこと。
-- 先に supabase/update-2026-12-syllabus.sql を実行しておくこと。番号の順に実行する。何回流しても重複しません。
-- cst 2401〜2412件目 / 2412件  # source=https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App (KamokuData) + /syllabus/View/Index ; nendo=2026 ; fetched=2026-12-18T14:34:01.953Z
begin;
create temp table _imp (source text, year smallint, source_key text, faculty text, dept text, scope text, code text, name text, teachers text, term text, term_label text, kind text, grade_min smallint, grade_max smallint, category text, room text, credits text, note text, syllabus_url text, source_url text, slots jsonb, elig jsonb) on commit drop;
insert into _imp values
('cst', 2026, 'Z02A', '理工学部', null, 'common', 'Z02A', '日本国憲法 ★{I群}', '天野 聖悦', '後期', '後期オンデマンド', 'ondemand', 4, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / Ⅰ群/4年生以上履修可', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z02A&pageID=5843', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z02B', '理工学部', null, 'common', 'Z02B', '科学技術と人間 ★{III群}', '島村 修平', '後期', '後期オンデマンド', 'ondemand', 4, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / Ⅲ群/4年生以上履修可', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z02B&pageID=6073', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'O00B', '理工学部', null, 'common', 'O00B', '自主創造の基礎1 ★{再履修}', '武村 一雄', '前期', '前期オンデマンド', 'ondemand', 6, null, '全学共通教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 前期オンデマンド / 再履修用科目/令和3年度以前入学者のみ履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=O00B&pageID=5795', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'O00C', '理工学部', null, 'common', 'O00C', '自主創造の基礎2 ★{再履修}', '坂元 啓紀、柳 武司、沖 和磨', '後期', '後期オンデマンド', 'ondemand', 6, null, '全学共通教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 再履修用科目/令和3年度以前入学者のみ履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=O00C&pageID=5797', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'O00D', '理工学部', null, 'common', 'O00D', '日本を考える ★{再履修}', '米田 哲也、髙橋 亮輔、中村 文紀', '後期', '後期オンデマンド', 'ondemand', 6, null, '全学共通教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 再履修用科目/令和3年度以前入学者のみ履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=O00D&pageID=5798', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z00C', '理工学部', null, 'common', 'Z00C', '日本語Ⅰ(留) ★', '柳 武司', '前期', '前期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 前期オンデマンド / 外国人留学生のための設置科目/学生番号が偶数の学生が履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z00C&pageID=5939', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z00D', '理工学部', null, 'common', 'Z00D', '日本語Ⅰ(留) ★', '柳 武司', '前期', '前期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 前期オンデマンド / 外国人留学生のための設置科目/学生番号が奇数の学生が履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z00D&pageID=7961', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z00E', '理工学部', null, 'common', 'Z00E', '日本の科学技術(留) ★', '伊藤 賢一', '前期', '前期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 前期オンデマンド / 外国人留学生のための設置科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z00E&pageID=6104', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z01A', '理工学部', null, 'common', 'Z01A', 'スポーツⅠ ★{再履修}', '沖 和磨', '後期', '後期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 再履修用科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z01A&pageID=6010', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z01I', '理工学部', null, 'common', 'Z01I', '日本の文化(留) ★', '岸 規子', '後期', '後期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 外国人留学生のための設置科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z01I&pageID=5938', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z01K', '理工学部', null, 'common', 'Z01K', '日本語Ⅱ(留) ★', '柳 武司', '後期', '後期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 外国人留学生のための設置科目/学生番号が偶数の学生が履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z01K&pageID=5940', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb),
('cst', 2026, 'Z01L', '理工学部', null, 'common', 'Z01L', '日本語Ⅱ(留) ★', '柳 武司', '後期', '後期オンデマンド', 'ondemand', 1, null, '教養教育科目', null, null, '履修登録用のコマ: 土6（実際の日程は公式の掲示で確認） / 後期オンデマンド / 外国人留学生のための設置科目/学生番号が奇数の学生が履修できる科目', 'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo=2026&gakubu=1&jikanwariCD=Z01L&pageID=7962', 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App', '[]'::jsonb, '[]'::jsonb);

insert into public.syllabus_courses as c (source, year, source_key, faculty_id, department_id, scope, code, name, teachers,
  term, term_label, kind, grade_min, grade_max, category, room, credits, note, syllabus_url, source_url, slot_status, active, imported_at)
select i.source, i.year, i.source_key, f.id, d.id, i.scope, i.code, i.name, i.teachers, i.term, i.term_label, i.kind,
  i.grade_min, i.grade_max, i.category, i.room, i.credits, i.note, i.syllabus_url, i.source_url,
  case when jsonb_array_length(i.slots) > 0 then 'fixed' else 'unknown' end, true, now()
from _imp i join public.faculties f on f.name = i.faculty
left join public.departments d on d.faculty_id = f.id and d.name = i.dept
on conflict (source, year, source_key) do update set
  faculty_id = excluded.faculty_id, department_id = excluded.department_id, scope = excluded.scope, code = excluded.code,
  name = excluded.name, teachers = excluded.teachers, term = excluded.term, term_label = excluded.term_label, kind = excluded.kind,
  grade_min = excluded.grade_min, grade_max = excluded.grade_max, category = excluded.category, room = excluded.room,
  credits = excluded.credits, note = excluded.note, syllabus_url = excluded.syllabus_url, source_url = excluded.source_url,
  slot_status = excluded.slot_status, active = true, imported_at = now();

delete from public.syllabus_slots s using public.syllabus_courses c, _imp i
where s.course_id = c.id and c.source = i.source and c.year = i.year and c.source_key = i.source_key;
insert into public.syllabus_slots (course_id, day, period, span)
select c.id, (x->>0)::smallint, (x->>1)::smallint, (x->>2)::smallint
from _imp i join public.syllabus_courses c on c.source = i.source and c.year = i.year and c.source_key = i.source_key
cross join jsonb_array_elements(i.slots) x
on conflict do nothing;

delete from public.syllabus_course_departments s using public.syllabus_courses c, _imp i
where s.course_id = c.id and c.source = i.source and c.year = i.year and c.source_key = i.source_key;
insert into public.syllabus_course_departments (course_id, department_id)
select c.id, d.id
from _imp i join public.syllabus_courses c on c.source = i.source and c.year = i.year and c.source_key = i.source_key
cross join jsonb_array_elements_text(i.elig) e
join public.departments d on d.faculty_id = c.faculty_id and d.name = e
on conflict do nothing;
commit;
