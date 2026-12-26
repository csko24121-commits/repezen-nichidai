// ホーム：Twitterのように投稿が並ぶ。
// 上の小さなタブ（全体・学部・学科）と、右（スマホは右上）の「最近見た掲示板」「授業の掲示板をさがす」で、
// このページのまま表示する掲示板を切り替える
import { sb, state, html, mount, icon, myPostableBoards, allBoard, askSheet, showError, busy, toast, recentBoards, rememberBoard, pinnedBoards, togglePin } from '../lib.js';
import { currentTerm } from './timetable.js';
import { searchCourses, boardIdForCourse, createCourse } from './courses.js';
import { renderTimeline, destroy as destroyTimeline } from './questions.js';

const CAMPUS_TOPIC = {
  question: '空きコマが1時間あったら、キャンパスの近くでどこに行く？',
  tag: '空きコマの過ごし方',
};

let current = null;    // いま表示している掲示板 { id, name }。null は「全体」
let tabs = [];         // [{ key, label, title, board }] 全体・学部・学科
let closeSheet = null;
let searchTimer = null;

export function destroy() {
  closeSheet?.();
  closeSheet = null;
  clearTimeout(searchTimer);
  destroyTimeline();
}

export async function render(app) {
  current = null;
  // ほかの画面から「この掲示板を見せて」と頼まれていたら、その掲示板を表示する
  try {
    const pending = JSON.parse(sessionStorage.getItem('homeBoard') || 'null');
    sessionStorage.removeItem('homeBoard');
    if (pending?.id) current = { id: Number(pending.id), name: String(pending.name || '') };
  } catch { /* 何もしない */ }
  tabs = [{ key: 'all', label: '全体', title: '全体（日大生みんな）', board: null }];
  mount(app, html`
    <div class="home-x">
      <div class="home-x-main">
        <div class="home-x-top">
          <div class="home-x-current" data-home-current></div>
          <div class="home-x-tabs" role="tablist" aria-label="表示する掲示板" data-home-tabs></div>
          <a class="home-x-tool home-x-only-narrow" href="#/questions" aria-label="投稿を検索">${icon('search', 18)}</a>
          <details class="home-x-boards home-x-only-narrow" data-home-menu>
            <summary class="home-x-tool">掲示板</summary>
            <div class="home-x-panel" data-home-boards></div>
          </details>
        </div>
        <section class="home-topic" aria-labelledby="campus-topic" data-home-topic ${current ? 'hidden' : ''}>
          <div>
            <h2 id="campus-topic">日大の話題</h2>
            <p>${CAMPUS_TOPIC.question}</p>
          </div>
          <div class="home-topic-actions">
            <a class="linklike small" href="#/questions?${new URLSearchParams({ q: CAMPUS_TOPIC.tag })}">みんなの回答</a>
            <button class="btn small ghost" type="button" data-topic-compose>この話題で投稿</button>
          </div>
        </section>
        <div id="home-stream"></div>
      </div>
      <aside class="home-x-side" aria-label="掲示板と検索">
        <a class="home-x-search" href="#/questions">${icon('search', 16)}<span>投稿を検索</span></a>
        <section class="home-x-card" data-home-boards></section>
      </aside>
      <button class="btn home-compose" id="home-compose" type="button" aria-label="投稿する">
        ${icon('plus', 26)}
      </button>
    </div>`);

  const compose = app.querySelector('#home-compose');
  const topicCompose = app.querySelector('[data-topic-compose]');
  const openComposer = (button, selectedBoard, draft) => busy(button, async () => {
    try {
      const board = selectedBoard || await allBoard();
      if (!button.isConnected || button.closest('[hidden]')) return;
      destroy();
      closeSheet = askSheet([board], board.id, undefined, { chooseCategory: false, draft });
    } catch (error) { showError(error); }
  });
  compose.onclick = () => openComposer(compose, current);
  topicCompose.onclick = () => openComposer(topicCompose, null, {
    title: `【${CAMPUS_TOPIC.tag}】`, body: 'キャンパス：\nおすすめ：',
  });

  // タブ・最近見た掲示板・検索結果のクリック（ページは移動しない）
  const root = app.querySelector('.home-x');
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { const tab = tabs.find((x) => x.key === t.dataset.tab); if (tab) select(app, tab.board); return; }
    const pin = e.target.closest('[data-pin]');
    if (pin) {
      const r = togglePin({ id: pin.dataset.pin, name: pin.dataset.name });
      if (r === null) toast('ピン止めは5つまでです');
      drawSide(app);
      return;
    }
    const b = e.target.closest('[data-board]');
    if (b) { e.preventDefault(); select(app, { id: Number(b.dataset.board), name: b.dataset.name }, true); return; }
    const c = e.target.closest('[data-course]');
    if (c) { e.preventDefault(); openCourse(app, c); return; }
    const add = e.target.closest('[data-add-course]');
    if (add) {
      // 授業の追加フォームを、この場で開く（ページは移動しない）
      const box = add.closest('[data-home-boards]');
      const form = box.querySelector('[data-course-form]');
      form.hidden = !form.hidden;
      if (!form.hidden) {
        const q = box.querySelector('[data-course-q]').value.trim();
        if (q && !form.elements.name.value) form.elements.name.value = q;
        form.elements.name.focus();
      }
    }
  });
  root.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-course-form]');
    if (!form) return;
    e.preventDefault();
    busy(form.querySelector('[type=submit]'), async () => {
      try {
        const name = form.elements.name.value.trim();
        const teacher = form.elements.teacher.value.trim();
        const facultyId = Number(form.elements.faculty.value) || null;
        const courseId = await createCourse({ name, teacher, faculty_id: facultyId });
        const id = await boardIdForCourse(courseId);
        if (!id) throw new Error('この授業の掲示板が見つかりませんでした');
        toast('授業を追加しました');
        await select(app, { id, name: name + (teacher ? `（${teacher}）` : '') }, true);
      } catch (err) { showError(err); }
    });
  });
  root.addEventListener('input', (e) => {
    if (!e.target.matches('[data-course-q]')) return;
    clearTimeout(searchTimer);
    const input = e.target;
    searchTimer = setTimeout(() => showCourseResults(input), 300);
  });
  const menu = app.querySelector('[data-home-menu]');
  menu.ontoggle = () => { if (menu.open) drawSide(app); };

  drawTabs(app);
  drawSide(app);
  focusCourseSearch(app);
  await Promise.all([showTimeline(app), loadTabs(app)]);
}

