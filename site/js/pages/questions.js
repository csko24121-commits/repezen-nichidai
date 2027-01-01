import {
  sb, state, html, mount, icon, getProfiles, showError,
  userChip, multiline, textClass, timeAgo, askSheet, allBoard, go, busy, openSheet, refreshPoints, toast, expiryBadge,
} from '../lib.js';
import { canPost } from './board.js';
import { sendThreadReply, setPostLike } from '../post-actions.js';
import { applyTalkSearch, normalizeTalkSearch } from '../talk-search.js';
import { postImageUrl, photoButton, bindPhoto } from '../post-images.js';
import { openLikers, LIKE_NOTE } from '../likers.js';
import { withBoostedFirst, isBoosted, boostBadge, boostButton, openBoostSheet } from '../boost.js';

const TIMELINE_COLUMNS = 'id,title,body,board_id,boosted_until,image_path,author_id,reply_count,like_count,created_at,alive_until,boards!inner(kind,faculty_id,department_id,circle_id)';
let closeTimelineSheet;

export function destroy() {
  closeTimelineSheet?.();
  closeTimelineSheet = null;
}

export async function render(app) {
  const parameters = new URLSearchParams(location.hash.split('?')[1] || '');
  const query = normalizeTalkSearch(parameters.get('q') || '');

  mount(app, html`
    <header class="talk-header">
      <h2>トーク</h2>
      <button class="btn talk-compose" id="ask" type="button">${icon('plus', 17)} 投稿する</button>
    </header>
    <form class="talk-search" id="talk-search" role="search" aria-label="トーク検索">
      <div class="talk-search-input">
        ${icon('search', 18)}
        <input type="search" name="query" aria-label="投稿を検索" placeholder="投稿を検索" value="${query}" maxlength="100" enterkeyhint="search">
      </div>
      <button type="submit" class="btn ghost">検索</button>
    </form>
    ${query ? html`<div class="talk-search-summary">
      <span>「${query}」の検索結果</span>
      <a href="#/questions">クリア</a>
    </div>` : ''}
    <div id="talk-stream"></div>`);

  const search = app.querySelector('#talk-search');
  search.onsubmit = (event) => {
    event.preventDefault();
    const next = normalizeTalkSearch(search.elements.query.value);
    go(next ? '/questions?' + new URLSearchParams({ q: next }) : '/questions');
  };
  bindTimelineComposer(app.querySelector('#ask'));
  await renderTimeline(app.querySelector('#talk-stream'), query);
}

export function bindTimelineComposer(ask, draft) {
  ask.onclick = () => busy(ask, async () => {
    try {
      // タイムラインからの投稿は、いつも「全体」に入る
      const board = await allBoard();
      if (!ask.isConnected) return;
      destroy();
      closeTimelineSheet = askSheet([board], board.id, undefined, { chooseCategory: false, draft });
    } catch (error) {
      showError(error);
    }
  });
}

export async function renderTimeline(container, query = '', opts = {}) {
  const userId = state.me.id;
  const path = location.hash;
  const isCurrent = () => container.isConnected && location.hash === path && state.me?.id === userId;
  mount(container, html`<p class="talk-notice" role="status">投稿を読み込み中…</p>`);
  try {
    await loadTimeline(container, query, userId, isCurrent, opts);
  } catch (error) {
    if (!isCurrent()) return;
    showError(error);
    mount(container, html`<p class="talk-notice" role="status">投稿を読み込めませんでした。</p>`);
  }
}

async function loadTimeline(container, query, userId, isCurrent, opts = {}) {
  // タイムライン＝「全体」の掲示板。学部・学科・授業・サークルの投稿はそれぞれの掲示板だけに出す
  // opts.boardId があれば、その掲示板の投稿だけ（ホームで掲示板を切り替えたとき）
  // opts.authorId（その人の投稿）・opts.ids（いいねした投稿など）・opts.withImage（写真つきだけ）はマイページ用
  const personal = !!(opts.authorId || opts.ids);
  let posts = sb.from('threads').select(TIMELINE_COLUMNS);
  if (opts.boardId) posts = posts.eq('board_id', opts.boardId);
  else if (opts.authorId) posts = posts.eq('author_id', opts.authorId);
  else if (opts.ids) posts = posts.in('id', opts.ids.length ? opts.ids : [-1]);
  else posts = posts.eq('boards.kind', 'all');
  if (opts.withImage) posts = posts.not('image_path', 'is', null);
  const request = applyTalkSearch(posts, query);
  // 目立たせ中の投稿（検索中とマイページでは出さない）
  const boostedReq = query || personal ? Promise.resolve({ data: [] }) : (opts.boardId
    ? sb.from('threads').select(TIMELINE_COLUMNS).eq('board_id', opts.boardId)
    : sb.from('threads').select(TIMELINE_COLUMNS).eq('boards.kind', 'all')).gt('boosted_until', new Date().toISOString()).limit(10);
  const [{ data: list, error }, boostedRes] = await Promise.all([
    request.order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100),
    boostedReq,
  ]);
  if (error) throw error;
  const threads = withBoostedFirst(boostedRes.data, list);
  const [authors, likes] = await Promise.all([
    getProfiles(threads.map((thread) => thread.author_id)),
    threads.length ? sb.from('thread_likes').select('thread_id')
      .eq('user_id', userId).in('thread_id', threads.map((thread) => thread.id)) : { data: [] },
  ]);
  if (!isCurrent()) return;
  const liked = new Set((likes.data || []).map((entry) => entry.thread_id));

  mount(container, html`
    ${likes.error ? html`<p class="talk-notice" role="status">いいねの状態を読み込めませんでした。ページを開き直すと再試行できます。</p>` : ''}
    ${threads.length && !personal ? html`<p class="muted small">${LIKE_NOTE}</p>` : ''}
    <section class="talk-timeline" aria-label="投稿のタイムライン">
      ${threads.map((thread) => timelinePost(thread, authors[thread.author_id], {
        liked: liked.has(thread.id), own: thread.author_id === userId,
        canReply: !!thread.boards && canPost(thread.boards), likesUnavailable: !!likes.error,
      }))}
      ${threads.length ? '' : html`<p class="talk-empty">${query ? '一致する投稿がありません。' : (opts.empty || 'まだ投稿がありません。')}</p>`}
    </section>`);

  container.querySelectorAll('[data-talk-post]').forEach((post, index) => {
    bindPost(post, threads[index], userId);
  });
}

