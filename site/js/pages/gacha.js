// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, busy, refreshPoints, openSheet, confirmBox, itemPreview, rarityTag } from '../lib.js';
import { playGachaFx } from '../gacha-fx.js';

const CAT_LABEL = { avatar_color: 'からだの色', avatar_outfit: 'アクセサリー', avatar_bg: '背景', avatar_frame: 'フレーム',
  furniture: '家具', wall: '壁紙', floor: '床' };

export async function render(app) {
  const draw = async () => {
    const [itemsRes, ownRes, rateRes] = await Promise.all([
      sb.from('shop_items').select('*').eq('gacha_only', true).order('sort'),
      sb.from('user_items').select('item_code'),
      sb.from('gacha_rarity').select('*'),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    const items = itemsRes.data;
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const rates = Object.fromEntries((rateRes.data || []).map((r) => [r.rarity, r.weight]));
    const order = ['SSR', 'SR', 'R', 'N'];
    const me = state.me;
    const got = items.filter((i) => owned.has(i.code)).length;

    mount(app, html`
      <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ガチャ</h2></div>
      <section class="card gacha-machine center">
        <div class="gacha-art">${icon('gacha', 64)}</div>
        <p class="muted small">アバターのアイテムや、マイルームの家具・壁紙・床が出ます。<br>持っているものが出たら 10pt 返ってきます。</p>
        <div class="big-points">${icon('star', 22)} ${me.points}<small>pt</small></div>
        <div class="row gacha-buttons">
          <button class="btn big" data-pull="1" ${me.points < 30 ? 'disabled' : ''}>1回引く<br><small>30pt</small></button>
          <button class="btn big" data-pull="10" ${me.points < 270 ? 'disabled' : ''}>10連<br><small>270pt・最後はR以上確定</small></button>
        </div>
        <p class="muted small">コンプリートまで ${got}/${items.length}</p>
      </section>

      <details class="card">
        <summary>出る確率とラインナップ</summary>
        <p class="muted small">レア度ごとの確率です。同じレア度の中では、どのアイテムも同じ確率で出ます。</p>
        <div class="rates">${order.map((r) => html`<div>${rarityTag(r)} <b>${rates[r] ?? 0}%</b></div>`)}</div>
        ${order.map((r) => html`
          <h3 class="section-title">${rarityTag(r)} ${items.filter((i) => i.rarity === r).length}種類</h3>
          <div class="shop-grid">
            ${items.filter((i) => i.rarity === r).map((i) => html`
              <div class="shop-item ${owned.has(i.code) ? '' : 'not-owned'}">
                <div class="shop-prev">${itemPreview(i, me.equipped || {})}</div>
                <div class="shop-name">${i.name}</div>
                <span class="muted small">${CAT_LABEL[i.category] || ''}${owned.has(i.code) ? '・持っている' : ''}</span>
              </div>`)}
          </div>`)}
      </details>`);

    app.querySelectorAll('[data-pull]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const n = Number(b.dataset.pull);
        if (!confirmBox(`${n === 1 ? '30' : '270'}pt を使ってガチャを${n === 1 ? '1回' : '10回'}引きますか？`)) return;
        const { data, error } = await sb.rpc('pull_gacha', { p_count: n });
        if (error) return showError(error);
        const byCode = Object.fromEntries(items.map((i) => [i.code, i]));
        const results = data.items.map((r) => ({ ...r, item: byCode[r.code] }));
        const best = ['SSR', 'SR', 'R', 'N'].find((r) => results.some((x) => x.rarity === r)) || 'N';
        refreshPoints().catch(() => {});
        await playGachaFx(best);          // パチンコ風の演出（スキップできる）
        showResult(results, best);
        await draw();
      });
    });
  };
  await draw();
}

function showResult(results, best) {
  openSheet(html`
    <h3 class="gacha-result-head ${best === 'SSR' ? 'ssr' : ''}">${best === 'SSR' ? 'SSR ゲット!!' : best === 'SR' ? 'SR ゲット!' : 'ガチャの結果'}</h3>
    <div class="gacha-result ${best === 'SSR' ? 'ssr' : ''}">
      ${results.map((r, i) => html`
        <div style="--i:${i}" class="shop-item result-item flip rar-bg-${['N', 'R', 'SR', 'SSR'].includes(r.rarity) ? r.rarity : 'N'}">
          <div class="shop-prev">${itemPreview(r.item, state.me?.equipped || {})}</div>
          ${rarityTag(r.rarity)}
          <div class="shop-name">${r.item?.name || r.code}</div>
          ${r.dup ? html`<span class="muted small">かぶり +10pt</span>` : html`<span class="new-tag">NEW</span>`}
        </div>`)}
    </div>
    <p class="muted small center">アバターのアイテムはショップで「つける」、家具・壁紙・床はマイルームで使えます。</p>
    <div class="row" style="justify-content:center"><a class="btn ghost" href="#/room">マイルームへ</a><a class="btn ghost" href="#/shop">ショップへ</a></div>`,
  (body, close) => body.querySelectorAll('a').forEach((a) => { a.addEventListener('click', close); }));
}
