import {
  sb, state, html, mount, icon, getProfiles, showError, CATEGORIES, catLabel, statusBadge,
  userChip, multiline, timeAgo, askSheet, myPostableBoards, go, busy, openSheet, refreshPoints, toast,
} from '../lib.js';
import { applyStatus, canPost, statusSeg } from './board.js';
import { sendThreadReply, setPostLike } from '../post-actions.js';

const TIMELINE_COLUMNS = 'id,title,body,board_id,author_id,reply_count,like_count,created_at,category,solved_at,boards(name,kind,faculty_id,department_id,circle_id)';
let closeReply;

export function destroy() {
  closeReply?.();
  closeReply = null;
}

function readParams() {
  const q = new URLSearchParams((location.hash.split('?')[1] || ''));
  return { cat: q.get('cat') || '', s: q.get('s') || 'all' };
}

export async function render(app) {
  const currentPath = location.hash;
  const { cat, s } = readParams();
  const userId = state.me.id;
  const setParams = (next) => {
    const p = new URLSearchParams();
    const v = { cat, s, ...next };
    if (v.cat) p.set('cat', v.cat);
    if (v.s && v.s !== 'all') p.set('s', v.s);
    go('/questions' + (p.toString() ? '?' + p : ''));
  };

  let q = applyStatus(sb.from('threads').select(TIMELINE_COLUMNS), s);
  if (cat) q = q.eq('category', cat);
  const { data: threads, error } = await q.order('created_at', { ascending: false })
    .order('id', { ascending: false }).limit(100);
  if (error) throw error;
  const [authors, likes] = await Promise.all([
    getProfiles(threads.map((thread) => thread.author_id)),
    threads.length ? sb.from('thread_likes').select('thread_id')
      .eq('user_id', userId).in('thread_id', threads.map((thread) => thread.id)) : { data: [] },
  ]);
  if (location.hash !== currentPath) return;
  const liked = new Set((likes.data || []).map((entry) => entry.thread_id));

  mount(app, html`
    <header class="talk-header">
      <h2>${cat ? catLabel(cat) : 'トーク'}</h2>
      <button class="btn talk-compose" id="ask" type="button">${icon('plus', 17)} 投稿する</button>
    </header>
    <div class="chips cat-chips talk-categories" role="group" aria-label="カテゴリ">
      <button class="chip ${!cat ? 'on' : ''}" type="button" data-cat="" aria-pressed="${!cat}">すべて</button>
      ${CATEGORIES.map(([v, l]) => html`<button class="chip cat-${v} ${cat === v ? 'on' : ''}" type="button"
        data-cat="${v}" aria-pressed="${cat === v}">${l}</button>`)}
    </div>
    <div class="toolbar talk-status" role="group" aria-label="返信の状況">${statusSeg(s)}</div>
    ${likes.error ? html`<p class="talk-notice" role="status">いいねの状態を読み込めませんでした。ページを開き直すと再試行できます。</p>` : ''}
    <section class="talk-timeline" aria-label="投稿のタイムライン">
      ${threads.map((thread) => timelinePost(thread, authors[thread.author_id], {
        liked: liked.has(thread.id), own: thread.author_id === userId,
        canReply: !!thread.boards && canPost(thread.boards), likesUnavailable: !!likes.error,
      }))}
      <p class="talk-empty" id="talk-empty" ${threads.length ? 'hidden' : ''}>当てはまる投稿はありません。</p>
    </section>`);

  app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => setParams({ cat: b.dataset.cat }); });
  app.querySelectorAll('[data-status]').forEach((b) => {
    b.setAttribute('aria-pressed', String(b.dataset.status === s));
    b.onclick = () => setParams({ s: b.dataset.status });
  });
  const ask = app.querySelector('#ask');
  ask.onclick = () => busy(ask, async () => {
    try {
      const boards = await myPostableBoards();
      if (ask.isConnected) askSheet(boards, boards[0]?.id);
    } catch (error) {
      showError(error);
    }
  });
  const timeline = app.querySelector('.talk-timeline');
  app.querySelectorAll('[data-talk-post]').forEach((post, index) => {
    bindPost(post, threads[index], userId, timeline, s);
  });
}