function timelinePost(thread, author, { liked, own, canReply, likesUnavailable }) {
  const threadUrl = '#/t/' + thread.id;
  const replies = html`${icon('reply', 17)} <span class="talk-action-label">リプライ</span> <span data-reply-count>${thread.reply_count}</span>`;
  return html`
    <article class="talk-post ${isBoosted(thread) ? 'is-boosted' : ''}" data-talk-post>
      <header class="talk-post-head">
        ${userChip(author, { size: 44 })}
        ${boostBadge(thread)}${expiryBadge(thread)}
        <time class="talk-time" datetime="${thread.created_at}">${timeAgo(thread.created_at)}</time>
      </header>
      <div class="talk-post-content">
        <a class="talk-post-link" href="${threadUrl}">
          ${thread.body ? html`<p class="talk-post-body"><span class="${textClass(author)}">${multiline(thread.body)}</span></p>` : ''}
          ${postImageUrl(thread.image_path) ? html`<img class="post-photo" src="${postImageUrl(thread.image_path)}" alt="投稿の写真" loading="lazy" decoding="async">` : ''}
        </a>
        <div class="talk-actions">
          ${canReply
            ? html`<button class="talk-action" type="button" data-talk-reply title="リプライ">${replies}</button>`
            : html`<a class="talk-action" href="${threadUrl}" aria-label="リプライを読む ${thread.reply_count}件">${replies}</a>`}
          <button class="talk-action talk-like ${liked ? 'on' : ''}" type="button" data-talk-like
            ${own ? '' : html`aria-pressed="${liked}"`} title="${own ? 'いいねした人を見る' : LIKE_NOTE}" ${(own ? !thread.like_count : likesUnavailable) ? 'disabled' : ''}>
            ${icon('heart', 17)} <span class="talk-action-label">いいね</span> <span data-like-count>${thread.like_count}</span>
          </button>
          ${boostButton(thread)}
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

function bindPost(post, thread, userId) {
  const boost = post.querySelector('[data-boost]');
  if (boost) boost.onclick = () => openBoostSheet(thread, () => {
    const box = post.closest('#talk-stream') || post.parentElement?.parentElement;
    if (box?.isConnected) return renderTimeline(box);
  });
  const like = post.querySelector('[data-talk-like]');
  if (thread.author_id === userId) {
    // 自分の投稿：いいねした人の一覧を開く
    like.onclick = () => busy(like, async () => {
      destroy();
      closeTimelineSheet = await openLikers('thread', thread.id, thread.like_count);
    });
  } else like.onclick = () => busy(like, async () => {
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
    destroy();
    closeTimelineSheet = composeReply(thread, async () => {
      if (!post.isConnected) return;
      await refreshCount(thread, 'reply_count', thread.reply_count + 1);
      reply.querySelector('[data-reply-count]').textContent = thread.reply_count;
      if (reply.isConnected) reply.focus();
    });
  };
}

function composeReply(thread, onPosted) {
  return openSheet(html`
    <h3>リプライを書く</h3>
    <p class="talk-reply-context"><a href="#/t/${thread.id}">「${!thread.body ? '📷 写真' : thread.body.length > 30 ? thread.body.slice(0, 30) + '…' : thread.body}」</a> への返信</p>
    <form class="stack">
      <label class="field"><span>リプライ</span>
        <textarea name="body" rows="4" maxlength="2000" placeholder="写真だけでもOK"></textarea>
      </label>
      ${photoButton()}
      <button class="btn" type="submit">リプライする</button>
    </form>`, (body, close) => {
    const form = body.querySelector('form');
    const photo = bindPhoto(form);
    form.elements.body.focus();
    form.onsubmit = (event) => {
      event.preventDefault();
      return busy(form.querySelector('[type=submit]'), async () => {
        try {
          await sendThreadReply(thread.id, form.elements.body.value, photo.get());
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
