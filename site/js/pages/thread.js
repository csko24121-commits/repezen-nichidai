import { sb, state, html, raw, mount, icon, userChip, textClass, multiline, getProfiles, timeAgo, showError, busy, refreshPoints, reportDialog, confirmBox, toast, go, catLabel, statusBadge } from '../lib.js';
import { canPost } from './board.js';

export async function render(app, id) {
  const threadId = Number(id);

  const draw = async () => {
    const { data: t, error } = await sb.from('threads').select('*, boards(id,name,kind,faculty_id,department_id)').eq('id', threadId).maybeSingle();
    if (error) throw error;
    if (!t) {
      mount(app, html`<div class="card center"><p>この相談は見つかりません（削除されたかもしれません）。</p><a class="btn" href="#/">ホームへ</a></div>`);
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
    const postable = canPost(t.boards);
    const asker = mine(t.author_id);
    const solved = !!t.solved_at;
    const best = replies.find((r) => r.id === t.best_reply_id);
    const others = replies.filter((r) => r.id !== t.best_reply_id);
    const num = new Map(replies.map((r, i) => [r.id, i + 1]));
    const replyCard = (r, isBest) => html`
          <div class="reply card ${isBest ? 'best' : ''}">
            ${isBest ? html`<div class="best-label">${icon('star', 14)} ベストアンサー</div>` : ''}
            <div class="post-head">${userChip(profiles[r.author_id])}<span class="muted small">#${num.get(r.id)} · ${timeAgo(r.created_at)}</span></div>
            <div class="post-body ${textClass(profiles[r.author_id])}">${multiline(r.body)}</div>
            ${actions('reply', r, myReplyLikes.has(r.id))}
            ${asker && !solved && !mine(r.author_id) ? html`<button class="btn small best-btn" data-best="${r.id}">${icon('star', 14)} ベストアンサーにする</button>` : ''}
          </div>`;

    const actions = (kind, item, liked) => html`
      <div class="post-actions">
        <button class="like ${liked ? 'on' : ''}" data-like="${kind}:${item.id}" ${mine(item.author_id) ? raw('disabled title="自分の投稿にはいいねできません"') : ''}>${icon('heart', 16)} ${item.like_count}</button>
        ${!mine(item.author_id) ? html`<button class="icon-btn" data-report="${kind}:${item.id}" title="通報">${icon('flag', 16)}</button>` : ''}
        ${mine(item.author_id) || me.is_admin ? html`<button class="icon-btn" data-del="${kind}:${item.id}" title="削除">${icon('trash', 16)}</button>` : ''}
      </div>`;

    mount(app, html`
      <div class="page-head">
        <a class="back" href="#/b/${t.board_id}">${icon('back')}</a>
        <div><div class="muted small">${t.boards?.name}</div></div>
      </div>
      <article class="post card">
        <div class="post-head">${userChip(profiles[t.author_id], { sub: true })}<span class="muted small">${timeAgo(t.created_at)}</span></div>
        <div class="thread-tags">${statusBadge(t)}<span class="tag cat-${t.category || 'other'}">${catLabel(t.category)}</span></div>
        <h2 class="post-title">${t.title}</h2>
        <div class="post-body ${textClass(profiles[t.author_id])}">${multiline(t.body)}</div>
        ${actions('thread', t, likedThread)}
      </article>
      ${asker && !solved ? html`
        <div class="notice solve-box">
          ${replies.length ? 'いちばん助かった回答に「ベストアンサー」を選んでね。回答した人に +10pt が届きます。' : 'まだ回答がありません。だれかが答えてくれるのを待とう。'}
          <button class="linklike small" id="solvedSelf">回答なしで解決した</button>
        </div>` : ''}
      ${solved && !best ? html`<p class="notice">この相談は解決済みです。</p>` : ''}
      <h3 class="section-title">回答 ${replies.length}件</h3>
      <div class="replies">
        ${best ? replyCard(best, true) : ''}
        ${others.map((r) => replyCard(r, false))}
      </div>
      ${postable ? html`
        <form class="reply-form card" id="rf">
          <textarea name="body" rows="3" maxlength="2000" placeholder="${asker ? '補足やお礼を書く' : '知っていることを教えてあげよう（個人情報は書かないでね）'}" required></textarea>
          ${!asker && !solved ? html`<p class="muted small">ベストアンサーに選ばれると +10pt</p>` : ''}
          <button class="btn" type="submit">${asker ? '書きこむ' : '回答する'}</button>
        </form>` : html`<p class="notice">この掲示板には所属している人だけが返信できます。</p>`}`);

    app.querySelectorAll('[data-like]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const [kind, rid] = b.dataset.like.split(':');
        const table = kind === 'thread' ? 'thread_likes' : 'reply_likes';
        const col = kind === 'thread' ? 'thread_id' : 'reply_id';
        const on = b.classList.contains('on');
        const { error: e } = on
          ? await sb.from(table).delete().eq(col, Number(rid)).eq('user_id', me.id)
          : await sb.from(table).insert({ [col]: Number(rid) });
        if (e) return showError(e);
        await draw();
      });
    });
    app.querySelectorAll('[data-report]').forEach((b) => {
      b.onclick = () => { const [kind, rid] = b.dataset.report.split(':'); reportDialog(kind, Number(rid)); };
    });
    app.querySelectorAll('[data-del]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const [kind, rid] = b.dataset.del.split(':');
        if (!confirmBox(kind === 'thread' ? 'この相談を削除しますか？（回答もすべて消えます）' : 'この回答を削除しますか？')) return;
        const { error: e } = await sb.from(kind === 'thread' ? 'threads' : 'replies').delete().eq('id', Number(rid));
        if (e) return showError(e);
        toast('削除しました');
        if (kind === 'thread') go('/b/' + t.board_id); else await draw();
      });
    });
    app.querySelectorAll('[data-best]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        if (!confirmBox('この回答をベストアンサーにしますか？（あとから変えられません）')) return;
        const { error: e } = await sb.rpc('mark_best_answer', { p_thread: threadId, p_reply: Number(b.dataset.best) });
        if (e) return showError(e);
        toast('ベストアンサーを選びました。解決おめでとう！');
        await draw();
      });
    });
    const sv = app.querySelector('#solvedSelf');
    if (sv) sv.onclick = () => busy(sv, async () => {
      if (!confirmBox('この相談を「解決済み」にしますか？')) return;
      const { error: e } = await sb.rpc('mark_solved', { p_thread: threadId });
      if (e) return showError(e);
      await draw();
    });
    const rf = app.querySelector('#rf');
    if (rf) rf.onsubmit = async (e) => {
      e.preventDefault();
      await busy(rf.querySelector('button'), async () => {
        const { error: e2 } = await sb.from('replies').insert({ thread_id: threadId, body: rf.elements.body.value });
        if (e2) return showError(e2);
        await refreshPoints();
        await draw();
        window.scrollTo(0, document.body.scrollHeight);
      });
    };
  };
  await draw();
}