function timelinePost(thread, author, { liked, own, canReply, likesUnavailable }) {
  const threadUrl = '#/t/' + thread.id;
  const replies = html`${icon('reply', 17)} <span>リプライ</span> <span data-reply-count>${thread.reply_count}</span>`;
  return html`
    <article class="talk-post" data-talk-post aria-labelledby="talk-title-${thread.id}">
      <header class="talk-post-head">
        ${userChip(author, { size: 38 })}
        <time class="talk-time" datetime="${thread.created_at}">${timeAgo(thread.created_at)}</time>
      </header>
      <div class="talk-post-content">
        <div class="talk-post-meta">
          <span class="tag cat-${thread.category || 'other'}">${catLabel(thread.category)}</span>
          ${thread.boards?.name ? html`<span>${thread.boards.name}</span>` : ''}
          <span data-talk-status>${statusBadge(thread)}</span>
        </div>
        <a class="talk-post-link" href="${threadUrl}">
          <h3 id="talk-title-${thread.id}">${thread.title}</h3>
          <p class="talk-post-body">${multiline(thread.body)}</p>
        </a>
        <div class="talk-actions">
          ${canReply
            ? html`<button class="talk-action" type="button" data-talk-reply>${replies}</button>`
            : html`<a class="talk-action" href="${threadUrl}" aria-label="リプライを読む ${thread.reply_count}件">${replies}</a>`}
          <button class="talk-action talk-like ${liked ? 'on' : ''}" type="button" data-talk-like
            aria-pressed="${liked}" ${own || likesUnavailable ? 'disabled' : ''}>
            ${icon('heart', 17)} <span>いいね</span> <span data-like-count>${thread.like_count}</span>
          </button>
        </div>
      </div>
    </article>`;
}

async function refreshCount(thread, column, fallback) {
  thread[column] = fallback;
  try {
    const { data, error } = await sb.from('threads').select(column).eq('id', thread.id).maybeSingle();
    if (!error && Number.isInteger(data?.[column])) thread[column] = data[column];
  } catch (error) {
    console.warn(error);
  }
}

function bindPost(post, thread, userId, timeline, status) {
  const like = post.querySelector('[data-talk-like]');
  like.onclick = () => busy(like, async () => {
    const enabled = like.getAttribute('aria-pressed') !== 'true';
    let changed;
    try {
      changed = await setPostLike('thread', thread.id, enabled, userId);
    } catch (error) {
      return showError(error);
    }
    const fallback = Math.max(0, thread.like_count + (changed ? (enabled ? 1 : -1) : 0));
    like.classList.toggle('on', enabled);
    like.setAttribute('aria-pressed', String(enabled));
    await refreshCount(thread, 'like_count', fallback);
    like.querySelector('[data-like-count]').textContent = thread.like_count;
  });
  const reply = post.querySelector('[data-talk-reply]');
  if (!reply) return;
  reply.onclick = () => {
    closeReply?.();
    closeReply = composeReply(thread, async () => {
      if (!post.isConnected) return;
      if (status === 'waiting') {
        post.remove();
        timeline.querySelector('#talk-empty').hidden = !!timeline.querySelector('[data-talk-post]');
        return;
      }
      await refreshCount(thread, 'reply_count', thread.reply_count + 1);
      reply.querySelector('[data-reply-count]').textContent = thread.reply_count;
      mount(post.querySelector('[data-talk-status]'), statusBadge(thread));
      if (reply.isConnected) reply.focus();
    });
  };
}

function composeReply(thread, onPosted) {
  return openSheet(html`
    <h3>リプライを書く</h3>
    <p class="talk-reply-context"><a href="#/t/${thread.id}">${thread.title}</a> への返信</p>
    <form class="stack">
      <label class="field"><span>リプライ</span>
        <textarea name="body" rows="4" maxlength="2000" required></textarea>
      </label>
      <button class="btn" type="submit">リプライする</button>
    </form>`, (body, close) => {
    const form = body.querySelector('form');
    form.elements.body.focus();
    form.onsubmit = (event) => {
      event.preventDefault();
      return busy(form.querySelector('[type=submit]'), async () => {
        try {
          await sendThreadReply(thread.id, form.elements.body.value);
        } catch (error) {
          return showError(error);
        }
        close();
        toast('リプライを送りました');
        refreshPoints().catch(console.warn);
        await onPosted();
      });
    };
  });
}
