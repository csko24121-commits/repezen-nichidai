import { sb, state, html, mount, icon, go, busy, showError } from '../lib.js';
import { applyTalkSearch, normalizeTalkSearch } from '../talk-search.js';
import { createCourse, boardIdForCourse } from './courses.js';

const PAGE_SIZE = 30;
const KIND_LABELS = { casual: '雑談', course: '授業', circle: 'サークル' };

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
    <details class="card create-course">
      <summary>掲示板を作る</summary>
      <form class="stack" data-create-board>
        <fieldset class="board-kind-options">
          <legend>掲示板の種類</legend>
          <label><input type="radio" name="kind" value="casual" checked> 雑談</label>
          <label><input type="radio" name="kind" value="course"> 授業</label>
        </fieldset>
        <label class="field"><span data-board-name-label>掲示板名</span>
          <input name="name" maxlength="60" placeholder="例：学食のおすすめ" required>
        </label>
        <fieldset class="stack board-course-fields" data-course-fields disabled hidden>
          <label class="field"><span>先生（任意）</span><input name="teacher" maxlength="30"></label>
          <label class="field"><span>開講学部</span>
            <select name="faculty">
              <option value="">全学共通・不明</option>
              ${state.faculties.map((f) => html`<option value="${f.id}" ${f.id === state.me.faculty_id ? 'selected' : ''}>${f.name}</option>`)}
            </select>
          </label>
        </fieldset>
        <button class="btn" type="submit">作成して掲示板を開く</button>
      </form>
    </details>
    ${query ? html`<div class="talk-search-summary"><span>「${query}」の検索結果</span><a href="#/boards">クリア</a></div>` : ''}
    <ul class="board-directory-list" aria-label="掲示板" data-board-list></ul>
    <p class="muted small board-directory-status" role="status" data-board-status></p>
    <button type="button" class="btn ghost board-directory-more" data-more-boards hidden>もっと見る</button>`);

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
      // 全体・学部・学科の既定掲示板はホームのタブから開く。
      const request = sb.from('boards').select('id,kind,name')
        .in('kind', Object.keys(KIND_LABELS)).order('name').order('id').range(start, start + PAGE_SIZE);
      const { data, error } = await applyTalkSearch(request, query, ['name']);
      if (location.hash !== path || !list.isConnected) return;
      if (error) throw error;
      rows.push(...data.slice(0, PAGE_SIZE));
      mount(list, rows.map((board) => html`
        <li><a class="board-directory-row" href="#/b/${board.id}">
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

  const form = app.querySelector('[data-create-board]');
  const courseFields = form.querySelector('[data-course-fields]');
  const nameLabel = form.querySelector('[data-board-name-label]');
  form.querySelectorAll('[name=kind]').forEach((option) => {
    option.onchange = () => {
      const course = form.elements.kind.value === 'course';
      courseFields.hidden = !course;
      courseFields.disabled = !course;
      nameLabel.textContent = course ? '授業名' : '掲示板名';
      form.elements.name.placeholder = course ? '例：建築計画' : '例：学食のおすすめ';
    };
  });
  form.onsubmit = (event) => {
    event.preventDefault();
    return busy(form.querySelector('button'), async () => {
      try {
        const fields = form.elements;
        const name = fields.name.value.trim();
        if (!name) throw new Error('名前を入力してください');
        let boardId;
        if (fields.kind.value === 'course') {
          const courseId = await createCourse({
            name, teacher: fields.teacher.value.trim(), faculty_id: Number(fields.faculty.value) || null,
          });
          boardId = await boardIdForCourse(courseId);
        } else {
          const { data, error } = await sb.rpc('create_casual_board', { p_name: name });
          if (error) throw error;
          boardId = data;
        }
        if (!boardId) throw new Error('掲示板を開けませんでした');
        if (form.isConnected) go('/b/' + boardId);
      } catch (error) {
        showError(error);
      }
    });
  };

  await load();
}
