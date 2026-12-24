// 運営からのお知らせ（パソコン：左メニューの下／スマホ：上のバーのベル）
// 読んだかどうかはこの端末に保存するだけ（サーバーには送らない）
import { sb, html, mount, icon, openSheet, multiline, timeAgo } from './lib.js';

let cache = null; let cachedAt = 0;
const SEEN_KEY = 'notice_seen';

export async function loadNotices(force = false) {
  if (!force && cache && Date.now() - cachedAt < 120000) return cache;
  const { data, error } = await sb.from('announcements').select('id,title,body,pinned,created_at')
    .order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  cache = data || []; cachedAt = Date.now();
  return cache;
}
export function forgetNotices() { cache = null; }

const seenId = () => { try { return Number(localStorage.getItem(SEEN_KEY)) || 0; } catch { return 0; } };
const newestId = (list) => list.reduce((m, n) => Math.max(m, n.id), 0);
export const hasUnread = (list) => newestId(list) > seenId();
function markSeen(list) { try { localStorage.setItem(SEEN_KEY, String(Math.max(seenId(), newestId(list)))); } catch { /* 保存できない環境 */ } }

// 一覧（シート）。id を渡すとそのお知らせを開いた状態で出す
export function openNotices(list, openId) {
  const isNew = (n) => n.id > seenId();
  const close = openSheet(html`
    <div class="notice-sheet">
      <h3>${icon('note', 18)} 運営からのお知らせ</h3>
      ${list.length ? list.map((n) => html`
        <details class="notice-item" ${n.id === openId || (!openId && list[0] === n) ? 'open' : ''}>
          <summary>
            <span class="notice-item-title">${n.pinned ? html`<span class="notice-pin">固定</span>` : ''}${isNew(n) ? html`<span class="notice-new">NEW</span>` : ''}${n.title}</span>
            <time class="muted small">${timeAgo(n.created_at)}</time>
          </summary>
          <div class="notice-body">${multiline(n.body)}</div>
        </details>`) : html`<p class="muted small">まだお知らせはありません。</p>`}
    </div>`);
  markSeen(list);
  return close;
}

// パソコンの左メニューの下の欄
export async function fillSideNotices(box) {
  let list;
  try { list = await loadNotices(); } catch (e) { console.warn(e); return; }
  if (!box.isConnected) return;
  const draw = () => mount(box, html`
    <div class="side-notice-head">${icon('note', 15)} 運営からのお知らせ${hasUnread(list) ? html`<span class="notice-dot" aria-label="未読あり"></span>` : ''}</div>
    ${list.length ? html`<ul>${list.slice(0, 3).map((n) => html`
      <li><button type="button" data-notice="${n.id}">${n.id > seenId() ? html`<span class="notice-new">NEW</span>` : ''}<span class="side-notice-title">${n.title}</span><small>${timeAgo(n.created_at)}</small></button></li>`)}</ul>
      ${list.length > 3 ? html`<button type="button" class="side-notice-all" data-notice="0">すべて見る（${list.length}件）</button>` : ''}`
      : html`<p class="side-notice-empty">お知らせはまだありません</p>`}`);
  draw();
  box.onclick = (e) => {
    const b = e.target.closest('[data-notice]'); if (!b) return;
    openNotices(list, Number(b.dataset.notice) || null);
    draw();
  };
}

// スマホの上のバーのベル
export async function fillBell(btn) {
  let list;
  try { list = await loadNotices(); } catch (e) { console.warn(e); return; }
  if (!btn.isConnected) return;
  btn.classList.toggle('has-unread', hasUnread(list));
  btn.onclick = () => { openNotices(list); btn.classList.remove('has-unread'); };
}
