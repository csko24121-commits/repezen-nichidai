// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, refreshPoints, confirmBox, itemPreview, rarityTag } from '../lib.js';
import { showGachaResult } from '../gacha-reveal.js';

const CAT_LABEL = { avatar_color: 'からだの色', avatar_outfit: 'アクセサリー', avatar_bg: '背景', avatar_frame: 'フレーム',
  furniture: '家具', wall: '壁紙', floor: '床' };
export const GACHA_COST = { 1: 30, 10: 270 };
let renderVersion = 0;
let pendingPull;
let dismissResult;

export function destroy() {
  renderVersion++;
  dismissResult?.();
  dismissResult = null;
}

export async function render(app) {
  const version = ++renderVersion;
  const isCurrent = () => version === renderVersion;
  const draw = async () => {
    const [itemsRes, ownRes, rateRes] = await Promise.all([
      sb.from('shop_items').select('*').eq('gacha_only', true).order('sort'),
      sb.from('user_items').select('item_code'),
      sb.from('gacha_rarity').select('*'),
    ]);
    if (!isCurrent()) return;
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
          <button class="btn big" data-pull="1" ${me.points < GACHA_COST[1] ? 'disabled' : ''}>1回引く<br><small>${GACHA_COST[1]}pt</small></button>
          <button class="btn big" data-pull="10" ${me.points < GACHA_COST[10] ? 'disabled' : ''}>10連<br><small>${GACHA_COST[10]}pt・R以上が1つ以上確定</small></button>
        </div>
        <p class="muted small">コレクション ${got}/${items.length}種類</p>
        ${me.points < GACHA_COST[1] ? html`<a href="#/">ホームで会話する（あと${GACHA_COST[1] - me.points}pt）</a>` : ''}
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

    const buttons = app.querySelectorAll('[data-pull]');
    const byCode = new Map(items.map((item) => [item.code, item]));
    buttons.forEach((button) => {
      button.onclick = async () => {
        const count = Number(button.dataset.pull);
        if (!isCurrent() || pendingPull || !state.me || state.me.points < GACHA_COST[count]) return;
        if (!confirmBox(`${GACHA_COST[count]}pt を使ってガチャを${count}回引きますか？`)) return;
        buttons.forEach((control) => { control.disabled = true; });
        pendingPull = (async () => {
          const { data, error } = await sb.rpc('pull_gacha', { p_count: count });
          if (error) throw error;
          if (isCurrent() && state.me?.id === me.id) {
            const results = data.items.map((result) => ({ ...result, item: byCode.get(result.code) }));
            dismissResult?.();
            dismissResult = showGachaResult(results, me.equipped);
          }
          try {
            await refreshPoints();
          } catch (error) {
            if (state.me?.id === me.id && Number.isFinite(data.points)) {
              state.me.points = data.points;
              document.dispatchEvent(new CustomEvent('me-changed'));
            }
            console.warn(error);
          }
          if (isCurrent() && state.me?.id === me.id) {
            try { await draw(); } catch (error) { showError(error); }
          }
        })();
        try {
          await pendingPull;
        } catch (error) {
          showError(error);
        } finally {
          pendingPull = null;
          if (isCurrent()) {
            buttons.forEach((control) => {
              control.disabled = (state.me?.points ?? 0) < GACHA_COST[control.dataset.pull];
            });
          }
        }
      };
    });
  };
  if (pendingPull) await pendingPull.catch(() => {});
  if (isCurrent()) await draw();
}
