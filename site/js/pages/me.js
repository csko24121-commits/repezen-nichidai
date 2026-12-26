// マイページ（ツイッターのプロフィール画面に近い形）
// 上：カバー・アイコン・名前・学部など・フレンド数／足あと／ポイント
// 下：タブ（投稿・返信・写真・いいね）。設定は左のメニュー（スマホは右上の歯車）に分けた
import { sb, state, html, mount, icon, avatarSVG, nameClass, getProfiles, timeAgo, facultyName, departmentName,
  xpBar, userChip, openSheet, showError, multiline } from '../lib.js';
import { destroyFriendPanel, renderFriendPanel } from '../friends.js';
import { renderTimeline, destroy as destroyTimeline } from './questions.js';

const TABS = [['posts', '投稿'], ['replies', '返信'], ['media', '写真'], ['likes', 'いいね']];
let tab = 'posts';
let closeSheet = null;

export function destroy() {
  destroyFriendPanel();
  destroyTimeline();
  closeSheet?.();
  closeSheet = null;
}

export async function render(app, section) {
  if (section === 'friends') {
    mount(app, html`
      <div class="page-head">
        <a class="back" href="#/me" aria-label="マイページに戻る">${icon('back')}</a>
        <h2>フレンド</h2>
      </div>
      <section aria-label="フレンド管理" data-friend-panel>
        <p class="muted" role="status">読み込み中…</p>
      </section>`);
    return renderFriendPanel(app.querySelector('[data-friend-panel]'));
  }

  const me = state.me;
  const [postsRes, friendsRes, fpRes] = await Promise.all([
    sb.from('threads').select('id', { count: 'exact', head: true }).eq('author_id', me.id),
    sb.from('friendships').select('user_low', { count: 'exact', head: true }),
    sb.rpc('my_footprints'),
  ]);
  const footprints = fpRes.data || [];
  const sub = [facultyName(me.faculty_id), departmentName(me.department_id), me.grade ? me.grade + '年' : ''].filter(Boolean).join(' ');
  const since = me.created_at ? new Date(me.created_at) : null;

  mount(app, html`
    <div class="xme">
      <header class="xme-bar">
        <div class="xme-bar-text">
          <b class="nick ${nameClass(me)}">${me.nickname}</b>
          <span class="muted small">${postsRes.count ?? 0}件の投稿</span>
        </div>
        <a class="xme-gear" href="#/settings" aria-label="設定">${icon('gear', 22)}</a>
      </header>

      <div class="xme-cover" aria-hidden="true"></div>
      <div class="xme-head">
        <div class="xme-avatar">${avatarSVG(me.equipped, 112)}</div>
        <a class="btn ghost small xme-edit" href="#/settings/profile">プロフィールを編集</a>
      </div>

      <section class="xme-info">
        <h2 class="xme-name"><span class="nick ${nameClass(me)}">${me.nickname}</span></h2>
        ${sub ? html`<div class="muted">${sub}</div>` : ''}
        ${me.bio ? html`<p class="xme-bio">${me.bio}</p>` : html`<a class="xme-bio-add small" href="#/settings/profile">＋ ひとことを書く</a>`}
        <div class="xme-meta muted small">
          ${since ? html`<span>${icon('note', 14)} ${since.getFullYear()}年${since.getMonth() + 1}月から利用</span>` : ''}
        </div>
        <div class="xme-xp">${xpBar(me.xp)}</div>
        <div class="xme-stats">
          <a href="#/me/friends"><b>${friendsRes.count ?? 0}</b> フレンド</a>
          <button type="button" data-xme="foot"><b>${footprints.length}</b> 足あと</button>
          <a href="#/play"><b>${me.points}</b> pt</a>
          <button type="button" data-xme="points">ポイントの履歴</button>
        </div>
      </section>

      <nav class="xme-tabs" role="tablist" aria-label="マイページの表示">
        ${TABS.map(([k, l]) => html`<button type="button" role="tab" class="xme-tab ${tab === k ? 'on' : ''}" aria-selected="${tab === k ? 'true' : 'false'}" data-xtab="${k}">${l}</button>`)}
      </nav>
      <div class="xme-feed" data-xme-feed></div>
    </div>`);

  const root = app.querySelector('.xme');
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-xtab]');
    if (t) {
      tab = t.dataset.xtab;
      root.querySelectorAll('[data-xtab]').forEach((b) => {
        const on = b === t;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', String(on));
      });
      drawFeed(root);
      return;
    }
    const x = e.target.closest('[data-xme]');
    if (x?.dataset.xme === 'foot') showFootprints(footprints).catch(showError);
    if (x?.dataset.xme === 'points') showPoints().catch(showError);
  });
  drawFeed(root);
}

