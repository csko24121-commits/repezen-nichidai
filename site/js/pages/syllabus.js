// 授業をさがす：公式シラバスから探して、自分の時間割に追加する
import { sb, state, html, mount, icon, showError, busy, openSheet, go, toast } from '../lib.js';
import { currentTerm, setTimetableView } from './timetable.js';

const DAYS = ['月', '火', '水', '木', '金', '土'];
const PAGE = 40;

// 画面を離れても条件を覚えておく
let f = null;

export function slotText(slots) {
  return (slots || []).map((s) => {
    const end = s.period + s.span - 1;
    return `${DAYS[s.day - 1]}${s.span > 1 ? `${s.period}-${end}` : s.period}`;
  }).join('・');
}

function gradeText(c) {
  if (!c.grade_min) return '';
  return c.grade_max && c.grade_max !== c.grade_min ? `${c.grade_min}〜${c.grade_max}年` : `${c.grade_min}年〜`;
}

function whenText(c) {
  if (c.slot_status === 'fixed' && c.slots.length) return slotText(c.slots);
  if (c.kind === 'intensive') return '集中講義（時限未確認）';
  if (c.kind === 'ondemand') return 'オンデマンド（時限未確認）';
  return '時限未確認';
}

export async function render(app) {
  const me = state.me;
  if (!f) {
    f = { faculty: me.faculty_id || state.faculties[0]?.id, dept: me.department_id || '', year: null, term: '',
          grade: me.grade || '', scope: 'all', q: '' };
  }
  let list = [];
  let total = 0;

  const loadYears = async () => {
    const { data, error } = await sb.rpc('syllabus_years', { p_faculty: Number(f.faculty) });
    if (error) throw error;
    return data || [];
  };

  const fetchPage = async (offset) => {
    const { data, error } = await sb.rpc('search_syllabus', {
      p_year: f.year, p_faculty: Number(f.faculty), p_department: f.dept ? Number(f.dept) : null,
      p_term: f.term || null, p_grade: f.grade ? Number(f.grade) : null, p_scope: f.scope,
      p_q: f.q || null, p_limit: PAGE, p_offset: offset,
    });
    if (error) throw error;
    return data || [];
  };

  const draw = async () => {
    const years = await loadYears();
    if (!years.some((y) => y.year === f.year)) f.year = years[0]?.year || null;
    list = f.year ? await fetchPage(0) : [];
    total = list[0]?.total || 0;
    paint(years);
  };

  const paint = (years) => {
    const depts = state.departments.filter((d) => d.faculty_id === Number(f.faculty));
    const mine = Number(f.faculty) === me.faculty_id && Number(f.dept || 0) === (me.department_id || 0);
    mount(app, html`
      <div class="page-head"><a class="back" href="#/timetable">${icon('back')}</a><h2>授業をさがす</h2></div>
      <p class="muted small">日本大学の公式シラバスから探して、時間割に追加できます。曜日・時限は公式に書いてあるものだけ使います。</p>
      <div class="syl-layout">
      <div class="card syl-filters">
        <div class="row2">
          <label class="field"><span>学部</span>
            <select id="fac">${state.faculties.map((x) => html`<option value="${x.id}" ${x.id === Number(f.faculty) ? 'selected' : ''}>${x.name}</option>`)}</select></label>
          <label class="field"><span>学科</span>
            <select id="dept"><option value="">学部全体</option>${depts.map((d) => html`<option value="${d.id}" ${d.id === Number(f.dept) ? 'selected' : ''}>${d.name}</option>`)}</select></label>
        </div>
        <div class="row2">
          <label class="field"><span>年度</span>
            <select id="year">${years.length ? years.map((y) => html`<option value="${y.year}" ${y.year === f.year ? 'selected' : ''}>${y.year}年度</option>`) : html`<option>データなし</option>`}</select></label>
          <label class="field"><span>学年</span>
            <select id="grade"><option value="">すべて</option>${[1, 2, 3, 4, 5, 6].map((g) => html`<option value="${g}" ${String(g) === String(f.grade) ? 'selected' : ''}>${g}年生が取れる</option>`)}</select></label>
        </div>
        <div class="seg seg-wide" id="term">${[['', 'すべて'], ['前期', '前期'], ['後期', '後期'], ['集中', '集中']].map(([v, l]) => html`<button data-v="${v}" class="${f.term === v ? 'on' : ''}">${l}</button>`)}</div>
        <div class="seg seg-wide" id="scope">${[['all', 'ぜんぶ'], ['major', '学科の専門'], ['common', '共通科目']].map(([v, l]) => html`<button data-v="${v}" class="${f.scope === v ? 'on' : ''}">${l}</button>`)}</div>
        <form id="sf" class="search-row"><input type="search" name="q" placeholder="授業名・先生の名前で検索" value="${f.q}" maxlength="40"><button class="btn small">${icon('search', 16)}</button></form>
        ${!mine ? html`<button class="linklike small" id="reset">自分の学部・学科に戻す</button>` : ''}
      </div>
      <div class="syl-results">
      ${!years.length ? html`
        <div class="card notice">
          <b>この学部の公式シラバスはまだ取り込めていません。</b>
          <p class="small">時間割のマスをタップすれば、自分で授業を登録できます。</p>
          <a class="btn small" href="#/timetable">時間割で手入力する</a>
        </div>` : html`
        <p class="muted small">${total}件${f.dept ? '（あなたの学科で取れる授業を先に表示）' : ''}</p>
        <div class="syl-list">${list.map(card)}</div>
        ${list.length < total ? html`<button class="btn ghost" id="more">もっと見る</button>` : ''}
        ${!list.length ? html`<p class="muted center">当てはまる授業がありません。条件を変えてみてね。</p>` : ''}`}
      </div></div>`);

    const re = () => draw().catch(showError);
    app.querySelector('#fac').onchange = (e) => { f.faculty = e.target.value; f.dept = ''; re(); };
    app.querySelector('#dept').onchange = (e) => { f.dept = e.target.value; re(); };
    app.querySelector('#year').onchange = (e) => { f.year = Number(e.target.value); re(); };
    app.querySelector('#grade').onchange = (e) => { f.grade = e.target.value; re(); };
    app.querySelectorAll('#term [data-v]').forEach((b) => { b.onclick = () => { f.term = b.dataset.v; re(); }; });
    app.querySelectorAll('#scope [data-v]').forEach((b) => { b.onclick = () => { f.scope = b.dataset.v; re(); }; });
    app.querySelector('#sf').onsubmit = (e) => { e.preventDefault(); f.q = e.target.elements.q.value.trim(); re(); };
    const reset = app.querySelector('#reset');
    if (reset) reset.onclick = () => { f.faculty = me.faculty_id; f.dept = me.department_id || ''; re(); };
    const more = app.querySelector('#more');
    if (more) more.onclick = () => busy(more, async () => {
      list = list.concat(await fetchPage(list.length));
      paint(years);
    });
    app.querySelectorAll('[data-add]').forEach((b) => {
      b.onclick = () => busy(b, () => addCourse(list.find((c) => c.id === Number(b.dataset.add))));
    });
    app.querySelectorAll('[data-manual]').forEach((b) => {
      b.onclick = () => manualSheet(list.find((c) => c.id === Number(b.dataset.manual)));
    });
  };

  const card = (c) => html`
    <div class="card syl-card ${c.for_me ? '' : 'not-mine'}">
      <div class="syl-tags">
        <span class="tag ${c.slot_status === 'fixed' ? 'tag-slot' : 'tag-unknown'}">${whenText(c)}</span>
        <span class="tag">${c.term_label || c.term}</span>
        ${gradeText(c) ? html`<span class="tag">${gradeText(c)}</span>` : ''}
        <span class="tag ${c.scope === 'major' ? 'tag-major' : ''}">${c.scope === 'major' ? (c.department_name || '学科') + 'の専門' : (c.category || '共通')}</span>
      </div>
      <b class="syl-name">${c.name}</b>
      <div class="muted small syl-meta">${c.teachers || '先生未掲載'}${c.room ? html` ・ ${c.room}` : ''}${c.credits ? html` ・ ${c.credits}単位` : ''}</div>
      ${c.note ? html`<div class="muted small syl-note">${c.note}</div>` : ''}
      <div class="syl-actions">
        ${c.slot_status === 'fixed' && ['前期', '後期', '通年'].includes(c.term)
          ? html`<button class="btn small" data-add="${c.id}">${icon('plus', 14)} 時間割に追加</button>`
          : html`<button class="btn small ghost" data-manual="${c.id}">${icon('plus', 14)} 曜日・時限を選んで登録</button>`}
        <a class="btn small ghost" href="${c.syllabus_url || c.source_url}" target="_blank" rel="noopener noreferrer">公式シラバス</a>
      </div>
    </div>`;

  await draw();
}

