// 「あそぶ」：レベル・連続ログイン・デイリーミッション・各メニューへの入口
import { sb, state, html, mount, icon, avatarSVG, xpBar, showError, busy, refreshPoints } from '../lib.js';

// デイリーミッションのカード（ホームでも使う）
export async function missionCard(container, opts = {}) {
  const { data, error } = await sb.rpc('get_daily_missions');
  if (error) throw error;
  const list = data.missions || [];
  const done = list.filter((m) => m.claimed).length;
  const allClaimed = list.length > 0 && done === list.length;

  mount(container, html`
    <section class="card missions">
      <div class="missions-head">
        <h3>${icon('gift', 18)} 今日のミッション</h3>
        <span class="muted small">${done}/${list.length} 達成・毎日0時に変わります</span>
      </div>
      ${list.map((m) => html`
        <div class="mission ${m.claimed ? 'claimed' : ''}">
          <div class="mission-main">
            <div class="mission-label">${m.label}</div>
            <div class="mission-bar"><div class="mission-fill" style="width:${Math.round((m.progress / m.goal) * 100)}%"></div></div>
            <div class="muted small">${m.progress}/${m.goal}・ごほうび ${m.reward}pt</div>
          </div>
          ${m.claimed ? html`<span class="badge">受取済み</span>`
            : m.progress >= m.goal ? html`<button class="btn small" data-claim="${m.code}">受け取る</button>`
            : html`<span class="muted small">あと${m.goal - m.progress}</span>`}
        </div>`)}
      <div class="mission complete-row">
        <div class="mission-main"><div class="mission-label">ぜんぶ達成でコンプリートボーナス</div>
          <div class="muted small">ごほうび ${data.complete_reward}pt</div></div>
        ${data.complete_claimed ? html`<span class="badge">受取済み</span>`
          : allClaimed ? html`<button class="btn small" data-claim="complete">受け取る</button>`
          : html`<span class="muted small">${done}/${list.length}</span>`}
      </div>
      ${opts.compact ? html`<a class="small" href="#/play">あそぶページへ</a>` : ''}
    </section>`);

  container.querySelectorAll('[data-claim]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const { error: e } = await sb.rpc('claim_mission', { p_code: b.dataset.claim });
      if (e) return showError(e);
      await refreshPoints();
      await missionCard(container, opts);
    });
  });
}

const MENU = [
  ['#/chat', 'chat', 'ランダムチャット', '知らない日大生と1対1', 'm-rank'],
  ['#/gacha', 'gacha', 'ガチャ', 'アバターや家具が当たる', 'm-gacha'],
  ['#/room', 'room', 'マイルーム', '家具を置いて部屋づくり', 'm-room'],
  ['#/shop', 'gift', 'ショップ', 'ポイントでお買いもの', 'm-shop'],
  ['#/ranking', 'trophy', 'ランキング', '今月の個人・学部対抗', 'm-rank'],
  ['#/achievements', 'medal', '実績バッジ', '集めて名前の横に飾ろう', 'm-ach'],
  ['#/circles', 'users', 'サークル', '趣味の仲間とつながる', 'm-circle'],
  ['#/feed', 'note', 'ひとこと', 'みんなのつぶやき', 'm-feed'],
];

export async function render(app) {
  const me = state.me;
  mount(app, html`
    <div class="page-head"><h2>あそぶ</h2></div>
    <section class="card play-me">
      ${avatarSVG(me.equipped, 64)}
      <div class="play-me-main">
        <a class="nick-link" href="#/u/${me.id}"><b>${me.nickname}</b></a>
        ${xpBar(me.xp)}
        <div class="play-stats">
          <span>${icon('star', 14)} ${me.points}pt</span>
          <span>🔥 ${me.login_streak || 0}日連続ログイン</span>
        </div>
      </div>
    </section>
    <div id="missions"><div class="card loading small">ミッションを読み込み中…</div></div>
    <div class="menu-grid">
      ${MENU.map(([href, ic, title, sub, cls]) => html`
        <a class="menu-card ${cls}" href="${href}">${icon(ic, 26)}<b>${title}</b><span>${sub}</span></a>`)}
    </div>`);
  await missionCard(app.querySelector('#missions'));
}
