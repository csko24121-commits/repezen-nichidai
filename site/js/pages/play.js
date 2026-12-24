import { sb, state, html, mount, icon, rarityTag } from '../lib.js';
import { GACHA_COST, AVATAR_GACHA_CATEGORIES } from './gacha.js';

const DESTINATIONS = [
  ['#/shop', 'gift', 'ショップ', 'スキンや着せ替えをポイントで交換'],
  ['#/ranking', 'trophy', 'ランキング', '今月獲得したポイントを見る'],
];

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
      <section class="card play-wallet" aria-labelledby="play-points-title">
        <div class="play-section-heading">
          <h3 id="play-points-title">ポイント</h3>
          <div class="play-balance" data-play-balance></div>
        </div>
        <p class="play-points-next" data-play-next></p>
        <p class="small">投稿や返信、ランダムチャットで貯まります。</p>
        <div class="play-links">
          <a class="btn small ghost" href="#/">ホームで会話する</a>
          <a class="btn small ghost" href="#/chat">ランダムチャット</a>
        </div>
      </section>

      <section class="card play-collection" aria-labelledby="play-collection-title">
        <div class="play-section-heading">
          <h3 id="play-collection-title">ガチャコレクション</h3>
          ${icon('gacha', 24)}
        </div>
        <div data-play-catalog><p class="muted small" role="status">集めたアイテムを確認中…</p></div>
        <a class="btn play-gacha-link" href="#/gacha">ガチャを見る <small>1回 ${GACHA_COST[1]}pt</small></a>
      </section>

      <nav class="play-destinations" aria-label="ゲームのメニュー">
        ${DESTINATIONS.map(([href, symbol, label, detail]) => html`
          <a href="${href}">
            ${icon(symbol, 23)}<span><strong>${label}</strong><small>${detail}</small></span>
          </a>`)}
      </nav>
    </div>`);

  const balance = app.querySelector('[data-play-balance]');
  const next = app.querySelector('[data-play-next]');
  const catalog = app.querySelector('[data-play-catalog]');
  const drawWallet = () => {
    if (!balance.isConnected || state.me?.id !== userId) return;
    const { points } = state.me;
    const remaining = Math.max(0, GACHA_COST[1] - points);
    mount(balance, html`${icon('star', 20)} <strong>${points}<small>pt</small></strong>`);
    next.textContent = remaining ? `ガチャまであと ${remaining}pt` : 'ガチャが引けます';
  };
  destroy();
  drawWallet();
  document.addEventListener('me-changed', drawWallet);
  removeWalletListener = () => document.removeEventListener('me-changed', drawWallet);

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
      <span>${remaining ? `あと${remaining}種類` : 'コンプリート！'}</span>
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
