#!/usr/bin/env python3
"""公式シラバスの生データ（data/syllabus/<年度>/repezen_*_<年度>.txt）から
Supabase に流し込む SQL（supabase/syllabus/<年度>/NN_*.sql と 99_finish.sql）を作る。

使い方:  python3 tools/syllabus/build_sql.py 2026
  - 同じ年度を何回取り直して流しても、授業は重複しない（取り込み元＋年度＋授業番号で上書き）
  - 授業のIDは変わらないので、学生が登録済みの時間割は消えない
  - 公式から消えた授業は active=false になり、検索に出なくなる（時間割のマスは残る）
  - 曜日・時限は公式に書いてあるものだけ入れる。推測では埋めない
"""
import json
import re
import sys
import unicodedata
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
DAYS = '月火水木金土'


def nfkc(s):
    """半角カナ・全角英数だけを直す（Ⅰ・Ⅱ や 﨑 などの公式表記はそのまま残す）"""
    s = re.sub(r'[\uff61-\uff9f]+', lambda m: unicodedata.normalize('NFKC', m[0]), s or '')
    s = re.sub(r'[\uff01-\uff5e]', lambda m: unicodedata.normalize('NFKC', m[0]), s)
    return s.strip()


def person(s):
    return re.sub(r'[\s\u3000]+', ' ', nfkc(s)).strip() or None


def read(path):
    meta, rows = '', []
    for line in path.read_text(encoding='utf-8').splitlines():
        if line.startswith('#'):
            meta = line
            continue
        if line.strip():
            rows.append(line.split('\t'))
    return meta, rows


def merge_slots(cells):
    """[(day, period)] → [(day, period, span)]（同じ曜日で続くコマは1つにまとめる）"""
    out = []
    for d, p in sorted(set(cells)):
        if out and out[-1][0] == d and out[-1][1] + out[-1][2] == p:
            out[-1] = (d, out[-1][1], out[-1][2] + 1)
        else:
            out.append((d, p, 1))
    return [(d, p, min(s, 4)) for d, p, s in out]


# ---------------------------------------------------------------- 理工学部
CST_TERM = {  # 履修期区分 → (学期, 種類)
    '11': ('通年', 'regular'), '12': ('通年', 'regular'), '13': ('集中', 'intensive'), '14': ('集中', 'intensive'),
    '21': ('前期', 'regular'), '22': ('前期', 'regular'), '23': ('集中', 'intensive'), '28': ('前期', 'ondemand'),
    '31': ('後期', 'regular'), '32': ('後期', 'regular'), '36': ('集中', 'intensive'), '37': ('集中', 'intensive'),
    '38': ('後期', 'ondemand'),
}
CST_TOP = 'https://www.kyoumu.cst.nihon-u.ac.jp/timetable/App'


