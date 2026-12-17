import { sb, state, html, mount, icon, avatarSVG, nameClass, getProfiles, timeAgo, showError, busy, refreshPoints, openSheet, go } from '../lib.js';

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

let sort = 'new';

export async function render(app, id) {
  const boardId = Number(id);
  const { data: board, error } = await sb.from('boards').select('*').eq('id', boardId).maybeSingle();
  if (error) throw error;
  if (!board) {
    mount(app, html`<div class="card center"><p>この掲示板は見られません（所属している人だけが見られる設定かもしれません）。</p><a class="btn" href="#/">ホームへ</a></div>`);
    return;
  }

  const draw = async () => {
    let q = sb.from('threads').select('id,title,body,author_id,reply_count,like_count,created_at,last_activity_at').eq('board_id', boardId);
    q = sort === 'new' ? q.order('last_activity_at', { ascending: false })
                       : q.order('like_count', { ascending: false }).order('reply_count', { ascending: false });
    const { data: threads, error: e2 } = await q.limit(100);
    if (e2) throw e2;
    const authors = await getProfiles(threads.map((t) => t.author_id));
    const postable = canPost(board);

    mount(app, html`
      <div class="page-head">
        <a class="back" href="${board.kind === 'circle' ? '#/c/' + board.circle_id : '#/'}">${icon('back')}</a>
        <div><div class="muted small">${KIND_LABEL[board.kind]}</div><h2>${board.name}</h2></div>
      </div>
      ${!postable ? html`<p class="notice">この掲示板は見るだけです（書き込めるのは${board.kind === 'circle' ? 'サークルのメンバー' : '所属している人'}だけ）。</p>` : ''}
      <div class="toolbar">
        <div class="seg">
          <button class="${sort === 'new' ? 'on' : ''}" data-sort="new">新着順</button>
          <button class="${sort === 'hot' ? 'on' : ''}" data-sort="hot">人気順</button>
        </div>
        ${postable ? html`<button class="btn small" id="newThread">${icon('plus', 16)} スレッドを立てる</button>` : ''}
      </div>
      <div class="list">
        ${threads.length ? threads.map((t) => html`
          <a class="thread-row" href="#/t/${t.id}">
            ${avatarSVG(authors[t.author_id]?.equipped, 36)}
            <div class="thread-main">
              <div class="thread-meta"><span class="nick ${nameClass(authors[t.author_id])}">${authors[t.author_id]?.nickname}</span> · ${timeAgo(t.created_at)}</div>
              <div class="thread-title">${t.title}</div>
              <div class="thread-snippet">${t.body.slice(0, 80)}</div>
              <div class="thread-stats">${icon('reply', 14)} ${t.reply_count}　${icon('heart', 14)} ${t.like_count}</div>
            </div>
          </a>`) : html`<p class="muted center">まだスレッドがありません。</p>`}
      </div>`);

    app.querySelectorAll('[data-sort]').forEach((b) => { b.onclick = () => { sort = b.dataset.sort; draw().catch(showError); }; });
    const nb = app.querySelector('#newThread');
    if (nb) nb.onclick = () => newThreadSheet(board);
  };
  await draw();
}

function newThreadSheet(board) {
  openSheet(html`
    <h3>スレッドを立てる</h3>
    <p class="muted small">${board.name}</p>
    <form class="stack">
      <label class="field"><span>タイトル</span><input name="title" maxlength="80" required></label>
      <label class="field"><span>本文</span><textarea name="body" rows="6" maxlength="4000" required></textarea></label>
      <p class="muted small">本名・学籍番号・連絡先など、個人が特定できる情報は書かないでください。</p>
      <button class="btn" type="submit">投稿する</button>
    </form>`, (body, close) => {
    const f = body.querySelector('form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      await busy(f.querySelector('button'), async () => {
        const { data, error } = await sb.from('threads')
          .insert({ board_id: board.id, title: f.elements.title.value, body: f.elements.body.value }).select('id').single();
        if (error) return showError(error);
        close();
        await refreshPoints();
        go('/t/' + data.id);
      });
    };
  });
}