async function addCourse(c) {
  const { data, error } = await sb.rpc('add_syllabus_course', { p_course: c.id });
  if (error) return showError(error);
  if (data.conflicts?.length) {
    openSheet(html`
      <h3>予定が重なっています</h3>
      <p>「${c.name}」は追加していません（上書きしません）。</p>
      <ul class="clash">${data.conflicts.map((x) => html`<li>${x.term} ${DAYS[x.day - 1]}曜${x.period}限：${x.course_name}</li>`)}</ul>
      <p class="muted small">先に時間割からその授業を消すと追加できます。</p>
      <a class="btn" href="#/timetable" id="tt">時間割を見る</a>`, (body, close) => {
      body.querySelector('#tt').onclick = () => { setTimetableView(c.year || data.year, data.conflicts[0].term); close(); };
    });
    return;
  }
  if (!data.added && data.already) { toast('もう時間割に入っています'); return; }
  setTimetableView(data.year, data.terms[0]);
  toast(`時間割に追加しました（${data.terms.join('・')} ${slotText(c.slots)}）`);
}

function manualSheet(c) {
  const now = currentTerm();
  const year = c.year || now.year;
  openSheet(html`
    <h3>曜日・時限を選んで登録</h3>
    <p class="small"><b>${c.name}</b><br><span class="muted">${whenText(c)}${c.note ? html`<br>${c.note}` : ''}</span></p>
    <form class="stack">
      <div class="row2">
        <label class="field"><span>学期</span><select name="term">${['前期', '後期'].map((t) => html`<option ${t === (c.term === '後期' ? '後期' : now.term) ? 'selected' : ''}>${t}</option>`)}</select></label>
        <label class="field"><span>年度</span><input name="year" type="number" min="2020" max="2100" value="${year}"></label>
      </div>
      <div class="row2">
        <label class="field"><span>曜日</span><select name="day">${DAYS.map((d, i) => html`<option value="${i + 1}">${d}曜</option>`)}</select></label>
        <label class="field"><span>時限</span><select name="period">${[1, 2, 3, 4, 5, 6, 7].map((p) => html`<option>${p}</option>`)}</select></label>
      </div>
      <button class="btn" type="submit">登録する</button>
    </form>`, (body, close) => {
    const form = body.querySelector('form');
    form.onsubmit = (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        const v = { year: Number(form.elements.year.value), term: form.elements.term.value,
                    day: Number(form.elements.day.value), period: Number(form.elements.period.value) };
        const { data: hit } = await sb.from('timetable_entries').select('course_name')
          .eq('year', v.year).eq('term', v.term).eq('day', v.day).eq('period', v.period);
        if (hit?.length) { toast(`そのマスには「${hit[0].course_name}」が入っています（上書きしません）`); return; }
        const { error } = await sb.from('timetable_entries').insert({
          ...v, course_name: c.name.slice(0, 60), teacher: (c.teachers || '').split('、')[0].slice(0, 30) || null,
          room: (c.room || '').split('・')[0].slice(0, 30) || null, syllabus_course_id: c.id });
        if (error) return showError(error);
        close();
        setTimetableView(v.year, v.term);
        toast('時間割に登録しました');
      });
    };
  });
}
