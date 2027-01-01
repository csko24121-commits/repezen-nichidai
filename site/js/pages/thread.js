import { sb, state, html, raw, mount, icon, userChip, textClass, multiline, getProfiles, timeAgo, showError, busy, refreshPoints, reportDialog, confirmBox, toast, go , expiryInfo } from '../lib.js';
import { canPost } from './board.js';
import { sendThreadReply, setPostLike } from '../post-actions.js';
import { openLikers, LIKE_NOTE } from '../likers.js';
import { boostBadge, boostButton, openBoostSheet } from '../boost.js';
import { postImageUrl, removePostImage, photoButton, bindPhoto } from '../post-images.js';

export async function render(app, id) {
  const threadId = Number(id);

  const draw = async () => {
    const { data: t, error } = await sb.from('threads').select('*, boards(id,name,kind,faculty_id,department_id,circle_id)').eq('id', threadId).maybeSingle();
    if (error) throw error;
    if (!t) {
      mount(app, html`<div class="card center"><p>この投稿は見つかりません（削除されたかもしれません）。</p><a class="btn" href="#/">ホームへ</a></div>`);
      return;
    }
    const [rRes, tlRes] = await Promise.all([
      sb.from('replies').select('*').eq('thread_id', threadId).order('created_at').limit(500),
      sb.from('thread_likes').select('thread_id').eq('thread_id', threadId),
    ]);
    if (rRes.error) throw rRes.error;
    const replies = rRes.data;
    let myReplyLikes = new Set();
    if (replies.length) {
      const { data } = await sb.from('reply_likes').select('reply_id').in('reply_id', replies.map((r) => r.id));
      myReplyLikes = new Set((data || []).map((x) => x.reply_id));
    }
    const likedThread = (tlRes.data || []).length > 0;
    const profiles = await getProfiles([t.author_id, ...replies.map((r) => r.author_id)]);
    const me = state.me;
    const mine = (uid) => uid === me.id;
    const postable = !!t.boards && canPost(t.boards);
    const asker = mine(t.author_id);
    const solved = !!t.solved_at;
    const best = replies.find((r) => r.id === t.best_reply_id);
    const others = replies.filter((r) => r.id !== t.best_reply_id);
    const num = new Map(replies.map((r, i) => [r.id, i + 1]));
    const replyCard = (r, isBest) => html`
          <article class="reply talk-thread-reply ${isBest ? 'best' : ''}">
            ${isBest ? html`<div class="best-label">${icon('star', 14)} ベスト返信</div>` : ''}
            <div class="post-head">${userChip(profiles[r.author_id])}<span class="muted small">#${num.get(r.id)} · ${timeAgo(r.created_at)}</span></div>
            ${r.body ? html`<div class="post-body ${textClass(profiles[r.author_id])}">${multiline(r.body)}</div>` : ''}
            ${postImageUrl(r.image_path) ? html`<a href="${postImageUrl(r.image_path)}" target="_blank" rel="noopener"><img class="post-photo" src="${postImageUrl(r.image_path)}" alt="返信の写真" loading="lazy" decoding="async"></a>` : ''}
            ${actions('reply', r, myReplyLikes.has(r.id))}
            ${asker && !solved && t.category !== 'chat' && !mine(r.author_id) ? html`<button class="btn small best-btn" data-best="${r.id}">${icon('star', 14)} ベスト返信にする</button>` : ''}
          </article>`;

    const actions = (kind, item, liked) => html`
      <div class="post-actions">
        ${kind === 'thread' && postable ? html`<button class="talk-action" type="button" id="focusReply">${icon('reply', 17)} リプライ ${t.reply_count}</button>` : ''}
        ${kind === 'thread' ? boostButton(t) : ''}
        ${mine(item.author_id)
          ? html`<button class="talk-action talk-like" type="button" data-likers="${kind}:${item.id}:${item.like_count}"
              title="いいねした人を見る" ${item.like_count ? '' : raw('disabled')}>${icon('heart', 17)} いいね ${item.like_count}</button>`
          : html`<button class="talk-action talk-like ${liked ? 'on' : ''}" type="button" data-like="${kind}:${item.id}"
              aria-pressed="${liked}" title="${LIKE_NOTE}">${icon('heart', 17)} いいね ${item.like_count}</button>`}
        ${!mine(item.author_id) ? html`<button class="icon-btn" data-report="${kind}:${item.id}" title="通報">${icon('flag', 16)}</button>` : ''}
        ${mine(item.author_id) || me.is_admin ? html`<button class="icon-btn" data-del="${kind}:${item.id}" title="削除">${icon('trash', 16)}</button>` : ''}
      </div>`;

    mount(app, html`
      <div class="page-head">
        <a class="back" href="#/b/${t.board_id}">${icon('back')}</a>
        <div><div class="muted small">${t.boards?.name}</div></div>
      </div>
      <article class="post card talk-thread-post">
        <div class="post-head">${userChip(profiles[t.author_id], { sub: true })}${boostBadge(t)}<span class="muted small">${timeAgo(t.created_at)}</span></div>
        ${expiryLine(t)}
        ${t.body ? html`<div class="post-body ${textClass(profiles[t.author_id])}">${multiline(t.body)}</div>` : ''}
        ${postImageUrl(t.image_path) ? html`<a href="${postImageUrl(t.image_path)}" target="_blank" rel="noopener"><img class="post-photo big" src="${postImageUrl(t.image_path)}" alt="投稿の写真" decoding="async"></a>` : ''}
        ${actions('thread', t, likedThread)}
      </article>
      ${asker && !solved && t.category !== 'chat' ? html`
        <div class="notice solve-box">
          ${replies.length ? '質問が解決したら、いちばん助かった返信を「ベスト返信」に選んでね。書いた人に +10pt が届きます。' : 'まだ返信がありません。だれかが返してくれるのを待とう。'}
          <button class="linklike small" id="solvedSelf">自分で解決した</button>
        </div>` : ''}
      <p class="muted small">${LIKE_NOTE}</p>
      <h3 class="section-title">返信 ${replies.length}件</h3>
      <div class="replies ${replies.length ? 'talk-thread-replies' : ''}">
        ${best ? replyCard(best, true) : ''}
        ${others.map((r) => replyCard(r, false))}
      </div>
      ${postable ? html`
        <form class="reply-form card" id="rf">
          <textarea name="body" rows="3" maxlength="2000" aria-label="リプライ" placeholder="リプライを書く（写真だけでもOK）"></textarea>
          ${photoButton()}
          ${!asker && !solved && t.category !== 'chat' ? html`<p class="muted small">ベスト返信に選ばれると +10pt</p>` : ''}
          <button class="btn" type="submit">リプライする</button>
        </form>` : html`<p class="notice">この掲示板には${t.boards?.kind === 'circle' ? 'サークルのメンバー' : '所属している人'}だけが返信できます。</p>`}`);

    app.querySelectorAll('[data-like]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const [kind, rid] = b.dataset.like.split(':');
        try {
          await setPostLike(kind, Number(rid), !b.classList.contains('on'), me.id);
        } catch (error) {
          return showError(error);
        }
        await draw();
      });
    });
    app.querySelectorAll('[data-likers]').forEach((b) => {
      b.onclick = () => busy(b, () => {
        const [kind, rid, count] = b.dataset.likers.split(':');
        return openLikers(kind, Number(rid), Number(count));
      });
    });
    app.querySelectorAll('[data-report]').forEach((b) => {
      b.onclick = () => { const [kind, rid] = b.dataset.report.split(':'); reportDialog(kind, Number(rid)); };
    });
    app.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const [kind, rid] = b.dataset.del.split(':');
        if (!confirmBox(kind === 'thread' ? 'この投稿を削除しますか？（返信もすべて消えます）' : 'この返信を削除しますか？')) return;
        const { error: e } = await sb.from(kind === 'thread' ? 'threads' : 'replies').delete().eq('id', Number(rid));
        if (e) return showError(e);
        if (kind === 'thread') await removePostImage(t.image_path);   // 写真も消す
        else await removePostImage(replies.find((x) => x.id === Number(rid))?.image_path);
        toast('削除しました');
        if (kind === 'thread') go('/b/' + t.board_id); else await draw();
      });
    });
    app.querySelectorAll('[data-best]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        if (!confirmBox('この返信をベスト返信にしますか？（あとから変えられません）')) return;
        const { error: e } = await sb.rpc('mark_best_answer', { p_thread: threadId, p_reply: Number(b.dataset.best) });
        if (e) return showError(e);
        toast('ベスト返信を選びました。解決おめでとう！');
        await draw();
      });
    });
    const sv = app.querySelector('#solvedSelf');
    if (sv) sv.onclick = () => busy(sv, async () => {
      if (!confirmBox('この質問を「解決済み」にしますか？')) return;
      const { error: e } = await sb.rpc('mark_solved', { p_thread: threadId });
      if (e) return showError(e);
      await draw();
    });
    const rf = app.querySelector('#rf');
    const boostBtn = app.querySelector('[data-boost]');
    if (boostBtn) boostBtn.onclick = () => openBoostSheet(t, () => draw());
    const focusReply = app.querySelector('#focusReply');
    if (focusReply && rf) focusReply.onclick = () => rf.elements.body.focus();
    const rfPhoto = rf ? bindPhoto(rf) : null;
    if (rf) rf.onsubmit = async (e) => {
      e.preventDefault();
      await busy(rf.querySelector('button[type=submit]'), async () => {
        try {
          await sendThreadReply(threadId, rf.elements.body.value, rfPhoto.get());
        } catch (error) {
          return showError(error);
        }
        rf.elements.body.value = '';
        refreshPoints().catch(console.warn);
        await draw();
        window.scrollTo(0, document.body.scrollHeight);
      });
    };
  };
  await draw();
}

// 「返信やいいねがないと ◯/◯ ◯:◯ に自動で消えます」
function expiryLine(t) {
  const e = expiryInfo(t);
  if (!e) return '';
  return html`<p class="expiry-line ${e.soon ? 'soon' : ''}">⏳ 返信やいいねがないと <b>${e.when}</b>（${e.left}）に自動で消えます</p>`;
}
