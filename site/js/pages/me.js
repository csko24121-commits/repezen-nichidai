import { mascotCut, sb, state, html, mount, busy, toast, showError, multiline, avatarSVG, nameClass, icon, getProfiles, timeAgo, facultyName, departmentName, xpBar, userChip } from '../lib.js';
import { destroyFriendPanel, renderFriendPanel } from '../friends.js';

export function destroy() {
  destroyFriendPanel();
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
  const [ptsRes, fpRes, fbRes] = await Promise.all([
    sb.from('point_events').select('*').order('created_at', { ascending: false }).limit(30),
    sb.rpc('my_footprints'),
    sb.from('feedback').select('id, category, body, status, admin_note, created_at').eq('user_id', me.id).order('created_at', { ascending: false }).limit(10),
  ]);
  const footprints = fpRes.data || [];
  const visitors = await getProfiles(footprints.map((f) => f.id));
  mount(app, html`
    <div class="page-head me-toolbar">
      <h2>マイページ</h2>
      ${mascotCut('profile', 'peze-profile')}
      <a class="btn small ghost" href="#/settings">設定</a>
    </div>
    <section class="card me-head">
      ${avatarSVG(me.equipped, 88)}
      <div>
        <div class="me-name"><span class="nick ${nameClass(me)}">${me.nickname}</span></div>
        <div class="muted small">${facultyName(me.faculty_id)} ${departmentName(me.department_id)} ${me.grade ? me.grade + '年' : ''}</div>
        <a class="points-chip big" href="#/play">${icon('star', 16)} ${me.points}pt ・ あそぶへ</a>
      </div>
    </section>
    <section class="card">
      ${xpBar(me.xp)}
      <div class="row wrap">
        <a class="btn small" href="#/u/${me.id}">${icon('user', 14)} 自分のプロフィール</a>
        <a class="btn small ghost" href="#/settings/profile">${icon('edit', 14)} プロフィールを編集</a>
        <a class="btn small ghost" href="#/me/friends">${icon('users', 16)} フレンド</a>
      </div>
    </section>

    <details class="card">
      <summary>${icon('foot', 18)} 足あと（最近30日・${footprints.length}人）</summary>
      <div class="list compact">
        ${footprints.map((f) => html`<div class="friend-row">${userChip(visitors[f.id], { sub: true })}<span class="muted small">${timeAgo(f.visited_at)}</span></div>`)}
        ${footprints.length ? '' : html`<p class="muted small">まだだれも来ていません</p>`}
      </div>
      <a class="settings-inline-link" href="#/settings/privacy">足あとの設定</a>
    </details>

    <details class="card">
      <summary>ポイントの履歴</summary>
      <div class="list compact">
        ${(ptsRes.data || []).map((p) => html`<div class="pt-row"><span>${p.reason?.startsWith('実績：') ? 'ボーナスポイント' : p.reason}</span><span class="${p.amount > 0 ? 'plus' : 'minus'}">${p.amount > 0 ? '+' : ''}${p.amount}</span><span class="muted small">${timeAgo(p.created_at)}</span></div>`)}
        ${(ptsRes.data || []).length ? '' : html`<p class="muted small">まだありません</p>`}
      </div>
    </details>

    <section class="card feedback-card">
      <h3>運営に意見を届ける</h3>
      <p class="small muted">「こんな機能がほしい」「ここが使いにくい」「バグを見つけた」など、なんでも送ってください。運営の2人が全部読んでいます。ほかの人には見えません。</p>
      <form class="feedback-form">
        <div class="feedback-cats" role="radiogroup" aria-label="意見の種類">
          ${FB_CATS.map((c, i) => html`<label><input type="radio" name="category" value="${c}" ${i === 0 ? 'checked' : ''}><span>${c}</span></label>`)}
        </div>
        <textarea name="body" rows="4" maxlength="1000" required placeholder="ここに書いてください"></textarea>
        <div class="feedback-foot"><span class="muted small feedback-count">0 / 1000</span><button class="btn" type="submit">送る</button></div>
      </form>
      ${(fbRes.data || []).length ? html`
        <details class="feedback-mine">
          <summary>送った意見（${fbRes.data.length}件）</summary>
          <ul>${fbRes.data.map((f) => html`
            <li>
              <div class="feedback-meta"><span class="feedback-status s-${f.status}">${FB_STATUS[f.status] || ''}</span><span class="muted small">${f.category}・${timeAgo(f.created_at)}</span></div>
              <div class="small">${multiline(f.body)}</div>
              ${f.admin_note ? html`<div class="feedback-reply small"><b>運営より：</b>${multiline(f.admin_note)}</div>` : ''}
            </li>`)}</ul>
        </details>` : ''}
    </section>`);

  const form = app.querySelector('.feedback-form');
  const counter = app.querySelector('.feedback-count');
  form.elements.body.oninput = () => { counter.textContent = `${form.elements.body.value.length} / 1000`; };
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form.querySelector('button[type=submit]'), async () => {
      const { error } = await sb.rpc('send_feedback', { p_category: form.elements.category.value, p_body: form.elements.body.value });
      if (error) throw error;
      toast('送りました！ありがとうございます');
      await render(app);
    }).catch(showError);
  };
}

const FB_CATS = ['要望', '不具合', '感想', 'その他'];
const FB_STATUS = { new: '送信ずみ', read: '運営が読みました', done: '対応しました' };
