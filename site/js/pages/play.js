// 「あそぶ」：レベル・連続ログイン・各メニューへの入口
import { state, html, mount, icon, avatarSVG, xpBar } from '../lib.js';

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

export function render(app) {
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
    <div class="menu-grid">
      ${MENU.map(([href, ic, title, sub, cls]) => html`
        <a class="menu-card ${cls}" href="${href}">${icon(ic, 26)}<b>${title}</b><span>${sub}</span></a>`)}
    </div>`);
}
