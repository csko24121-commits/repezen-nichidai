// プロフィール（マイルーム・伝言板・実績・ひとこと・サークル）。見に来ると足あとが残る
import { sb, state, html, mount, icon, avatarSVG, nameClass, badgeIcon, xpBar, levelOf, titleFor, getProfiles, forgetProfile,
  roomView, showError, busy, refreshPoints, reportDialog, confirmBox, toast, timeAgo, userChip, multiline } from '../lib.js';
import { diaryList } from './feed.js';

export async function render(app, uid) {
  const me = state.me;
  const isMe = uid === me.id;
  if (!isMe) sb.rpc('visit_profile', { p_user: uid }).then(() => {}, () => {});   // 足あと（失敗しても表示は続ける）

  forgetProfile(uid);
  const p = (await getProfiles([uid]))[uid];
  if (!p || p.nickname === '退会したユーザー') {
    mount(app, html`<div class="card center"><p>このユーザーは見つかりません。</p><a class="btn" href="#/">ホームへ</a></div>`);
    return;
  }
  const [achRes, cmRes] = await Promise.all([
    sb.from('user_achievements').select('code').eq('user_id', uid),
    sb.from('circle_members').select('circle_id, circles(id, name)').eq('user_id', uid).limit(20),
  ]);
  const achs = (achRes.data || []).map((x) => state.achMap[x.code]).filter(Boolean).sort((a, b) => a.sort - b.sort);
  const lv = isMe ? null : levelOf(p);

  mount(app, html`
    <section class="card profile-head">
      ${avatarSVG(p.equipped, 88)}
      <div class="profile-main">
        <div class="me-name"><span class="nick ${nameClass(p)}">${p.nickname}</span>${badgeIcon(p)}</div>
        <div class="muted small">${[p.faculty_name, p.department_name, p.grade ? p.grade + '年' : ''].filter(Boolean).join(' ')}</div>
        ${isMe ? xpBar(me.xp) : html`<div><b>Lv.${lv}</b> <span class="title-chip">${titleFor(lv)}</span></div>`}
      </div>
    </section>
    ${isMe ? html`<p class="notice">これはあなたのプロフィールです。ほかの人にはこう見えます。</p>` : ''}

    <h3 class="section-title">${icon('room', 16)} ${isMe ? 'マイルーム' : p.nickname + 'さんのルーム'}</h3>
    <div id="room"></div>

    <h3 class="section-title">${icon('note', 16)} 伝言板</h3>
    <div id="notes"></div>

    ${achs.length ? html`
      <h3 class="section-title">${icon('medal', 16)} 実績バッジ（${achs.length}）</h3>
      <div class="card badge-shelf">${achs.map((a) => html`<span class="badge-big" title="${a.name}：${a.description}">${a.icon}</span>`)}</div>` : ''}

    ${(cmRes.data || []).length ? html`
      <h3 class="section-title">${icon('users', 16)} サークル</h3>
      <div class="chips">${cmRes.data.filter((m) => m.circles).map((m) => html`<a class="chip" href="#/c/${m.circles.id}">${m.circles.name}</a>`)}</div>` : ''}

    <h3 class="section-title">${icon('note', 16)} ひとこと</h3>
    <div id="diaries"></div>`);

  await Promise.all([
    drawRoom(app.querySelector('#room'), uid, isMe),
    drawNotes(app.querySelector('#notes'), uid, isMe),
    diaryList(app.querySelector('#diaries'), { author: uid, limit: 10 }),
  ]);
}

async function drawRoom(el, uid, isMe) {
  const { data, error } = await sb.rpc('get_room', { p_owner: uid });
  if (error) throw error;
  mount(el, html`
    <div class="card room-card">
      ${roomView(data?.room || {})}
      <div class="room-actions">
        <span class="muted small">${icon('heart', 14)} ${data?.like_count ?? 0}</span>
        ${isMe ? html`<a class="btn small" href="#/room">${icon('edit', 14)} ルームを編集</a>`
          : data?.liked_today ? html`<span class="badge">今日はいいね済み</span>`
          : html`<button class="btn small" id="likeRoom">${icon('heart', 14)} いいね</button>`}
      </div>
    </div>`);
  const b = el.querySelector('#likeRoom');
  if (b) b.onclick = () => busy(b, async () => {
    const { error: e } = await sb.rpc('like_room', { p_owner: uid });
    if (e) return showError(e);
    toast('ルームにいいねしました');
    await refreshPoints();
    await drawRoom(el, uid, isMe);
  });
}

async function drawNotes(el, uid, isMe) {
  const { data: notes, error } = await sb.from('room_notes').select('*').eq('owner_id', uid)
    .order('created_at', { ascending: false }).limit(20);
  if (error) throw error;
  const people = await getProfiles(notes.map((n) => n.author_id));
  const me = state.me;
  mount(el, html`
    <div class="card notes">
      ${!isMe ? html`
        <form class="reply-form" id="nf">
          <textarea name="body" rows="2" maxlength="100" required placeholder="ひとこと残そう（100文字まで・連絡先は書けません）"></textarea>
          <button class="btn small" type="submit">書きこむ</button>
        </form>` : ''}
      ${notes.length ? notes.map((n) => html`
        <div class="note-row">
          <div class="post-head">${userChip(people[n.author_id], { size: 28 })}<span class="muted small">${timeAgo(n.created_at)}</span></div>
          <div class="post-body">${multiline(n.body)}</div>
          <div class="post-actions">
            ${n.author_id !== me.id ? html`<button class="icon-btn" data-report="${n.id}" title="通報">${icon('flag', 14)}</button>` : ''}
            ${n.author_id === me.id || isMe || me.is_admin ? html`<button class="icon-btn" data-del="${n.id}" title="削除">${icon('trash', 14)}</button>` : ''}
          </div>
        </div>`) : html`<p class="muted small">まだ書きこみはありません。</p>`}
    </div>`);

  const f = el.querySelector('#nf');
  if (f) f.onsubmit = async (e) => {
    e.preventDefault();
    await busy(f.querySelector('button'), async () => {
      const { error: e2 } = await sb.from('room_notes').insert({ owner_id: uid, body: f.elements.body.value });
      if (e2) return showError(e2);
      toast('書きこみました');
      await drawNotes(el, uid, isMe);
    });
  };
  el.querySelectorAll('[data-report]').forEach((b) => { b.onclick = () => reportDialog('room_note', Number(b.dataset.report)); });
  el.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      if (!confirmBox('この書きこみを削除しますか？')) return;
      const { error: e3 } = await sb.from('room_notes').delete().eq('id', Number(b.dataset.del));
      if (e3) return showError(e3);
      await drawNotes(el, uid, isMe);
    });
  });
}
