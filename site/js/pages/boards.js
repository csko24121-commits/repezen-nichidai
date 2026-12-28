import { sb, state, html, mount, icon, go, busy, showError } from '../lib.js';
import { applyTalkSearch, normalizeTalkSearch } from '../talk-search.js';
import { createCourse, boardIdForCourse } from './courses.js';

const PAGE_SIZE = 30;
const KIND_LABELS = { all: '全体', faculty: '学部', department: '学科', course: '授業', circle: 'サークル' };

export function boardDirectoryPath(value) {
  const q = normalizeTalkSearch(value);
  return q ? '/boards?' + new URLSearchParams({ q }) : '/boards';
}

export async function render(app) {
  const path = location.hash;
  const query = normalizeTalkSearch(new URLSearchParams(path.split('?')[1]).get('q') || '');
  mount(app, html`
    <div class="page-head">
      <a class="back" href="#/" aria-label="ホームに戻る">${icon('back')}</a>
      <h2>掲示板一覧</h2>
    </div>
    <form class="talk-search" role="search" aria-label="掲示板検索" data-board-search>
      <div class="talk-search-input">
        ${icon('search', 18)}
        <input type="search" name="query" aria-label="掲示板をキーワードで検索" placeholder="キーワードでさがす" value="${query}" maxlength="100" enterkeyhint="search">
      </div>
      <button type="submit" class="btn ghost">検索</button>
    </form>
    ${query ? html`<div class="talk-search-summary"><span>「${query}」の検索結果</span><a href="#/boards">クリア</a></div>` : ''}
    <ul class="board-directory-list" aria-label="掲示板" data-board-list></ul>
    <p class="muted small board-directory-status" role="status" data-board-status></p>
    <button type="button" class="btn ghost board-directory-more" data-more-boards hidden>もっと見る</button>
    <details class="card create-course">
      <summary>授業の掲示板を追加</summary>
      <form class="stack" data-create-course>
        <label class="field"><span>授業名</span><input name="name" maxlength="60" required></label>
        <label class="field"><span>先生（任意）</span><input name="teacher" maxlength="30"></label>
        <label class="field"><span>開講学部</span>
          <select name="faculty">
            <option value="">全学共通・不明</option>
            ${state.faculties.map((f) => html`<option value="${f.id}" ${f.id === state.me.faculty_id ? 'selected' : ''}>${f.name}</option>`)}
          </select>
        </label>
        <button class="btn" type="submit">追加して掲示板を開く</button>
      </form>
    </details>`);

  const search = app.querySelector('[data-board-search]');
  search.onsubmit = (event) => {
    event.preventDefault();
    go(boardDirectoryPath(search.elements.query.value));
  };

  const list = app.querySelector('[data-board-list]');
  const status = app.querySelector('[data-board-status]');
  const more = app.querySelector('[data-more-boards]');
  const rows = [];
  const load = async () => {
    const start = rows.length;
    status.textContent = '掲示板を読み込み中…';
    try {
      // boards の閲覧ルールが、一覧と検索にも適用される。
      let request = sb.from('boards').select('id,kind,name').order('name').order('id').range(start, start + PAGE_SIZE);
      // 管理者にも通常の掲示板一覧では所属学部の掲示板だけを表示する。
      if (state.me.is_admin) {
        const facultyId = state.me.faculty_id;
        request = facultyId ? request.or(`kind.neq.faculty,faculty_id.eq.${facultyId}`) : request.neq('kind', 'faculty');
      }
      const { data, error } = await applyTalkSearch(request, query, ['name']);
      if (location.hash !== path || !list.isConnected) return;
      if (error) throw error;
      rows.push(...data.slice(0, PAGE_SIZE));
      mount(list, rows.map((board) => html`
        <li><a class="board-directory-row" href="${board.kind === 'all' ? '#/' : '#/b/' + board.id}">
          <span class="board-directory-name">${board.name}</span>
          <span class="muted small">${KIND_LABELS[board.kind] || ''}</span>
          ${icon('back', 16)}
        </a></li>`));
      status.textContent = rows.length ? `${rows.length}件を表示`
        : query ? 'このキーワードに一致する掲示板はありません。' : '見られる掲示板はまだありません。';
      more.textContent = 'もっと見る';
      more.hidden = data.length <= PAGE_SIZE;
      if (start) list.children[start]?.querySelector('a')?.focus();
    } catch (error) {
      if (location.hash !== path || !list.isConnected) return;
      console.warn(error);
      status.textContent = '掲示板を読み込めませんでした。';
      more.textContent = '再読み込み';
      more.hidden = false;
    }
  };
  more.onclick = () => busy(more, load);

  const form = app.querySelector('[data-create-course]');
  form.onsubmit = (event) => {
    event.preventDefault();
    return busy(form.querySelector('button'), async () => {
      try {
        const name = form.elements.name.value.trim();
        if (!name) throw new Error('授業名を入力してください');
        const courseId = await createCourse({
          name, teacher: form.elements.teacher.value.trim(), faculty_id: Number(form.elements.faculty.value) || null,
        });
        const boardId = await boardIdForCourse(courseId);
        if (!boardId) throw new Error('この授業の掲示板が見つかりませんでした');
        if (form.isConnected) go('/b/' + boardId);
      } catch (error) {
        showError(error);
      }
    });
  };

  await load();
}
