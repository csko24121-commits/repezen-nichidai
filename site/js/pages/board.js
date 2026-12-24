import { withBoostedFirst } from '../boost.js';
import { sb, state, html, mount, icon, getProfiles, showError, THREAD_COLS, threadRow, askSheet, allBoard, go, rememberBoard } from '../lib.js';

const KIND_LABEL = { all: 'みんなの掲示板', faculty: '学部の掲示板', department: '学科の掲示板', course: '授業の掲示板', circle: 'サークルの掲示板' };

export function canPost(board) {
  const me = state.me;
  if (!me) return false;
  if (board.kind === 'all' || board.kind === 'course') return true;
  if (board.kind === 'faculty') return board.faculty_id === me.faculty_id;
  if (board.kind === 'department') return board.department_id === me.department_id;
  if (board.kind === 'circle') return state.myCircleIds.has(board.circle_id);
  return false;
}

// 絞り込み・並び替えの切り替えは外した（いつも「すべて・新着順」）
const sort = 'new';
const status = 'all';

// 一覧の絞り込み（掲示板ページと「トーク」ページで共通）
export function applyStatus(q, s) {
  if (s === 'waiting') return q.is('solved_at', null).eq('reply_count', 0);
  if (s === 'open') return q.is('solved_at', null);
  if (s === 'solved') return q.not('solved_at', 'is', null);
  return q;
}

export function statusSeg(current) {
  return html`<div class="seg">
    ${[['all', 'すべて'], ['waiting', '返信まだ'], ['solved', '解決済み']].map(([v, l]) => html`<button class="${current === v ? 'on' : ''}" data-status="${v}">${l}</button>`)}
  </div>`;
}

export async function render(app, id) {
  const all = await allBoard().catch(() => null);
  if (all && all.id === Number(id)) { go('/'); return; }   // 「全体」はホームのタイムラインに統合
  const boardId = Number(id);
  const { data: board, error } = await sb.from('boards').select('*').eq('id', boardId).maybeSingle();
  if (error) throw error;
  if (!board) {
    mount(app, html`<div class="card center"><p>この掲示板は見られません（所属している人だけが見られる設定かもしれません）。</p><a class="btn" href="#/">ホームへ</a></div>`);
    return;
  }
  if (!['all', 'faculty', 'department'].includes(board.kind)) rememberBoard({ id: board.id, name: board.name });
  // サークル以外の掲示板は、このページではなくホームのまま切り替えて表示する
  // （投稿の「＜」・時間割・授業検索などからここに来ても、ホームに移る）
  if (board.kind !== 'circle') {
    try { sessionStorage.setItem('homeBoard', JSON.stringify({ id: board.id, name: board.name })); } catch { /* 何もしない */ }
    location.replace('#/');   // 戻るボタンでこのページに戻ってこないように履歴を置きかえる
    return;
  }

  const draw = async () => {
    let q = applyStatus(sb.from('threads').select(THREAD_COLS).eq('board_id', boardId), status);
    q = sort === 'new' ? q.order('last_activity_at', { ascending: false })
                       : q.order('like_count', { ascending: false }).order('reply_count', { ascending: false });
    const [{ data: list, error: e2 }, boostedRes] = await Promise.all([
      q.limit(100),
      sb.from('threads').select(THREAD_COLS).eq('board_id', boardId).gt('boosted_until', new Date().toISOString()).limit(10),
    ]);
    if (e2) throw e2;
    const threads = withBoostedFirst(boostedRes.data, list);
    const authors = await getProfiles(threads.map((t) => t.author_id));
    const postable = canPost(board);

    mount(app, html`
      <div class="page-head">
        <a class="back" href="${board.kind === 'circle' ? '#/c/' + board.circle_id : '#/'}">${icon('back')}</a>
        <div><div class="muted small">${KIND_LABEL[board.kind]}</div><h2>${board.name}</h2></div>
      </div>
      ${postable ? html`<button class="btn big ask-btn-inline" id="newThread">${icon('plus', 18)} この掲示板に投稿する</button>`
                 : html`<p class="notice">この掲示板は見るだけです（書き込めるのは${board.kind === 'circle' ? 'サークルのメンバー' : '所属している人'}だけ）。</p>`}
      <div class="list">
        ${threads.length ? threads.map((t) => threadRow(t, authors[t.author_id], { snippet: true }))
                         : html`<p class="muted center">まだ投稿がありません。最初のひとことを書いてみよう！</p>`}
      </div>`);

    const nb = app.querySelector('#newThread');
    if (nb) nb.onclick = () => askSheet([{ id: board.id, name: board.kind === 'all' ? '全体（日大生みんな）' : board.name }], board.id);
  };
  await draw();
}
