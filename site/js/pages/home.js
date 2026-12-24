import { sb, state, html, mount, icon, avatarSVG, myPostableBoards } from '../lib.js';
import { currentTerm } from './timetable.js';
import { doukiStrip } from './douki.js';
import { bindTimelineComposer, renderTimeline } from './questions.js';

export { destroy } from './questions.js';

export async function render(app) {
  mount(app, html`
    <div class="home-timeline">
      <header class="talk-header home-timeline-header">
        <div class="home-identity">
          <a class="home-profile" href="#/me" aria-label="マイページ">${avatarSVG(state.me?.equipped || {}, 38)}</a>
          <h2>ホーム</h2>
        </div>
        <a class="btn ghost home-search" href="#/questions" aria-label="投稿を検索">${icon('search', 22)}</a>
      </header>
      <div id="home-douki"></div>
      <details class="home-board-menu">
        <summary>掲示板</summary>
        <div class="home-board-links">
          <div data-home-boards></div>
          <a class="chip" href="#/courses">授業の掲示板をさがす</a>
        </div>
      </details>
      <div id="home-stream"></div>
      <button class="btn home-compose" id="home-compose" type="button" aria-label="投稿する">
        ${icon('plus', 26)}
      </button>
    </div>`);

  bindTimelineComposer(app.querySelector('#home-compose'));
  const boards = app.querySelector('.home-board-menu');
  const browse = boards.querySelector('[data-home-boards]');
  boards.ontoggle = () => {
    if (boards.open && !browse.hasChildNodes()) showBoards(browse);
  };
  await Promise.all([
    doukiStrip(app.querySelector('#home-douki')).catch((e) => console.warn(e)),
    renderTimeline(app.querySelector('#home-stream')),
  ]);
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
