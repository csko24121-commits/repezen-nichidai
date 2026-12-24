// ホーム：Twitterのように投稿が並ぶ。右（スマホは右上）の掲示板を押すと、このページのまま切り替わる
import { mascotCut, sb, html, mount, icon, myPostableBoards, allBoard, askSheet, showError, busy, recentBoards, rememberBoard } from '../lib.js';
import { currentTerm } from './timetable.js';
import { renderTimeline, destroy as destroyTimeline } from './questions.js';

let current = null;        // いま表示している掲示板 { id, name }。null は「全体」
let closeSheet = null;
let boardList = null;      // 掲示板の一覧（読み込みは1回だけ）

export function destroy() {
  closeSheet?.();
  closeSheet = null;
  destroyTimeline();
}

export async function render(app) {
  boardList = null;
  mount(app, html`
    <div class="home-x">
      <div class="home-x-main">
        <div class="home-x-tools">
          <div class="home-x-head" data-home-head></div>
          ${mascotCut('home', 'peze-home-mobile')}
          <a class="home-x-tool" href="#/questions" aria-label="投稿を検索">${icon('search', 18)}</a>
          <details class="home-x-boards" data-home-menu>
            <summary class="home-x-tool">掲示板</summary>
            <div class="home-x-panel" data-home-boards></div>
          </details>
        </div>
        <div id="home-stream"></div>
      </div>
      <aside class="home-x-side" aria-label="掲示板と検索">
        <a class="home-x-search" href="#/questions">${icon('search', 16)}<span>投稿を検索</span></a>
        <div class="home-x-head" data-home-head></div>
        ${mascotCut('home', 'peze-home-desktop')}
        <section class="home-x-card" data-home-boards></section>
      </aside>
      <button class="btn home-compose" id="home-compose" type="button" aria-label="投稿する">
        ${icon('plus', 26)}
      </button>
    </div>`);

  const compose = app.querySelector('#home-compose');
  compose.onclick = () => busy(compose, async () => {
    try {
      // いま見ている掲示板に投稿する（全体なら全体）
      const board = current || await allBoard();
      if (!compose.isConnected) return;
      destroy();
      closeSheet = askSheet([board], board.id, undefined, { chooseCategory: false });
    } catch (error) { showError(error); }
  });

  app.querySelectorAll('[data-home-boards]').forEach((box) => {
    box.addEventListener('click', (e) => {
      const b = e.target.closest('[data-board]');
      if (!b) return;
      e.preventDefault();
      select(app, b.dataset.board === 'all' ? null : { id: Number(b.dataset.board), name: b.dataset.name });
    });
  });
  app.querySelectorAll('[data-home-head]').forEach((head) => {
    head.addEventListener('click', (e) => { if (e.target.closest('[data-board="all"]')) select(app, null); });
  });
  const menu = app.querySelector('[data-home-menu]');
  menu.ontoggle = () => { if (menu.open) drawBoards(app); };

  drawHead(app);
  await Promise.all([showTimeline(app), drawBoards(app)]);
}

async function select(app, board) {
  current = board;
  if (board) rememberBoard(board);
  app.querySelector('[data-home-menu]').open = false;
  window.scrollTo(0, 0);
  drawHead(app);
  drawBoards(app);
  await showTimeline(app);
}

function drawHead(app) {
  app.querySelectorAll('[data-home-head]').forEach((head) => mount(head, current
    ? html`<button type="button" class="home-x-back" data-board="all">${icon('back', 16)} 全体</button><b class="home-x-title">${current.name}</b>`
    : ''));
}

async function showTimeline(app) {
  const stream = app.querySelector('#home-stream');
  // 切り替えるたびに新しい入れ物を使う（前の読み込みが後から上書きしないように）
  const box = document.createElement('div');
  stream.replaceChildren(box);
  await renderTimeline(box, '', current ? { boardId: current.id } : {});
}

async function drawBoards(app) {
  const boxes = [...app.querySelectorAll('[data-home-boards]')].filter((b) => b.isConnected);
  if (!boardList) {
    boxes.forEach((b) => mount(b, html`<p class="muted small" role="status">掲示板を読み込み中…</p>`));
    boardList = loadBoards();
  }
  let boards;
  try { boards = await boardList; } catch (e) {
    boards = [];
    console.warn(e);
  }
  const recent = recentBoards().filter((r) => boards.some((b) => b.id === r.id));
  const item = (b) => html`<button type="button" class="home-x-item ${current?.id === b.id ? 'on' : ''}" data-board="${b.id}" data-name="${b.name}">${b.name}</button>`;
  boxes.forEach((box) => mount(box, html`
    ${recent.length ? html`
      <h3 class="home-x-h">最近見た掲示板</h3>
      <div class="home-x-list">${recent.map(item)}</div>` : ''}
    <h3 class="home-x-h">掲示板</h3>
    <div class="home-x-list">
      <button type="button" class="home-x-item ${current ? '' : 'on'}" data-board="all">全体（ホーム）</button>
      ${boards.map(item)}
    </div>
    <a class="home-x-more" href="#/courses">授業の掲示板をさがす</a>`));
}

async function loadBoards() {
  const [general, courses] = await Promise.allSettled([myPostableBoards(), courseBoards()]);
  return [...(general.value || []).filter((board) => board.kind !== 'all'), ...(courses.value || [])]
    .map((b) => ({ id: b.id, name: b.name }));
}

async function courseBoards() {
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
