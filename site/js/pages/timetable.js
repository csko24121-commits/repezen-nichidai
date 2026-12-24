import { mascotCut, sb, state, html, mount, icon, showError, busy, openSheet, go, toast, confirmBox } from '../lib.js';
import { searchCourses, createCourse, boardIdForCourse } from './courses.js';

const DAYS = ['月', '火', '水', '木', '金', '土'];
const PERIODS = [1, 2, 3, 4, 5, 6, 7];

// 今の学期（4〜9月は前期、10〜3月は後期）
export function currentTerm(d = new Date()) {
  const m = d.getMonth() + 1;
  if (m >= 4 && m <= 9) return { year: d.getFullYear(), term: '前期' };
  return { year: m <= 3 ? d.getFullYear() - 1 : d.getFullYear(), term: '後期' };
}

let view = null;

// ほかの画面から「この年度・学期を開いて」と指定する
export function setTimetableView(year, term) { view = { year: Number(year), term }; }

export async function render(app) {
  if (!view) view = currentTerm();

  const draw = async () => {
    const { data: entries, error } = await sb.from('timetable_entries').select('*')
      .eq('year', view.year).eq('term', view.term);
    if (error) throw error;
    const at = (d, p) => entries.find((e) => e.day === d && e.period === p);

    mount(app, html`
      <div class="page-head peze-page-head tt-heading"><h2 id="tt-title">時間割</h2>${mascotCut('timetable')}</div>
      <div class="toolbar tt-toolbar">
        <select id="year" aria-label="年度">${[view.year - 1, view.year, view.year + 1].map((y) => html`<option value="${y}" ${y === view.year ? 'selected' : ''}>${y}年度</option>`)}</select>
        <div class="seg">
          ${['前期', '後期'].map((t) => html`<button data-term="${t}" class="${t === view.term ? 'on' : ''}">${t}</button>`)}
        </div>
      </div>
      <div class="tt" role="group" aria-labelledby="tt-title">
        <div class="tt-corner"></div>
        ${DAYS.map((d) => html`<div class="tt-day">${d}</div>`)}
        ${PERIODS.map((p) => html`
          <div class="tt-period">${p}</div>
          ${DAYS.map((day, di) => {
            const e = at(di + 1, p);
            const course = e ? e.course_name + (e.room ? '・教室 ' + e.room : '') : '授業を登録';
            const label = `${day}曜${p}限 ${course}`;
            return html`<button type="button" class="tt-cell ${e ? 'filled' : ''}" data-d="${di + 1}" data-p="${p}" aria-label="${label}" title="${label}">
              ${e ? html`<span class="tt-name">${e.course_name}</span>${e.room ? html`<span class="tt-room">${e.room}</span>` : ''}${e.course_id ? html`<span class="tt-link" aria-hidden="true">${icon('chat', 11)}</span>` : ''}` : ''}
            </button>`;
          })}`)}
      </div>
      <a class="btn big syl-entry" href="#/syllabus">${icon('search', 18)} シラバスから授業を登録</a>
      <p class="muted small">マスをタップすると授業や教室を入力・編集できます。時間割は自分だけに表示されます。</p>`);

    app.querySelector('#year').onchange = (e) => { view.year = Number(e.target.value); draw().catch(showError); };
    app.querySelectorAll('[data-term]').forEach((b) => { b.onclick = () => { view.term = b.dataset.term; draw().catch(showError); }; });
    app.querySelectorAll('.tt-cell').forEach((b) => {
      b.onclick = () => editSheet(Number(b.dataset.d), Number(b.dataset.p), at(Number(b.dataset.d), Number(b.dataset.p)), draw);
    });
  };
  await draw();
}

function editSheet(day, period, entry, redraw) {
  let courseId = entry?.course_id || null;
  openSheet(html`
    <h3>${DAYS[day - 1]}曜 ${period}限</h3>
    <form class="stack" autocomplete="off">
      <label class="field"><span>授業名</span><input name="course_name" maxlength="60" required value="${entry?.course_name || ''}"></label>
      <div class="suggest" id="sug"></div>
      <label class="field"><span>教室（任意）</span><input name="room" maxlength="30" value="${entry?.room || ''}"></label>
      <label class="field"><span>先生（任意）</span><input name="teacher" maxlength="30" value="${entry?.teacher || ''}"></label>
      <label class="field"><span>メモ（任意）</span><textarea name="memo" rows="2" maxlength="200">${entry?.memo || ''}</textarea></label>
      <label class="check"><input type="checkbox" name="link" ${entry && !entry.course_id ? '' : 'checked'}> この授業の掲示板とつなげる</label>
      <div class="row">
        <button class="btn" type="submit">保存</button>
        ${entry ? html`<button class="btn ghost danger-text" type="button" id="del">削除</button>` : ''}
      </div>
      ${entry?.course_id ? html`<button class="btn ghost" type="button" id="open">${icon('chat', 16)} この授業の掲示板を開く</button>` : ''}
    </form>`, (body, close) => {
    const f = body.querySelector('form');
    const sug = body.querySelector('#sug');
    let timer;
    f.elements.course_name.oninput = () => {
      courseId = null;
      clearTimeout(timer);
      timer = setTimeout(async () => {
        const text = f.elements.course_name.value.trim();
        if (text.length < 2) { mount(sug, ''); return; }
        try {
          const list = (await searchCourses(text)).slice(0, 5);
          mount(sug, list.map((c) => html`<button type="button" class="suggest-item" data-id="${c.id}" data-name="${c.name}" data-teacher="${c.teacher || ''}">${c.name}<span class="muted small"> ${c.teacher || ''} ${c.faculties?.name || ''}</span></button>`));
          sug.querySelectorAll('[data-id]').forEach((b) => {
            b.onclick = () => {
              courseId = Number(b.dataset.id);
              f.elements.course_name.value = b.dataset.name;
              if (b.dataset.teacher) f.elements.teacher.value = b.dataset.teacher;
              mount(sug, '');
            };
          });
        } catch (e) { showError(e); }
      }, 300);
    };

    f.onsubmit = async (e) => {
      e.preventDefault();
      await busy(f.querySelector('[type=submit]'), async () => {
        try {
          const name = f.elements.course_name.value.trim();
          const teacher = f.elements.teacher.value.trim();
          let cid = f.elements.link.checked ? courseId : null;
          if (f.elements.link.checked && !cid) {
            cid = await createCourse({ name, teacher, faculty_id: state.me.faculty_id });
          }
          const row = { course_name: name, room: f.elements.room.value.trim() || null, teacher: teacher || null,
                        memo: f.elements.memo.value.trim() || null, course_id: cid };
          const { error } = entry
            ? await sb.from('timetable_entries').update(row).eq('id', entry.id)
            : await sb.from('timetable_entries').insert({ ...row, year: view.year, term: view.term, day, period });
          if (error) throw error;
          close();
          toast('保存しました');
          await redraw();
        } catch (err) { showError(err); }
      });
    };
    const del = body.querySelector('#del');
    if (del) del.onclick = async () => {
      if (!confirmBox('この授業を時間割から消しますか？')) return;
      const { error } = await sb.from('timetable_entries').delete().eq('id', entry.id);
      if (error) return showError(error);
      close();
      await redraw();
    };
    const open = body.querySelector('#open');
    if (open) open.onclick = async () => { try { const bid = await boardIdForCourse(entry.course_id); close(); go('/b/' + bid); } catch (e) { showError(e); } };
  });
}