def cst(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_cst_{year}.txt')
    dept_codes, groups = {}, {}
    names = {}
    for r in rows:
        if r[0] == 'D':
            dept_codes[r[1]] = set(filter(None, r[2].split(',')))
        elif r[0] == 'R':
            groups.setdefault(r[1], []).append(r)
            if r[4] != '99':
                names[r[4]] = r[5]
    out = []
    for code, rs in groups.items():
        r = rs[0]
        (_, _, name, bikou, gakka, gakka_name, kbn, kbn_name, gakunen, day, period, span, kousya,
         room, teachers, seti, kamoku_kbn, tokki, page_id) = (r + [''] * 19)[:19]
        term, kind = CST_TERM.get(kbn, ('その他', 'regular'))
        cells = []
        for x in rs:
            d, p, s = int(x[9]), int(x[10]), int(x[11] or 1)
            cells += [(d, p + k) for k in range(s)]
        fixed = kind == 'regular' and term in ('前期', '後期', '通年')
        notes = []
        if not fixed:
            notes.append('履修登録用のコマ: ' + '・'.join(f'{DAYS[d - 1]}{p}' for d, p, _ in merge_slots(cells)) + '（実際の日程は公式の掲示で確認）')
        if kbn_name not in ('前期', '後期', '年間'):
            notes.append(nfkc(kbn_name))
        if tokki:
            notes.append(nfkc(tokki))
        rooms = '・'.join(x for x in nfkc(room).split('・') if x and not re.fullmatch(r'0+', x)) or None
        elig = sorted(names[g] for g, codes in dept_codes.items() if g != '99' and code in codes and g in names)
        major = seti.startswith('学科配当') and gakka != '99'
        out.append(dict(
            source='cst', year=year, source_key=code, faculty='理工学部',
            dept=gakka_name if gakka != '99' else None, scope='major' if major else 'common',
            code=code, name=(nfkc(name) + (' ' + nfkc(bikou) if bikou else ''))[:120],
            teachers=person(teachers.replace('・', '、')), term=term, term_label=nfkc(kbn_name), kind=kind,
            grade_min=int(gakunen) if gakunen.isdigit() and 1 <= int(gakunen) <= 6 else None, grade_max=None,
            category=nfkc(kamoku_kbn) or None, room=rooms, credits=None, note=' / '.join(notes)[:400] or None,
            syllabus_url=(f'https://www.kyoumu.cst.nihon-u.ac.jp/syllabus/page/Publication/course/?setiNendo={year}'
                          f'&gakubu=1&jikanwariCD={code}&pageID={page_id}') if page_id else None,
            source_url=CST_TOP, slots=merge_slots(cells) if fixed else [], elig=elig))
    return meta, out


# ---------------------------------------------------------------- 経済学部
ECO_SEARCH = 'https://ecolink.eco.nihon-u.ac.jp/lcu-web/SC_06001B00_21/init'


def eco(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_eco_{year}.txt')
    out, seen = [], set()
    for r in rows:
        title, cat, code, name, teacher, grade, klass, term, slot = (r + [''] * 9)[:9]
        if cat != '経済学部' or not title.startswith(str(year)):
            continue
        key = f'{code}-{klass}-{term}'
        if key in seen:
            continue
        seen.add(key)
        cells, ok = [], bool(slot)
        for part in re.split(r'[、,・\s]+', nfkc(slot)):
            m = re.fullmatch(r'([月火水木金土])(\d)', part)
            if m:
                cells.append((DAYS.index(m[1]) + 1, int(m[2])))
            elif part:
                ok = False
        fixed = ok and bool(cells) and term in ('前期', '後期', '通年')
        g = re.match(r'(\d)', nfkc(grade))
        out.append(dict(
            source='eco', year=year, source_key=key, faculty='経済学部', dept=None, scope='common',
            code=code, name=nfkc(name)[:120] + (f'（{klass}）' if klass and klass != '01' else ''),
            teachers=person(teacher), term=term if term in ('前期', '後期', '通年') else 'その他', term_label=term,
            kind='regular', grade_min=int(g[1]) if g else None, grade_max=None, category=None, room=None, credits=None,
            note=f'公式シラバス検索で科目コード「{code}」を入れると詳細が見られます',
            syllabus_url=None, source_url=ECO_SEARCH, slots=merge_slots(cells) if fixed else [], elig=[]))
    return meta, out


# ---------------------------------------------------------------- 文理学部（曜日・時限は公開されていない）
CHS_DEPTS = ['哲学科', '史学科', '国文学科', '中国語中国文化学科', '英文学科', 'ドイツ文学科', '社会学科', '社会福祉学科',
             '教育学科', '体育学科', '心理学科', '地理学科', '地球科学科', '数学科', '情報科学科', '物理学科', '生命科学科', '化学科']


def chs(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_chs_{year}.txt')
    out = []
    for r in rows:
        url, name, teacher, credits, term_raw, grade, group, kubun, form, req, cats = (r + [''] * 11)[:11]
        if term_raw == '開講なし':
            continue
        key = re.search(r'syllabus(\d+)\.html', url)
        if not key:
            continue
        t = nfkc(term_raw)
        term = t if t in ('前期', '後期', '通年') else ('集中' if '集中' in t else 'その他')
        kind = 'intensive' if term == '集中' else ('ondemand' if 'オンデマンド' in form else 'regular')
        nums = [int(x) for x in re.findall(r'\d', nfkc(grade))]
        catlist = [c for c in cats.split('|') if c]
        elig = sorted({c for c in catlist if c in CHS_DEPTS} | ({group} if group in CHS_DEPTS else set()))
        major = group in CHS_DEPTS
        notes = [x for x in (nfkc(form) if form and form != '対面授業' else '', nfkc(req) and f'履修区分: {nfkc(req)}') if x]
        out.append(dict(
            source='chs', year=year, source_key=key[1], faculty='文理学部', dept=group if major else None,
            scope='major' if major else 'common', code=None, name=re.sub(r'\s+', ' ', nfkc(name))[:120],
            teachers=person(teacher), term=term, term_label=t, kind=kind,
            grade_min=min(nums) if nums else None, grade_max=max(nums) if len(nums) > 1 else None,
            category=nfkc(group) or None, room=None, credits=nfkc(credits) or None, note=' / '.join(notes)[:400] or None,
            syllabus_url=url if url.startswith('https://') else None,
            source_url='https://syllabus.chs.nihon-u.ac.jp/bunri.html', slots=[], elig=elig if major else []))
    return meta, out


# ---------------------------------------------------------------- 法学部（一覧に曜日・時限が載っていない）
LAW_SEARCH = 'https://syllabus.law.nihon-u.ac.jp/law/SDT_SSC.aspx?n=4'
LAW_DEPTS = {'法律': '法律学科', '政経': '政治経済学科', '新聞': '新聞学科', '経営法': '経営法学科', '公共政策': '公共政策学科'}
LAW_NIGHT = '法律学科（第二部）'


def law(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_law_{year}.txt')
    out = []
    for r in rows:
        sid, name, teacher, part, term_raw, credits, area = (r + [''] * 7)[:7]
        day, night = '①' in part, '②' in part  # ①=第一部（昼） ②=第二部（夜）
        labels = area.split()
        majors = [x for x in labels if x in LAW_DEPTS]
        # 受講できる学科。第二部は法律学科だけなので、②の授業は法律学科（第二部）を対象にする
        elig = [LAW_DEPTS[x] for x in (majors or LAW_DEPTS)] if day else []
        if night:
            elig.append(LAW_NIGHT)
        if not majors and day == night:
            elig = []  # 学部全体
        one = len(majors) == 1 and (day or majors == ['法律'])  # 1学科だけの科目＝その学科の専門
        t = nfkc(term_raw)
        note = {(True, False): '第一部の授業', (False, True): '第二部の授業', (True, True): '第一部・第二部の授業'}.get((day, night))
        out.append(dict(
            source='law', year=year, source_key=sid, faculty='法学部', dept=elig[0] if one else None,
            scope='major' if one else 'common', code=None, name=nfkc(name)[:120], teachers=person(teacher),
            term=t if t in ('前期', '後期', '通年') else 'その他', term_label=t, kind='regular',
            grade_min=None, grade_max=None, category='・'.join(labels) or None, room=None, credits=nfkc(credits) or None,
            note=note, syllabus_url=f'https://syllabus.law.nihon-u.ac.jp/law/SDT_SVV.aspx?id={sid}&n=4',
            source_url=LAW_SEARCH, slots=[], elig=elig))
    return meta, out


# ---------------------------------------------------------------- 薬学部（公式シラバスPDF。曜日・時限は載っていない）
PHA_PAGE = 'https://www.pha.nihon-u.ac.jp/media/R8-05-1.pdf'  # シラバスPDFを案内している公式ページ（PDF本体は114MBあるため直接は開かせない）


def pha(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_pha_{year}.txt')
    out = []
    for page, code, name, grade, term, credits, cat, req, teacher in rows:
        practice = name == '薬学実務実習'  # 病院・薬局での実習。毎週のコマではない
        out.append(dict(
            source='pha', year=year, source_key=f'{code}-{term}', faculty='薬学部', dept='薬学科', scope='major', code=code,
            name=nfkc(name), teachers=person(teacher), term='通年' if practice else term, term_label=term,
            kind='intensive' if practice else 'regular', grade_min=int(grade), grade_max=int(grade),
            category=f'{cat}（{req}）', room=None, credits=credits, note=f'担当者は科目責任者です。公式シラバスPDFの{page}ページ',
            syllabus_url=None, source_url=PHA_PAGE, slots=[], elig=['薬学科']))
    return meta, out


# ---------------------------------------------------------------- 工学部（ポータルの「一般の方」用シラバス照会。曜日・時限あり）
ENG_PAGE = 'https://www.ce.nihon-u.ac.jp/education/syllabus/'
ENG_DEPTS = {'1': '土木工学科', '2': '建築学科', '3': '機械工学科', '4': '電気電子工学科', '5': '生命応用化学科', '6': '情報工学科'}


def eng(year):
    meta, rows = read(ROOT / f'data/syllabus/{year}/repezen_eng_{year}.txt')
    out = []
    for r in rows:
        code, name, teacher, slot, kubun, term_raw, credits, grades = (r + [''] * 8)[:8]
        # 授業番号の先頭：G1〜G6=学科、GK=教職課程。続く番号が 1001〜1099 は教養・基礎、1101〜 は学科の専門
        dept = ENG_DEPTS.get(code[1])
        major = bool(dept) and code[4] != '0'
        first, second = '前学期' in term_raw, '後学期' in term_raw
        term = '通年' if first and second else '前期' if first else '後期' if second else 'その他'
        kind = 'intensive' if kubun in ('集中講義', '実習') else 'regular'
        cells = [(DAYS.index(d) + 1, int(p)) for d, p in re.findall(r'([月火水木金土])(\d)', slot)]
        if len(cells) != len(slot.split()):
            raise ValueError(f'曜日・時限を読めません: {r}')
        g = [int(x) for x in grades.split(',') if x]
        notes = []
        if kubun != '週間授業':
            notes.append(kubun)
        if dept and not major:
            notes.append(f'{dept}で開講')
        if not dept:
            notes.append('受けられる学科は公式シラバスで確認')
        notes.append('公式シラバス照会で授業名を入れると詳細が見られます')
        out.append(dict(
            source='eng', year=year, source_key=code, faculty='工学部', dept=dept, scope='major' if major else 'common',
            code=code, name=nfkc(name)[:120], teachers=person(teacher.replace('／', '、')),
            term='集中' if kind == 'intensive' else term, term_label=('通年' if term == '通年' else term) if kind == 'regular' else kubun,
            kind=kind, grade_min=min(g) if g else None, grade_max=max(g) if len(g) > 1 else None,
            category=None if major else ('教養・基礎科目' if dept else '教職課程科目'), room=None,
            credits=nfkc(credits).replace('単位', '') or None, note=' / '.join(notes),
            syllabus_url=None, source_url=ENG_PAGE, slots=merge_slots(cells) if kind == 'regular' else [], elig=[dept] if dept else []))
    return meta, out


SOURCES = {'cst': cst, 'chs': chs, 'eco': eco, 'law': law, 'pha': pha, 'eng': eng}
COLS = ['source', 'year', 'source_key', 'faculty', 'dept', 'scope', 'code', 'name', 'teachers', 'term', 'term_label',
        'kind', 'grade_min', 'grade_max', 'category', 'room', 'credits', 'note', 'syllabus_url', 'source_url']


def lit(v):
    if v is None:
        return 'null'
    if isinstance(v, (int, float)):
        return str(v)
    return "'" + str(v).replace("'", "''") + "'"


CHUNK = 400  # 1ファイルあたりの授業数（Supabase に一度に送れる大きさに収める）


def upsert_sql(src, year, recs):
    vals = ',\n'.join('(' + ', '.join([lit(r[c]) for c in COLS] + [lit(json.dumps(r['slots'])) + '::jsonb',
                                                                    lit(json.dumps(r['elig'], ensure_ascii=False)) + '::jsonb']) + ')'
                      for r in recs)
    return f"""begin;
create temp table _imp (""" + ', '.join(f'{c} {"smallint" if c in ("year", "grade_min", "grade_max") else "text"}' for c in COLS) + f""", slots jsonb, elig jsonb) on commit drop;
insert into _imp values
{vals};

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
"""


def build(year):
    outdir = ROOT / f'supabase/syllabus/{year}'
    outdir.mkdir(parents=True, exist_ok=True)
    for old in outdir.glob('*.sql'):
        old.unlink()
    head = (f'-- 自動生成ファイル（tools/syllabus/build_sql.py {year}）。手で直さないこと。\n'
            '-- 先に supabase/update-2026-12-syllabus.sql を実行しておくこと。番号の順に実行する。何回流しても重複しません。\n')
    summary, n, finish = {}, 0, []
    for src, fn in SOURCES.items():
        path = ROOT / f'data/syllabus/{year}/repezen_{src}_{year}.txt'
        if not path.exists():
            continue
        meta, recs = fn(year)
        summary[src] = dict(courses=len(recs), fixed=sum(1 for r in recs if r['slots']), meta=meta)
        for i in range(0, len(recs), CHUNK):
            n += 1
            (outdir / f'{n:02d}_{src}.sql').write_text(head + f'-- {src} {i + 1}〜{min(i + CHUNK, len(recs))}件目 / {len(recs)}件  {meta}\n'
                                                     + upsert_sql(src, year, recs[i:i + CHUNK]), encoding='utf-8')
        keys = ', '.join(lit(r['source_key']) for r in recs)
        finish.append(f"-- {src}: 今回の公式データにない授業は検索に出さない（時間割のマスは残る）\n"
                      f"update public.syllabus_courses set active = false where source = '{src}' and year = {year} and active\n"
                      f"  and source_key <> all (array[{keys}]::text[]);")
    (outdir / '99_finish.sql').write_text(head + 'begin;\n' + '\n'.join(finish) + '\ncommit;\n', encoding='utf-8')
    return outdir, summary


if __name__ == '__main__':
    y = int(sys.argv[1]) if len(sys.argv) > 1 else 2026
    path, summary = build(y)
    print(path)
    for k, v in summary.items():
        print(k, v['courses'], '件（曜日・時限あり', v['fixed'], '件）')
