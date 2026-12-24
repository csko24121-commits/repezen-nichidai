import { sb, state, html, mount, icon, showError, busy, go, toast } from '../lib.js';

// 授業を検索（時間割の画面でも使う）
export async function searchCourses(text) {
  const q = text.trim().replace(/[%_,()]/g, '');
  let req = sb.from('courses').select('id,name,teacher,faculty_id,faculties(name)').order('name').limit(30);
  if (q) req = req.or(`name.ilike.%${q}%,teacher.ilike.%${q}%`);
  const { data, error } = await req;
  if (error) throw error;
  return data;
}

// 授業を作る。同じ授業がすでにあればそれを返す
export async function createCourse({ name, teacher, faculty_id }) {
  const { data, error } = await sb.from('courses').insert({ name, teacher: teacher || null, faculty_id: faculty_id || null }).select('id').single();
  if (!error) return data.id;
  if (/duplicate key/.test(error.message)) {
    const { data: found } = await sb.from('courses').select('id,name,teacher,faculty_id').ilike('name', name.trim());
    const hit = (found || []).find((c) => (c.teacher || '') === (teacher || '').trim() && (c.faculty_id || null) === (faculty_id || null)) || (found || [])[0];
    if (hit) { toast('同じ授業がすでにあったので、そちらを使います'); return hit.id; }
  }
  throw error;
}

export async function boardIdForCourse(courseId) {
  const { data, error } = await sb.from('boards').select('id').eq('course_id', courseId).maybeSingle();
  if (error) throw error;
  return data?.id;
}

// 授業の掲示板を開く（見つからないときはお知らせを出す）
async function openCourseBoard(courseId) {
  const bid = await boardIdForCourse(courseId);
  if (!bid) { toast('この授業の掲示板が見つかりませんでした', 'error'); return; }
  go('/b/' + bid);
}

export async function render(app) {
  // 授業の掲示板さがしは、ホームの右の欄（スマホは「掲示板」ボタン）でできるので、このページは使わない
  // （ブラウザの「戻る」でここに来ても、ホームに移って検索欄を開く）
  try { sessionStorage.setItem('homeCourseSearch', '1'); } catch { /* 何もしない */ }
  location.replace('#/');
  return;
  mount(app, html`
    <div class="page-head"><a class="back" href="#/">${icon('back')}</a><h2>授業の掲示板</h2></div>
    <div class="search-box">${icon('search', 18)}<input id="q" placeholder="授業名・先生の名前で検索" autocomplete="off"></div>
    <div id="results" class="list"></div>
    <details class="card create-course">
      <summary>${icon('plus', 16)} 見つからないときは授業を追加</summary>
      <form class="stack" id="cf">
        <label class="field"><span>授業名</span><input name="name" maxlength="60" required></label>
        <label class="field"><span>先生（任意）</span><input name="teacher" maxlength="30"></label>
        <label class="field"><span>開講学部</span>
          <select name="faculty"><option value="">全学共通・不明</option>
            ${state.faculties.map((f) => html`<option value="${f.id}" ${f.id === state.me.faculty_id ? 'selected' : ''}>${f.name}</option>`)}
          </select></label>
        <button class="btn" type="submit">追加して掲示板を開く</button>
      </form>
    </details>`);

  const results = app.querySelector('#results');
  const show = async () => {
    const list = await searchCourses(app.querySelector('#q').value);
    mount(results, list.length ? list.map((c) => html`
      <button class="course-row" data-id="${c.id}">
        <b>${c.name}</b><span class="muted small">${c.teacher || ''} ${c.faculties?.name ? '・' + c.faculties.name : ''}</span>
      </button>`) : html`<p class="muted center">見つかりませんでした</p>`);
    results.querySelectorAll('[data-id]').forEach((b) => {
      b.onclick = async () => { try { await openCourseBoard(Number(b.dataset.id)); } catch (e) { showError(e); } };
    });
  };
  let timer;
  app.querySelector('#q').oninput = () => { clearTimeout(timer); timer = setTimeout(() => show().catch(showError), 300); };
  await show();

  const cf = app.querySelector('#cf');
  cf.onsubmit = async (e) => {
    e.preventDefault();
    await busy(cf.querySelector('button'), async () => {
      try {
        const id = await createCourse({ name: cf.elements.name.value.trim(), teacher: cf.elements.teacher.value.trim(), faculty_id: Number(cf.elements.faculty.value) || null });
        await openCourseBoard(id);
      } catch (err) { showError(err); }
    });
  };
}