// 全体・学部・学科のタブ（自分の学部・学科だけ）
async function loadTabs(app) {
  try {
    const boards = await myPostableBoards();
    const fac = boards.find((b) => b.kind === 'faculty');
    const dep = boards.find((b) => b.kind === 'department');
    if (fac) tabs.push({ key: 'faculty', label: '学部', title: fac.name, board: { id: fac.id, name: fac.name } });
    if (dep) tabs.push({ key: 'department', label: '学科', title: dep.name, board: { id: dep.id, name: dep.name } });
  } catch (e) { console.warn(e); }
  if (!app.isConnected) return;
  drawTabs(app);
  drawSide(app);   // タブにある掲示板は履歴から外す
}

const tabIds = () => tabs.filter((t) => t.board).map((t) => t.board.id);

async function select(app, board, remember = false) {
  current = board;
  if (board && remember && !tabIds().includes(board.id)) rememberBoard(board);
  const menu = app.querySelector('[data-home-menu]');
  if (menu) menu.open = false;
  window.scrollTo(0, 0);
  drawTabs(app);
  drawSide(app);
  await showTimeline(app);
}

function drawTabs(app) {
  const box = app.querySelector('[data-home-tabs]');
  if (!box) return;
  app.querySelector('[data-home-topic]').hidden = !!current;
  mount(box, tabs.map((t) => {
    const on = t.board ? current?.id === t.board.id : !current;
    return html`<button type="button" role="tab" class="home-x-tab ${on ? 'on' : ''}" aria-selected="${on}" title="${t.title}" data-tab="${t.key}">${t.label}</button>`;
  }));
  // タブ以外の掲示板（授業など）を見ているときは、左に名前を出す
  const other = current && !tabIds().includes(current.id);
  mount(app.querySelector('[data-home-current]'), other ? html`<b class="home-x-title" title="${current.name}">${current.name}</b>` : '');
}

async function showTimeline(app) {
  const stream = app.querySelector('#home-stream');
  // 切り替えるたびに新しい入れ物を使う（前の読み込みが後から上書きしないように）
  const box = document.createElement('div');
  stream.replaceChildren(box);
  await renderTimeline(box, '', current ? { boardId: current.id } : {});
}

// 「授業の掲示板をさがす」から来たときは、検索欄にカーソルを置く（スマホは掲示板ボタンを開く）
function focusCourseSearch(app) {
  let want = false;
  try { want = sessionStorage.getItem('homeCourseSearch') === '1'; sessionStorage.removeItem('homeCourseSearch'); } catch { /* 何もしない */ }
  if (!want) return;
  const side = app.querySelector('.home-x-side');
  if (side && getComputedStyle(side).display !== 'none') { side.querySelector('[data-course-q]')?.focus(); return; }
  const menu = app.querySelector('[data-home-menu]');
  if (menu) { menu.open = true; setTimeout(() => menu.querySelector('[data-course-q]')?.focus(), 50); }
}

