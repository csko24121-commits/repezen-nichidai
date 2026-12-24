// あそぶ：ガチャ・ショップ・きせかえ への入り口
import { mascotCut, state, html, mount, icon, avatarSVG, nameClass } from '../lib.js';
import { GACHA_COST } from './gacha.js';

let removeWalletListener;

export function destroy() {
  removeWalletListener?.();
  removeWalletListener = null;
}

export async function render(app) {
  const userId = state.me.id;
  mount(app, html`
    <div class="play-hub">
      <div class="page-head peze-page-head"><h2>あそぶ</h2>${mascotCut('play')}</div>

      <section class="card play-me" data-play-me></section>

      <nav class="play-main" aria-label="あそぶメニュー">
        <a class="play-tile gacha" href="#/gacha">
          <span class="play-tile-art" aria-hidden="true">${icon('gacha', 30)}</span>
          <span class="play-tile-text"><b>ガチャ</b><small>着せ替えアイテムが当たる</small></span>
          <span class="play-tile-tag">1回 ${GACHA_COST[1]}pt</span>
        </a>
        <a class="play-tile shop" href="#/shop">
          <span class="play-tile-art" aria-hidden="true">${icon('shop', 30)}</span>
          <span class="play-tile-text"><b>ショップ</b><small>ほしいアイテムを選んで買う</small></span>
          <span class="play-tile-tag">試着できる</span>
        </a>
        <a class="play-tile dress" href="#/dressup">
          <span class="play-tile-art" aria-hidden="true">${icon('user', 30)}</span>
          <span class="play-tile-text"><b>きせかえ</b><small>持っているアイテムで見た目を変える</small></span>
          <span class="play-tile-tag">無料</span>
        </a>
      </nav>


      <nav class="play-destinations" aria-label="そのほか">
        <a href="#/ranking">${icon('trophy', 22)}<span><strong>ランキング</strong><small>今月たくさんポイントをためた人</small></span></a>
      </nav>

      <details class="card play-howto">
        <summary>ポイントのため方</summary>
        <ul class="small">
          <li>スレッドを立てる 5pt・返信やひとこと 2pt・いいねされる 5pt・チャットは2回話すと1pt（ふだんの行動は1日30ptまで）</li>
          <li>ログインボーナス・ミッション・実績のごほうびは別にもらえます</li>
          <li>ガチャで持っているアイテムが出たら10pt返ってきます</li>
        </ul>
      </details>
    </div>`);

  const meBox = app.querySelector('[data-play-me]');
  const drawMe = () => {
    if (!meBox.isConnected || state.me?.id !== userId) return;
    const me = state.me;
    const remaining = Math.max(0, GACHA_COST[1] - me.points);
    mount(meBox, html`
      <a class="play-me-av" href="#/dressup" aria-label="きせかえを開く">${avatarSVG(me.equipped, 72)}<span class="play-me-edit">${icon('edit', 14)}</span></a>
      <div class="play-me-main">
        <div class="nick ${nameClass(me)}">${me.nickname}</div>
        <div class="play-me-points">${icon('star', 20)} <strong>${me.points}</strong><small>pt</small></div>
        <div class="play-me-next ${remaining ? '' : 'ok'}">${remaining ? `ガチャまであと ${remaining}pt` : 'ガチャが引けます！'}</div>
      </div>`);
  };
  destroy();
  drawMe();
  document.addEventListener('me-changed', drawMe);
  removeWalletListener = () => document.removeEventListener('me-changed', drawMe);
}