// タブの中身（投稿・写真・いいねはホームと同じ形のタイムライン、返信は自分の返信の一覧）
async function drawFeed(root) {
  const old = root.querySelector('[data-xme-feed]');
  const box = document.createElement('div');
  box.className = 'xme-feed';
  box.dataset.xmeFeed = '';
  old.replaceWith(box);
  const me = state.me;
  try {
    if (tab === 'posts') return renderTimeline(box, '', { authorId: me.id, empty: 'まだ投稿していません。' });
    if (tab === 'media') return renderTimeline(box, '', { authorId: me.id, withImage: true, empty: '写真つきの投稿はまだありません。' });
    if (tab === 'likes') {
      const { data, error } = await sb.from('thread_likes').select('thread_id').eq('user_id', me.id)
        .order('created_at', { ascending: false }).limit(100);
      if (error) throw error;
      if (!box.isConnected) return;
      return renderTimeline(box, '', { ids: data.map((r) => r.thread_id), empty: 'いいねした投稿はまだありません。' });
    }
    mount(box, html`<p class="talk-notice" role="status">読み込み中…</p>`);
    const { data, error } = await sb.from('replies').select('id,body,created_at,thread_id,threads!replies_thread_id_fkey(title,body)')
      .eq('author_id', me.id).order('created_at', { ascending: false }).limit(50);
    if (error) throw error;
    if (!box.isConnected) return;
    mount(box, data.length ? html`<section class="talk-timeline" aria-label="自分の返信">${data.map((r) => html`
      <a class="xme-reply" href="#/t/${r.thread_id}">
        <span class="xme-reply-avatar">${avatarSVG(me.equipped, 40)}</span>
        <span class="xme-reply-main">
          <span class="xme-reply-head"><b class="nick ${nameClass(me)}">${me.nickname}</b><span class="muted small">${timeAgo(r.created_at)}</span></span>
          <span class="muted small xme-reply-to">返信先：${clip(r.threads?.title || r.threads?.body || '削除された投稿', 40)}</span>
          <span class="xme-reply-body">${r.body?.trim() ? multiline(r.body) : html`<span class="muted">（写真）</span>`}</span>
        </span>
      </a>`)}</section>`
      : html`<p class="talk-empty">まだ返信していません。</p>`);
  } catch (e) {
    showError(e);
    if (box.isConnected) mount(box, html`<p class="talk-notice" role="status">読み込めませんでした。</p>`);
  }
}

const clip = (text, n) => (text.length > n ? text.slice(0, n) + '…' : text);

async function showFootprints(footprints) {
  const visitors = await getProfiles(footprints.map((f) => f.id));
  closeSheet?.();
  closeSheet = openSheet(html`
    <h3>足あと（最近30日・${footprints.length}人）</h3>
    <div class="list compact">
      ${footprints.map((f) => html`<div class="friend-row">${userChip(visitors[f.id], { sub: true })}<span class="muted small">${timeAgo(f.visited_at)}</span></div>`)}
      ${footprints.length ? '' : html`<p class="muted small">まだだれも来ていません</p>`}
    </div>
    <a class="settings-inline-link" href="#/settings/privacy">足あとの設定</a>`, (body, close) => {
    body.querySelector('.settings-inline-link').addEventListener('click', () => close());
  });
}

async function showPoints() {
  const { data, error } = await sb.from('point_events').select('*').order('created_at', { ascending: false }).limit(30);
  if (error) throw error;
  closeSheet?.();
  closeSheet = openSheet(html`
    <h3>ポイントの履歴</h3>
    <div class="list compact">
      ${data.map((p) => html`<div class="pt-row"><span>${p.reason?.startsWith('実績：') ? 'ボーナスポイント' : p.reason}</span><span class="${p.amount > 0 ? 'plus' : 'minus'}">${p.amount > 0 ? '+' : ''}${p.amount}</span><span class="muted small">${timeAgo(p.created_at)}</span></div>`)}
      ${data.length ? '' : html`<p class="muted small">まだありません</p>`}
    </div>`);
}
