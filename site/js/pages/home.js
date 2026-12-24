import { sb, html, mount, icon, myPostableBoards } from '../lib.js';
import { currentTerm } from './timetable.js';
import { bindTimelineComposer, renderTimeline } from './questions.js';

export { destroy } from './questions.js';

export async function render(app) {
  // Twitterのように、開いたらすぐ投稿が並ぶ。掲示板・検索は右側（スマホでは右上）に小さく置く
  mount(app, html`
    <div class="home-x">
      <div class="home-x-main">
        <div class="home-x-tools">
          <a class="home-x-tool" href="#/questions" aria-label="投稿を検索">${icon('search', 18)}</a>
          <details class="home-x-boards" data-home-menu>
            <summary class="home-x-tool">掲示板</summary>
            <div class="home-x-panel"><div data-home-boards></div><a class="chip" href="#/courses">授業の掲示板をさがす</a></div>
          </details>
        </div>
        <div id="home-stream"></div>
      </div>
      <aside class="home-x-side" aria-label="掲示板と検索">
        <a class="home-x-search" href="#/questions">${icon('search', 18)}<span>投稿を検索</span></a>
        <section class="home-x-card">
          <h3>掲示板</h3>
          <div class="home-x-list" data-home-side-boards><p class="muted small" role="status">掲示板を読み込み中…</p></div>
          <a class="home-x-more" href="#/courses">授業の掲示板をさがす</a>
        </section>
      </aside>
      <button class="btn home-compose" id="home-compose" type="button" aria-label="投稿する">
        ${icon('plus', 26)}
      </button>
    </div>`);

  bindTimelineComposer(app.querySelector('#home-compose'));
  const menu = app.querySelector('[data-home-menu]');
  const browse = menu.querySelector('[data-home-boards]');
  menu.ontoggle = () => {
    if (menu.open && !browse.hasChildNodes()) showBoards(browse);
  };
  const side = app.querySelector('.home-x-side');
  const tasks = [renderTimeline(app.querySelector('#home-stream'))];
  // パソコンの幅のときだけ、右側の一覧を読み込む
  if (getComputedStyle(side).display !== 'none') tasks.push(showBoards(side.querySelector('[data-home-side-boards]')));
  await Promise.all(tasks);
}

async function showBoards(container) {
  mount(container, html`<p class="muted small" role="status">掲示板を読み込み中…</p>`);
  const [general, courses] = await Promise.allSettled([myPostableBoards(), courseBoards()]);
  if (!container.isConnected) return;
  // 「全体」はホームのタイムラインそのものなので、一覧には出さない
  const boards = [...(general.value || []).filter((board) => board.kind !== 'all'), ...(courses.value || [])];
  mount(container, html`
    ${boards.map((board) => html`<a class="chip" href="#/b/${board.id}">${board.name}</a>`)}
    ${general.status === 'rejected' ? html`<p class="muted small" role="status">掲示板を読み込めませんでした。</p>` : ''}
  `);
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
