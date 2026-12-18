// 相談一覧：見られるすべての掲示板の相談を、カテゴリ・状態で絞り込んで表示
import { sb, html, mount, icon, getProfiles, showError, CATEGORIES, catLabel, THREAD_COLS, threadRow, askSheet, myPostableBoards, go } from '../lib.js';
import { applyStatus, statusSeg } from './board.js';

function readParams() {
  const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  return { cat: q.get('cat') || '', s: q.get('s') || 'all' };
}

export async function render(app) {
  const { cat, s } = readParams();
  const setParams = (next) => {
    const p = new URLSearchParams();
    const v = { cat, s, ...next };
    if (v.cat) p.set('cat', v.cat);
    if (v.s && v.s !== 'all') p.set('s', v.s);
    go('/questions' + (p.toString() ? '?' + p : ''));
  };

  let q = applyStatus(sb.from('threads').select(THREAD_COLS), s);
  if (cat) q = q.eq('category', cat);
  const { data: threads, error } = await q.order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const authors = await getProfiles(threads.map((t) => t.author_id));

  mount(app, html`
    <div class="page-head"><h2>${cat ? catLabel(cat) + 'の相談' : 'みんなの相談'}</h2></div>
    <button class="btn big ask-btn-inline" id="ask">${icon('plus', 18)} 相談する</button>
    <div class="chips cat-chips">
      <button class="chip ${!cat ? 'on' : ''}" data-cat="">すべて</button>
      ${CATEGORIES.map(([v, l]) => html`<button class="chip cat-${v} ${cat === v ? 'on' : ''}" data-cat="${v}">${l}</button>`)}
    </div>
    <div class="toolbar">${statusSeg(s)}</div>
    <div class="list">
      ${threads.length ? threads.map((t) => threadRow(t, authors[t.author_id], { board: true, snippet: true }))
                       : html`<p class="muted center">当てはまる相談はありません。</p>`}
    </div>`);

  app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => setParams({ cat: b.dataset.cat }); });
  app.querySelectorAll('[data-status]').forEach((b) => { b.onclick = () => setParams({ s: b.dataset.status }); });
  app.querySelector('#ask').onclick = async () => {
    try { const list = await myPostableBoards(); askSheet(list, list[0]?.id); } catch (e) { showError(e); }
  };
}
