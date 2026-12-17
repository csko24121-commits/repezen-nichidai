import { sb, state, html, mount, avatarSVG, nameClass, icon, showError, busy, loadMe, toast, confirmBox, getProfiles, timeAgo, facultyName, departmentName } from '../lib.js';
import { profileForm, wireProfileForm, saveProfileForm } from './onboarding.js';

export async function render(app) {
  const me = state.me;
  const [ptsRes, blkRes] = await Promise.all([
    sb.from('point_events').select('*').order('created_at', { ascending: false }).limit(30),
    sb.from('blocks').select('blocked_id,created_at'),
  ]);
  const blocked = blkRes.data || [];
  const blockedProfiles = await getProfiles(blocked.map((b) => b.blocked_id));

  mount(app, html`
    <section class="card me-head">
      ${avatarSVG(me.equipped, 88)}
      <div>
        <div class="me-name nick ${nameClass(me)}">${me.nickname}</div>
        <div class="muted small">${facultyName(me.faculty_id)} ${departmentName(me.department_id)} ${me.grade ? me.grade + '年' : ''}</div>
        <a class="points-chip big" href="#/shop">${icon('star', 16)} ${me.points}pt ・ ショップへ</a>
      </div>
    </section>

    <details class="card">
      <summary>プロフィールを編集</summary>
      <form class="stack" id="pf">${profileForm(me)}<button class="btn" type="submit">保存</button></form>
    </details>

    <details class="card">
      <summary>ポイントの履歴</summary>
      <div class="list compact">
        ${(ptsRes.data || []).map((p) => html`<div class="pt-row"><span>${p.reason}</span><span class="${p.amount > 0 ? 'plus' : 'minus'}">${p.amount > 0 ? '+' : ''}${p.amount}</span><span class="muted small">${timeAgo(p.created_at)}</span></div>`)}
        ${(ptsRes.data || []).length ? '' : html`<p class="muted small">まだありません</p>`}
      </div>
    </details>

    <details class="card">
      <summary>ブロックしている人（${blocked.length}）</summary>
      <div class="list compact">
        ${blocked.map((b) => html`<div class="friend-row"><span>${blockedProfiles[b.blocked_id]?.nickname}</span><button class="btn small ghost" data-unblock="${b.blocked_id}">解除</button></div>`)}
        ${blocked.length ? '' : html`<p class="muted small">いません</p>`}
      </div>
    </details>

    <div class="card links">
      ${me.is_admin ? html`<a href="#/admin">${icon('shield', 18)} 管理画面</a>` : ''}
      <a href="#/terms">利用規約・プライバシーポリシー</a>
      <button class="linklike" id="logout">ログアウト</button>
      <button class="linklike danger-text" id="delete">退会する（データをすべて削除）</button>
    </div>`);

  const pf = app.querySelector('#pf');
  wireProfileForm(pf, me);
  pf.onsubmit = async (e) => {
    e.preventDefault();
    await busy(pf.querySelector('[type=submit]'), async () => {
      try { await saveProfileForm(pf); await loadMe(); toast('保存しました'); render(app); } catch (err) { showError(err); }
    });
  };
  app.querySelectorAll('[data-unblock]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const { error } = await sb.from('blocks').delete().eq('blocked_id', b.dataset.unblock).eq('blocker_id', me.id);
      if (error) return showError(error);
      render(app);
    });
  });
  app.querySelector('#logout').onclick = () => sb.auth.signOut();
  app.querySelector('#delete').onclick = async () => {
    if (!confirmBox('本当に退会しますか？\n投稿・時間割・ポイント・アイテムなど、すべてのデータが消えて元に戻せません。')) return;
    if (!confirmBox('最終確認です。退会してすべてのデータを削除します。')) return;
    const { error } = await sb.rpc('delete_my_account');
    if (error) return showError(error);
    await sb.auth.signOut({ scope: 'local' });
    toast('退会しました。ご利用ありがとうございました');
  };
}
