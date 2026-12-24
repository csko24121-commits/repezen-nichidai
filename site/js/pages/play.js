// あそぶ：ガチャ・ショップ・きせかえ への入り口
import { sb, state, html, mount, icon, rarityTag, avatarSVG, nameClass } from '../lib.js';
import { GACHA_COST, AVATAR_GACHA_CATEGORIES } from './gacha.js';

let removeWalletListener;

export function destroy() {
  removeWalletListener?.();
  removeWalletListener = null;
}

export async function render(app) {
  const userId = state.me.id;
  mount(app, html`
    <div class="play-hub">
      <div class="page-head"><h2>あそぶ</h2></div>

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

      <section class="card play-collection" aria-labelledby="play-collection-title">
        <div class="play-section-heading">
          <h3 id="play-collection-title">ガチャコレクション</h3>
          <a class="small" href="#/gacha">ラインナップ</a>
        </div>
        <div data-play-catalog><p class="muted small" role="status">集めたアイテムを確認中…</p></div>
      </section>

      <nav class="play-destinations" aria-label="そのほか">
        <a href="#/ranking">${icon('trophy', 22)}<span><strong>ランキング</strong><small>今月たくさんポイントをためた人</small></span></a>
        <a href="#/settings/profile">${icon('edit', 22)}<span><strong>プロフィールを変える</strong><small>ニックネーム・学部・学科・学年</small></span></a>
      </nav>

      <details class="card play-howto">
        <summary>ポイントのため方</summary>
        <ul class="small">
          <li>投稿・返信・いいね・チャットでたまります（1日100ptまで。チャットは1日30ptまで）</li>
          <li>ログインボーナス・ミッション・実績のごほうびは別にもらえます</li>
          <li>ガチャで持っているアイテムが出たら10pt返ってきます</li>
        </ul>
      </details>
    </div>`);

  const meBox = app.querySelector('[data-play-me]');
  const catalog = app.querySelector('[data-play-catalog]');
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

  try {
    const [items, mine] = await Promise.all([
      sb.from('shop_items').select('code,rarity').or('gacha_only.eq.true,avatar_gacha_only.eq.true').in('category', AVATAR_GACHA_CATEGORIES),
      sb.from('user_items').select('item_code').eq('user_id', userId),
    ]);
    if (items.error) throw items.error;
    if (mine.error) throw mine.error;
    if (catalog.isConnected) drawCollection(catalog, items.data, mine.data);
  } catch (error) {
    console.warn(error);
    if (catalog.isConnected) mount(catalog, html`<p class="muted small" role="status">コレクションを読み込めませんでした。</p>`);
  }
}

function drawCollection(container, items, mine) {
  if (!items.length) {
    mount(container, html`<p class="muted small">ガチャのアイテムはまだありません。</p>`);
    return;
  }
  const owned = new Set(mine.map((item) => item.item_code));
  const count = items.filter((item) => owned.has(item.code)).length;
  const remaining = items.length - count;
  mount(container, html`
    <div class="play-collection-total">
      <strong>${count} / ${items.length} 種類</strong>
      <span>${remaining ? `あと${remaining}種類でコンプリート` : 'コンプリート！'}</span>
    </div>
    <progress class="play-progress" value="${count}" max="${items.length}" aria-label="ガチャアイテムの収集状況"></progress>
    <ul class="play-rarities" aria-label="レア度別の収集状況">
      ${['N', 'R', 'SR', 'SSR'].map((rarity) => {
        const group = items.filter((item) => item.rarity === rarity);
        const collected = group.filter((item) => owned.has(item.code)).length;
        return html`<li>${rarityTag(rarity)}<span>${collected} / ${group.length}</span></li>`;
      })}
    </ul>`);
}
