// 運営からのお知らせ（パソコン：左メニューの下／スマホ：上のバーのベル）
// 読んだかどうかはこの端末に保存するだけ（サーバーには送らない）
import { sb, html, mount, icon, openSheet, multiline, timeAgo } from './lib.js';

let cache = null; let cachedAt = 0;
const SEEN_KEY = 'notice_seen';
const BUCKET = 'notice-images';
const PATH_RE = /^[0-9a-f-]{36}\.(jpg|png|webp)$/;

// 写真のURL（決まった形の名前だけ使う）
export function noticeImageUrl(path) {
  if (!path || !PATH_RE.test(path)) return '';
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
const noticeImg = (n, cls) => { const u = noticeImageUrl(n.image_path); return u ? html`<img class="${cls}" src="${u}" alt="" loading="lazy" decoding="async">` : ''; };

// 写真を長い辺1280pxまでに小さくして WebP（だめなら JPEG）にする
export async function prepareImage(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error('写真（画像）のファイルを選んでください');
  const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => null);
  if (!bmp) throw new Error('この写真は読みこめませんでした');
  const scale = Math.min(1, 1280 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas'); c.width = Math.round(bmp.width * scale); c.height = Math.round(bmp.height * scale);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  const toBlob = (type, q) => new Promise((res) => c.toBlob(res, type, q));
  let blob = await toBlob('image/webp', 0.82); let ext = 'webp';
  if (!blob || blob.type !== 'image/webp') { blob = await toBlob('image/jpeg', 0.85); ext = 'jpg'; }
  if (!blob) throw new Error('写真の変換に失敗しました');
  if (blob.size > 2 * 1024 * 1024) throw new Error('写真が大きすぎます（2MBまで）');
  return { blob, path: `${crypto.randomUUID()}.${ext}` };
}
export async function uploadNoticeImage(prepared) {
  const { error } = await sb.storage.from(BUCKET).upload(prepared.path, prepared.blob, { contentType: prepared.blob.type, upsert: false });
  if (error) throw error;
  return prepared.path;
}
export async function removeNoticeImage(path) {
  if (!path || !PATH_RE.test(path)) return;
  const { error } = await sb.storage.from(BUCKET).remove([path]);
  if (error) console.warn(error);
}

export async function loadNotices(force = false) {
  if (!force && cache && Date.now() - cachedAt < 120000) return cache;
  const { data, error } = await sb.from('announcements').select('id,title,body,pinned,created_at,image_path')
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
          ${noticeImg(n, 'notice-photo')}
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
      <li><button type="button" data-notice="${n.id}">${noticeImg(n, 'side-notice-thumb')}${n.id > seenId() ? html`<span class="notice-new">NEW</span>` : ''}<span class="side-notice-title">${n.title}</span><small>${timeAgo(n.created_at)}</small></button></li>`)}</ul>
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
