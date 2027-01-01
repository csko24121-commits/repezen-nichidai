// いいねした人の一覧（投稿した本人だけが見られる。だれが見てよいかはデータベースの関数で確認する）
import { sb, html, openSheet, getProfiles, userChip, timeAgo, showError } from './lib.js';

export const LIKE_NOTE = 'いいねすると、投稿した人にあなたのニックネームが見えます（ほかの人には見えません）';

// count：画面に出ているいいねの数。名前を出せない分は「ほか○人」とだけ書く
export async function openLikers(kind, id, count) {
  try {
    const { data, error } = await sb.rpc('post_likers', { p_kind: kind, p_id: id });
    if (error) throw error;
    const people = await getProfiles(data.map((r) => r.user_id));
    const others = Math.max(0, count - data.length);
    return openSheet(html`
      <h3>いいねした人</h3>
      <div class="list compact">${data.map((r) => html`
        <div class="friend-row">${userChip(people[r.user_id], { sub: true })}<span class="muted small">${timeAgo(r.liked_at)}</span></div>`)}</div>
      ${others ? html`<p class="muted small">${data.length ? 'ほか' : ''}${others}人（名前は出せません）</p>` : ''}
      <p class="muted small">この一覧は、投稿したあなただけが見られます。</p>`, (body, close) => {
      body.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
    });
  } catch (e) {
    showError(e);
    return null;
  }
}
