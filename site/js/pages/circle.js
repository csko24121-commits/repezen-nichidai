// サークルの詳細（参加・退出・メンバー・掲示板への入口）
import { sb, state, html, mount, icon, showError, busy, go, toast, confirmBox, userChip, getProfiles, multiline, refreshPoints } from '../lib.js';

export async function render(app, id) {
  const cid = Number(id);
  const draw = async () => {
    const [cRes, mRes, bRes] = await Promise.all([
      sb.from('circles').select('*').eq('id', cid).maybeSingle(),
      sb.from('circle_members').select('user_id, role, joined_at').eq('circle_id', cid).order('joined_at').limit(60),
      sb.from('boards').select('id').eq('circle_id', cid).maybeSingle(),
    ]);
    if (cRes.error) throw cRes.error;
    const c = cRes.data;
    if (!c) {
      mount(app, html`<div class="card center"><p>このサークルは見つかりません。</p><a class="btn" href="#/circles">サークル一覧へ</a></div>`);
      return;
    }
    const members = mRes.data || [];
    const people = await getProfiles(members.map((m) => m.user_id));
    const myRole = members.find((m) => m.user_id === state.me.id)?.role;
    const joined = !!myRole || state.myCircleIds.has(cid);

    mount(app, html`
      <div class="page-head"><a class="back" href="#/circles">${icon('back')}</a><h2>${c.name}</h2></div>
      <section class="card">
        <div class="post-body">${c.description ? multiline(c.description) : html`<span class="muted">（説明なし）</span>`}</div>
        <p class="muted small">${icon('users', 14)} メンバー ${c.member_count}人</p>
        <div class="row wrap">
          ${bRes.data ? html`<a class="btn" href="#/b/${bRes.data.id}">${icon('chat', 16)} サークルの掲示板</a>` : ''}
          ${!joined ? html`<button class="btn" id="join">参加する</button>` : ''}
          ${joined && myRole !== 'owner' ? html`<button class="btn ghost" id="leave">抜ける</button>` : ''}
          ${myRole === 'owner' || state.me.is_admin ? html`<button class="btn ghost danger-text" id="del">サークルを削除</button>` : ''}
        </div>
      </section>
      <h3 class="section-title">メンバー</h3>
      <div class="list">
        ${members.map((m) => html`<div class="friend-row">${userChip(people[m.user_id], { sub: true })}${m.role === 'owner' ? html`<span class="tag">作った人</span>` : ''}</div>`)}
      </div>`);

    const j = app.querySelector('#join');
    if (j) j.onclick = () => busy(j, async () => {
      const { error } = await sb.rpc('join_circle', { p_circle: cid });
      if (error) return showError(error);
      state.myCircleIds.add(cid);
      toast('サークルに参加しました！');
      await refreshPoints();
      await draw();
    });
    const l = app.querySelector('#leave');
    if (l) l.onclick = () => busy(l, async () => {
      if (!confirmBox('このサークルを抜けますか？')) return;
      const { error } = await sb.rpc('leave_circle', { p_circle: cid });
      if (error) return showError(error);
      state.myCircleIds.delete(cid);
      await draw();
    });
    const d = app.querySelector('#del');
    if (d) d.onclick = () => busy(d, async () => {
      if (!confirmBox('サークルを削除しますか？\nサークルの掲示板と投稿もすべて消えて、元に戻せません。')) return;
      const { error } = await sb.rpc('delete_circle', { p_circle: cid });
      if (error) return showError(error);
      state.myCircleIds.delete(cid);
      toast('サークルを削除しました');
      go('/circles');
    });
  };
  await draw();
}
