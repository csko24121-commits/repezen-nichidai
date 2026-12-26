// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, refreshPoints, openSheet, confirmBox, itemPreview, toSlot, rarityTag } from '../lib.js';
import { playGachaFx, unlockGachaAudio, preloadGachaPoses } from '../gacha-fx.js';

const RARITY_ORDER = ['SSR', 'SR', 'R', 'N'];
const TIERS = {
  SSR: { title: '目玉のペゼまる', description: 'ドラゴンや鳳凰など、シルエットまで変わる特別な衣装。' },
  SR: { title: '特別なデザイン', description: '珍しい生き物、作り込んだ衣装、金箔や電光掲示板などの特別な飾り。' },
  R: { title: '個性派', description: '特徴のある動物、着ぐるみや衣装、ひと目で分かる文字の飾り。' },
  N: { title: '身近な定番', description: 'おなじみの動物や食べもの、普段の投稿で使いやすい飾り。' },
};
const REWARD_GROUPS = [
  ['peze', 'ペゼまるの衣装'],
  ['animal', '動物・生き物'],
  ['food', '食べもの・飲みもの'],
  ['text_style', '投稿の文字'],
  ['name_style', '名前の飾り'],
];
const FOOD_CODES = new Set(['character_onigiri', 'character_pudding', 'character_taiyaki', 'character_cream-soda']);
const KIND = { avatar_skin: 'キャラ', text_style: '投稿の文字', name_style: '名前の飾り' };
const kindTag = (item) => html`<small class="gacha-kind">${KIND[item?.category] || ''}</small>`;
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
  preloadGachaPoses();
  const version = ++renderVersion;
  const isCurrent = () => version === renderVersion;
  const draw = async () => {
    const [itemsRes, ownRes, rateRes] = await Promise.all([
      sb.from('shop_items').select('*').eq('character_gacha', true).order('sort'),
      sb.from('user_items').select('item_code'),
      sb.from('gacha_rarity').select('*'),
    ]);
    if (!isCurrent()) return;
    if (itemsRes.error) throw itemsRes.error;
    if (ownRes.error) throw ownRes.error;
    if (rateRes.error) throw rateRes.error;
    const items = (itemsRes.data || []).map(toSlot);
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const rates = Object.fromEntries((rateRes.data || []).map((r) => [r.rarity, r.weight]));
    const byRarity = Object.fromEntries(RARITY_ORDER.map((r) => [r, items.filter((item) => item.rarity === r)]));
    const me = state.me;
    const got = items.filter((i) => owned.has(i.code)).length;

    const short1 = Math.max(0, GACHA_COST[1] - me.points);
    const short10 = Math.max(0, GACHA_COST[10] - me.points);
    const ssr = byRarity.SSR;
    mount(app, html`
      <div class="gacha-page">
        <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ガチャ</h2></div>
        <section class="card gacha-hero">
          <div class="gacha-hero-top">
            <div class="gacha-mascot" aria-hidden="true"><img class="gacha-pose" src="img/peze-gacha/capsule.webp" alt="" decoding="async"></div>
            <div>
              <b>ペゼまるガチャ</b>
              <p class="small">身近な動物や食べものから、珍しい生き物、着ぐるみのペゼまるまで。キャラのほかに、投稿の文字や名前の飾りも出ます。かぶりは10pt返却。</p>
            </div>
          </div>
          <div class="gacha-wallet">持っているポイント <b>${icon('star', 18)} ${me.points}pt</b></div>
          <div class="gacha-pulls">
            <button class="gacha-pull" data-pull="1" ${short1 ? 'disabled' : ''}>
              <span class="gacha-pull-name">1回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${GACHA_COST[1]}pt</span>
              ${short1 ? html`<span class="gacha-pull-note">あと${short1}pt</span>` : ''}
            </button>
            <button class="gacha-pull ten" data-pull="10" ${short10 ? 'disabled' : ''}>
              <span class="gacha-pull-badge">${GACHA_COST[1] * 10 - GACHA_COST[10]}ptおトク</span>
              <span class="gacha-pull-name">10回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${GACHA_COST[10]}pt</span>
              <span class="gacha-pull-note">${short10 ? `あと${short10}pt` : 'R以上が1つ以上確定'}</span>
            </button>
          </div>
          ${short1 ? html`<p class="small center">ポイントは<a href="#/">ホーム</a>で投稿・返信するとたまります。</p>` : ''}
        </section>

        ${ssr.length ? html`
          <section class="card gacha-pickup">
            <div class="play-section-heading"><h3>${rarityTag('SSR')} ${TIERS.SSR.title}</h3><span class="muted small">${rates.SSR ?? 0}%</span></div>
            <p class="muted small">${TIERS.SSR.description}</p>
            <div class="gacha-pickup-row">
              ${ssr.map((i) => html`<div class="gacha-pickup-item ${owned.has(i.code) ? 'own' : ''}">${itemPreview(i, me.equipped || {}, 72)}<span>${i.name}</span></div>`)}
            </div>
          </section>` : ''}

        <section class="card gacha-collection">
          <div class="play-section-heading"><h3>コレクション</h3><span class="muted small">${got === items.length && items.length ? 'コンプリート！' : `あと${items.length - got}種類`}</span></div>
          <div class="play-collection-total"><strong>${got} / ${items.length} 種類</strong></div>
          <progress class="play-progress" value="${got}" max="${items.length || 1}" aria-label="ガチャアイテムの収集状況"></progress>
          <ul class="play-rarities" aria-label="レア度別の収集状況">
            ${RARITY_ORDER.map((r) => {
              const g = byRarity[r];
              return html`<li><button type="button" class="rar-open" data-rar="${r}" aria-label="${r}のアイテムを見る">${rarityTag(r)}<span>${g.filter((i) => owned.has(i.code)).length} / ${g.length}</span><small>中身を見る</small></button></li>`;
            })}
          </ul>
        </section>

        <details class="card gacha-lineup" open>
          <summary>ラインナップと出る確率</summary>
          <details class="gacha-hint">
            <summary>演出のヒント</summary>
            <p>色の順番：<span class="gh gh-blue">青</span>＜<span class="gh gh-green">緑</span>＜<span class="gh gh-purple">紫</span>＜<span class="gh gh-red">赤</span>＜<span class="gh gh-gold">金</span>＜<span class="gh gh-rainbow">虹</span></p>
            <p>最後が紫・赤ならSR以上、金・虹ならSSR確定。「うさぎが落ちてくる」「激熱」「PUSHボタン」が出たらチャンス！</p>
            <p>上の<b>期待度メーター</b>が上がるほどアツい。「先バレ」の音、疑似連（×3・×4）、カウントダウン、暗転、ステップアップが金まで行ったら大チャンス！画面が急に真っ暗で止まったら…？</p>
            <p>「タップでスタート」「連打」「タップで開けろ」は自分でたたこう（たたかなくても少しで進みます）。</p>
            <p class="muted small">効果音：効果音ラボ／ミヤノーヴァ／SE:hitoshi by <a href="https://www.senses-circuit.com" target="_blank" rel="noopener">Senses Circuit</a></p>
          </details>
          <p class="muted small">同じレア度の中では、どれも同じ確率で出ます。</p>
          ${RARITY_ORDER.map((r) => html`
            <details class="gacha-tier" ${r === 'SSR' ? 'open' : ''}>
              <summary>
                <span>${rarityTag(r)} ${TIERS[r].title}</span>
                <small class="muted">${byRarity[r].length}種類・${rates[r] ?? 0}%</small>
              </summary>
              <p class="muted small">${TIERS[r].description}</p>
              ${rewardGroups(byRarity[r], owned, me.equipped)}
            </details>`)}
        </details>
      </div>`);

    app.querySelectorAll('[data-rar]').forEach((btn) => {
      btn.onclick = () => rarityList(btn.dataset.rar, items, owned, rates, me.equipped || {});
    });
    const buttons = app.querySelectorAll('[data-pull]');
    const byCode = new Map(items.map((item) => [item.code, item]));
    buttons.forEach((button) => {
      button.onclick = async () => {
        const count = Number(button.dataset.pull);
        if (!isCurrent() || pendingPull || !state.me || state.me.points < GACHA_COST[count]) return;
        if (!confirmBox(`${GACHA_COST[count]}pt を使ってガチャを${count}回引きますか？`)) return;
        unlockGachaAudio();
        buttons.forEach((control) => { control.disabled = true; });
        pendingPull = (async () => {
          const { data, error } = await sb.rpc('pull_character_gacha', { p_count: count });
          if (error) throw error;
          const results = data.items.map((result) => ({ ...result, item: byCode.get(result.code) }));
          const best = RARITY_ORDER.find((r) => results.some((x) => x.rarity === r)) || 'N';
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

function rewardGroup(item) {
  if (item.category !== 'avatar_skin') return item.category;
  if (item.code.startsWith('character_peze-')) return 'peze';
  return FOOD_CODES.has(item.code) ? 'food' : 'animal';
}

function rewardGroups(items, owned, eq) {
  return html`${REWARD_GROUPS.map(([group, label]) => {
    const list = items.filter((item) => rewardGroup(item) === group);
    if (!list.length) return '';
    return html`
      <section class="gacha-reward-group">
        <h4>${label}</h4>
        <div class="shop-grid gacha-lineup-grid">
          ${list.map((item) => html`
            <div class="shop-item">
              <div class="shop-prev">${itemPreview(item, eq)}</div>
              <div class="shop-name">${item.name}</div>
              ${owned.has(item.code) ? html`<span class="own-mark">持っている</span>` : html`<span class="muted small">未入手</span>`}
            </div>`)}
        </div>
      </section>`;
  })}`;
}

function rarityList(r, items, owned, rates, eq) {
  const list = items.filter((item) => item.rarity === r);
  const got = list.filter((item) => owned.has(item.code)).length;
  openSheet(html`
    <div class="rar-sheet">
      <h3>${rarityTag(r)} ${TIERS[r].title} <span class="muted small">${got} / ${list.length}種類</span></h3>
      <p class="muted small">${TIERS[r].description} ${r}は${rates[r] ?? 0}%です。</p>
      ${rewardGroups(list, owned, eq)}
    </div>`);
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
          <div class="shop-name">${r.item?.name || r.code}</div>${kindTag(r.item)}
          ${r.dup ? html`<span class="muted small">かぶり +10pt</span>` : html`<span class="new-tag">NEW</span>`}
        </div>`)}
    </div>
    <p class="muted small center">当たったものは「きせかえ」でつけられます。</p>
    <div class="row" style="justify-content:center"><a class="btn" href="#/dressup">きせかえでつける</a></div>`,
  (body, close) => body.querySelectorAll('a').forEach((a) => { a.addEventListener('click', close); }));
}
