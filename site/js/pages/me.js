import { sb, state, html, mount, avatarSVG, nameClass, icon, getProfiles, timeAgo, facultyName, departmentName, xpBar, badgeIcon, userChip } from '../lib.js';

export async function render(app) {
  const me = state.me;
  const [ptsRes, fpRes] = await Promise.all([
    sb.from('point_events').select('*').order('created_at', { ascending: false }).limit(30),
    sb.rpc('my_footprints'),
  ]);
  const footprints = fpRes.data || [];
  const visitors = await getProfiles(footprints.map((f) => f.id));
  mount(app, html`
    <div class="page-head me-toolbar">
      <h2>マイページ</h2>
      <a class="btn small ghost" href="#/settings">設定</a>
    </div>
    <section class="card me-head">
      ${avatarSVG(me.equipped, 88)}
      <div>
        <div class="me-name"><span class="nick ${nameClass(me)}">${me.nickname}</span>${badgeIcon(me)}</div>
        <div class="muted small">${facultyName(me.faculty_id)} ${departmentName(me.department_id)} ${me.grade ? me.grade + '年' : ''}</div>
        <a class="points-chip big" href="#/play">${icon('star', 16)} ${me.points}pt ・ あそぶへ</a>
      </div>
    </section>
    <section class="card">
      ${xpBar(me.xp)}
      <div class="row wrap">
        <a class="btn small" href="#/u/${me.id}">${icon('user', 14)} 自分のプロフィール・ルーム</a>
        <a class="btn small ghost" href="#/achievements">${icon('medal', 14)} 実績バッジ</a>
        <a class="btn small ghost" href="#/settings/profile">${icon('edit', 14)} プロフィールを編集</a>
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
        ${(ptsRes.data || []).map((p) => html`<div class="pt-row"><span>${p.reason}</span><span class="${p.amount > 0 ? 'plus' : 'minus'}">${p.amount > 0 ? '+' : ''}${p.amount}</span><span class="muted small">${timeAgo(p.created_at)}</span></div>`)}
        ${(ptsRes.data || []).length ? '' : html`<p class="muted small">まだありません</p>`}
      </div>
    </details>`);
}