function drawSide(app) {
  const hide = new Set(tabIds());
  const pins = pinnedBoards().filter((r) => !hide.has(r.id));
  const pinIds = new Set(pins.map((b) => b.id));
  const recent = [...pins, ...recentBoards().filter((r) => !hide.has(r.id) && !pinIds.has(r.id))];
  // 掲示板の名前と、ピン止めボタン（📌）を1行に
  const item = (b) => {
    const on = pinIds.has(b.id);
    return html`<div class="home-x-row ${on ? 'pinned' : ''}">
      <button type="button" class="home-x-item ${current?.id === b.id ? 'on' : ''}" data-board="${b.id}" data-name="${b.name}">${b.name}</button>
      <button type="button" class="home-x-pin ${on ? 'on' : ''}" data-pin="${b.id}" data-name="${b.name}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? 'ピン止めをはずす' : 'ピン止めする'}" title="${on ? 'ピン止めをはずす' : 'いちばん上にピン止め'}">📌</button>
    </div>`;
  };
  app.querySelectorAll('[data-home-boards]').forEach((box) => {
    const prev = box.querySelector('[data-course-q]')?.value || '';
    mount(box, html`
      <h3 class="home-x-h">最近見た掲示板</h3>
      <div class="home-x-list">${recent.length ? recent.map(item) : html`<p class="muted small home-x-empty">まだありません</p>`}</div>
      <h3 class="home-x-h">授業の掲示板をさがす</h3>
      <input class="home-x-q" type="search" data-course-q placeholder="授業名・先生" aria-label="授業の掲示板をさがす" maxlength="40" value="${prev}">
      <div class="home-x-list" data-course-results></div>
      <button type="button" class="home-x-more linklike" data-add-course>見つからないときは授業を追加</button>
      <form class="home-x-form" data-course-form hidden>
        <input name="name" maxlength="60" required placeholder="授業名" aria-label="授業名">
        <input name="teacher" maxlength="30" placeholder="先生（任意）" aria-label="先生（任意）">
        <select name="faculty" aria-label="開講学部">
          <option value="">全学共通・不明</option>
          ${state.faculties.map((f) => html`<option value="${f.id}" ${f.id === state.me?.faculty_id ? 'selected' : ''}>${f.name}</option>`)}
        </select>
        <button class="btn small" type="submit">追加して開く</button>
      </form>`);
    const input = box.querySelector('[data-course-q]');
    if (prev) showCourseResults(input);
  });
}

async function showCourseResults(input) {
  const out = input.parentElement.querySelector('[data-course-results]');
  const text = input.value.trim();
  if (!text) { mount(out, ''); return; }
  mount(out, html`<p class="muted small home-x-empty" role="status">さがしています…</p>`);
  try {
    const list = (await searchCourses(text)).slice(0, 8);
    if (!out.isConnected || input.value.trim() !== text) return;
    mount(out, list.length
      ? list.map((c) => {
        const name = c.name + (c.teacher ? `（${c.teacher}）` : '');
        return html`<button type="button" class="home-x-item" data-course="${c.id}" data-name="${name}">${c.name}<span class="muted small">${c.teacher ? ' ' + c.teacher : ''}</span></button>`;
      })
      : html`<p class="muted small home-x-empty">見つかりませんでした</p>`);
  } catch (e) { showError(e); }
}

async function openCourse(app, btn) {
  try {
    const id = await boardIdForCourse(Number(btn.dataset.course));
    if (!id) { showError(new Error('この授業の掲示板が見つかりませんでした')); return; }
    await select(app, { id, name: btn.dataset.name }, true);
  } catch (e) { showError(e); }
}

// （時間割の授業の掲示板は「授業の掲示板をさがす」から開けます）
export async function courseBoards() {
  const { year, term } = currentTerm();
  const { data: entries, error } = await sb.from('timetable_entries').select('course_id')
    .eq('year', year).eq('term', term).not('course_id', 'is', null);
  if (error) throw error;
  const ids = [...new Set(entries.map((entry) => entry.course_id))];
  if (!ids.length) return [];
  const result = await sb.from('boards').select('id,name').in('course_id', ids).order('name');
  if (result.error) throw result.error;
  return result.data;
}
