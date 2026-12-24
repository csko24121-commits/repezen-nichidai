// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, refreshPoints, openSheet, confirmBox, itemPreview, rarityTag } from '../lib.js';
import { playGachaFx } from '../gacha-fx.js';

const CAT_LABEL = { avatar_color: 'からだの色', avatar_outfit: 'アクセサリー', avatar_bg: '背景', avatar_frame: 'フレーム',
  avatar_skin: 'スキン' };
export const AVATAR_GACHA_CATEGORIES = Object.keys(CAT_LABEL);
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
      sb.from('shop_items').select('*').or('gacha_only.eq.true,avatar_gacha_only.eq.true').in('category', AVATAR_GACHA_CATEGORIES).order('sort'),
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
        <p class="muted small">アバターの着せ替えアイテムが出ます。<br>持っているものが出たら 10pt 返ってきます。</p>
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
                <span class="muted small">${CAT_LABEL[i.category] || ''}${i.avatar_gacha_only ? '・ガチャ限定' : ''}${owned.has(i.code) ? '・持っている' : ''}</span>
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
          const { data, error } = await sb.rpc('pull_gacha', { p_count: count, p_avatar_only: true });
          if (error) throw error;
          const results = data.items.map((result) => ({ ...result, item: byCode.get(result.code) }));
          const best = ['SSR', 'SR', 'R', 'N'].find((r) => results.some((x) => x.rarity === r)) || 'N';
          let fx = Promise.resolve();
          if (isCurrent() && state.me?.id === me.id) {
            dismissResult?.();
            // パチンコ風の演出（スキップできる）。画面を離れたら止める
            dismissResult = () => document.querySelector('.gfx .gfx-skip')?.click();
            fx = playGachaFx(best).then(() => {
              if (isCurrent() && state.me?.id === me.id) dismissResult = showResult(results, best);
            });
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
          await fx;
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

// 結果：カードが裏向きから順番にめくれる。閉じる関数を返す
function showResult(results, best) {
  return openSheet(html`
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
    <p class="muted small center">獲得したアイテムはショップで装備できます。</p>
    <div class="row" style="justify-content:center"><a class="btn ghost" href="#/shop">ショップへ</a></div>`,
  (body, close) => body.querySelectorAll('a').forEach((a) => { a.addEventListener('click', close); }));
}
