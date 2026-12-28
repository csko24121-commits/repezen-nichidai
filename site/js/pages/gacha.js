// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, refreshPoints, openSheet, confirmBox, itemPreview, rarityTag, busy, forgetProfile, toast } from '../lib.js';
import { playGachaFx, unlockGachaAudio, preloadGachaPoses } from '../gacha-fx.js';
import { makePettable } from '../peze-pet.js';

const RARITY_ORDER = ['SSR', 'SR', 'R', 'N'];
const TIERS = {
  SSR: { title: '目玉のペゼまる', description: 'ドラゴンや鳳凰など、シルエットまで変わる特別な衣装。' },
  SR: { title: '珍しいキャラ', description: '見かける機会の少ない生き物や、ひときわ目を引く衣装。' },
  R: { title: '個性派', description: '特徴のある動物や、いろんな姿に着替えたペゼまる。' },
  N: { title: '身近な定番', description: 'おなじみの動物や、身近な食べもの。' },
};
const REWARD_GROUPS = [
  ['peze', 'ペゼまるの衣装'],
  ['animal', '動物・生き物'],
  ['food', '食べもの・飲みもの'],
];
const FOOD_CODES = new Set(['character_onigiri', 'character_pudding', 'character_taiyaki', 'character_cream-soda']);
const formatRate = new Intl.NumberFormat('ja-JP', { style: 'percent', maximumFractionDigits: 2 });
export const GACHA_COST = { 1: 30, 10: 270 };
let renderVersion = 0;
let pendingPull;
let dismissResult;

let stopPet = null;   // さわって動かせるペゼまる

export function destroy() {
  renderVersion++;
  dismissResult?.();
  dismissResult = null;
  stopPet?.(); stopPet = null;
}

export async function render(app) {
  preloadGachaPoses();
  const version = ++renderVersion;
  const isCurrent = () => version === renderVersion;
  const draw = async () => {
    const [itemsRes, ownRes, statusRes] = await Promise.all([
      sb.from('icon_gacha_catalog').select('*').order('sort'),
      sb.from('user_items').select('item_code'),
      sb.rpc('icon_gacha_status'),
    ]);
    if (!isCurrent()) return;
    if (itemsRes.error) throw itemsRes.error;
    if (ownRes.error) throw ownRes.error;
    const items = itemsRes.data || [];
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const rates = Object.fromEntries(items.map(({ rarity, weight }) => [rarity, Number(weight)]));
    const totalWeight = Object.values(rates).reduce((sum, weight) => sum + weight, 0);
    const byRarity = Object.fromEntries(RARITY_ORDER.map((r) => [r, items.filter((item) => item.rarity === r)]));
    const me = state.me;
    const gstat = statusRes?.data || { free_available: false, shards: 0 };   // 無料ガチャ・かけら（読めなくても画面は出す）
    const got = items.filter((i) => owned.has(i.code)).length;

    const short1 = Math.max(0, GACHA_COST[1] - me.points);
    const short10 = Math.max(0, GACHA_COST[10] - me.points);
    mount(app, html`
      <div class="gacha-page">
        <div class="page-head gacha-page-head">
          <a class="back" href="#/play" aria-label="あそぶに戻る">${icon('back')}</a>
          <h2>ペゼまるガチャ</h2>
        </div>
        <section class="card gacha-hero">
          <div class="gacha-stage">
            <div class="gacha-mascot" aria-hidden="true"><img class="gacha-pose" src="img/peze-gacha/capsule.webp" alt="" decoding="async"></div>
          </div>
          <p class="gacha-caption">当たったキャラは、投稿やチャットのアイコンに。</p>
          <div class="gacha-wallet">持っているポイント <b>${icon('star', 18)} ${me.points}pt</b></div>
          <div class="gacha-shards"><span>💠 かけら <b>${gstat.shards}</b>こ</span><small>かぶるとたまる・交換は準備中</small></div>
          <button class="gacha-pull gacha-free" data-pull="free" ${gstat.free_available && items.length ? '' : 'disabled'}>
            <span class="gacha-pull-name">${gstat.free_available ? '🎁 今日の無料ガチャ' : '無料ガチャはまた明日'}</span>
            <span class="gacha-pull-note">${gstat.free_available ? '1日1回タダで引ける！' : '日本時間の0時に復活'}</span>
          </button>
          <div class="gacha-pulls">
            <button class="gacha-pull" data-pull="1" ${short1 || !items.length ? 'disabled' : ''}>
              <span class="gacha-pull-name">1回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${GACHA_COST[1]}pt</span>
              ${short1 ? html`<span class="gacha-pull-note">あと${short1}pt</span>` : ''}
            </button>
            <button class="gacha-pull ten" data-pull="10" ${short10 || !items.length ? 'disabled' : ''}>
              <span class="gacha-pull-name">10回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${GACHA_COST[10]}pt</span>
              <span class="gacha-pull-note">${short10 ? `あと${short10}pt` : 'R以上が1つ以上確定'}</span>
            </button>
          </div>
          <p class="gacha-duplicate small muted">持っているキャラが出ると10pt戻り、💠かけらもたまります</p>
          ${short1 ? html`<p class="small center">ポイントは<a href="#/">ホーム</a>で投稿・返信するとたまります。</p>` : ''}
        </section>

        <details class="card gacha-collection">
          <summary>ガチャ図鑑・確率 <span class="gacha-tier-stats muted small">${got} / ${items.length} 種類</span></summary>
          <progress class="play-progress" value="${got}" max="${items.length || 1}" aria-label="キャラの収集状況"></progress>
          <p class="muted small">通常抽選1回あたりの確率です。</p>
          ${RARITY_ORDER.map((r) => {
            const group = byRarity[r];
            const collected = group.filter((item) => owned.has(item.code)).length;
            const rate = totalWeight ? (rates[r] || 0) / totalWeight : 0;
            return html`
              <details class="gacha-tier">
                <summary>
                  <span>${rarityTag(r)} ${TIERS[r].title}</span>
                  <span class="gacha-tier-stats"><small>所持 ${collected} / ${group.length}</small><b>${formatRate.format(rate)}</b></span>
                </summary>
                <p class="muted small">${TIERS[r].description} ${group.length ? `1キャラあたり ${formatRate.format(rate / group.length)}` : ''}</p>
                ${rewardGroups(group, owned)}
              </details>`;
          })}
        </details>
        <a class="btn small ghost gacha-style-link" href="#/shop/styles">文字・名前の飾りを見る</a>

        <details class="gacha-hint">
            <summary>遊び方のヒント</summary>
            <p>色の順番：<span class="gh gh-blue">青</span>＜<span class="gh gh-green">緑</span>＜<span class="gh gh-purple">紫</span>＜<span class="gh gh-red">赤</span>＜<span class="gh gh-gold">金</span>＜<span class="gh gh-rainbow">虹</span></p>
            <p>最後が紫・赤ならSR以上、金・虹ならSSR確定。「うさぎが落ちてくる」「激熱」「PUSHボタン」が出たらチャンス！</p>
            <p>上の<b>期待度メーター</b>が上がるほどアツい。「先バレ」の音、疑似連（×3・×4）、カウントダウン、暗転、ステップアップが金まで行ったら大チャンス！画面が急に真っ暗で止まったら…？</p>
            <p>「タップでスタート」「連打」「タップで開けろ」は自分でたたこう（たたかなくても少しで進みます）。</p>
            <p class="muted small">効果音：効果音ラボ／ミヤノーヴァ／SE:hitoshi by <a href="https://www.senses-circuit.com" target="_blank" rel="noopener">Senses Circuit</a></p>
        </details>
      </div>`);

    // 図鑑のペゼまる：さわるとぴょんとはねる
    app.querySelector('.gacha-collection')?.addEventListener('click', (e) => {
      const el = e.target.closest('.peze-move');
      if (!el) return;
      el.classList.remove('hop'); void el.offsetWidth; el.classList.add('hop');
      el.addEventListener('animationend', () => el.classList.remove('hop'), { once: true });
    });
    stopPet?.();
    stopPet = makePettable(app.querySelector('.gacha-pose'), app.querySelector('.gacha-stage'));
    const buttons = app.querySelectorAll('[data-pull]');
    const byCode = new Map(items.map((item) => [item.code, item]));
    buttons.forEach((button) => {
      button.onclick = async () => {
        const free = button.dataset.pull === 'free';
        const count = free ? 1 : Number(button.dataset.pull);
        if (!isCurrent() || pendingPull || !state.me) return;
        if (!free && state.me.points < GACHA_COST[count]) return;
        if (!free && !confirmBox(`${GACHA_COST[count]}pt を使ってガチャを${count}回引きますか？`)) return;
        unlockGachaAudio();
        buttons.forEach((control) => { control.disabled = true; });
        pendingPull = (async () => {
          const { data, error } = free ? await sb.rpc('pull_icon_gacha_free') : await sb.rpc('pull_icon_gacha', { p_count: count });
          if (error) throw error;
          const results = data.items.map((result) => ({
            ...result, item: byCode.get(result.code) || { ...result, category: 'character_skin' },
          }));
          const best = RARITY_ORDER.find((r) => results.some((x) => x.rarity === r)) || 'N';
          let fx = Promise.resolve();
          if (isCurrent() && state.me?.id === me.id) {
            dismissResult?.();
            // パチンコ風の演出（スキップできる）。画面を離れたら止める
            dismissResult = () => document.querySelector('.gfx .gfx-skip')?.click();
            fx = playGachaFx(best);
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
            dismissResult = showResult(results);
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
              control.disabled = !items.length || (control.dataset.pull === 'free'
                ? !gstat.free_available || free
                : (state.me?.points ?? 0) < GACHA_COST[control.dataset.pull]);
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
  if (item.code.startsWith('character_peze-')) return 'peze';
  return FOOD_CODES.has(item.code) ? 'food' : 'animal';
}

function rewardGroups(items, owned) {
  return html`${REWARD_GROUPS.map(([group, label]) => {
    const list = items.filter((item) => rewardGroup(item) === group);
    if (!list.length) return '';
    return html`
      <section class="gacha-reward-group">
        <h4>${label}</h4>
        <div class="shop-grid gacha-lineup-grid">
          ${list.map((item, i) => html`
            <div class="shop-item">
              <div class="shop-prev ${group === 'peze' ? 'peze-move' : ''}" style="--d:${(i % 6) * -0.37}s">${itemPreview(item)}</div>
              <div class="shop-name">${item.name}</div>
              ${owned.has(item.code) ? html`<span class="own-mark">持っている</span>` : html`<span class="muted small">未入手</span>`}
            </div>`)}
        </div>
      </section>`;
  })}`;
}

function showResult(results) {
  const userId = state.me.id;
  const byCode = new Map();
  for (const result of results) {
    const previous = byCode.get(result.code);
    if (previous) previous.count++;
    else byCode.set(result.code, { ...result, count: 1 });
  }
  const revealed = Array.from(byCode.values());
  const rarityIndex = (result) => RARITY_ORDER.indexOf(result.rarity);
  let selected = revealed.reduce((best, item) => (
    rarityIndex(item) < rarityIndex(best) || (item.rarity === best.rarity && best.dup && !item.dup) ? item : best
  ));
  const refund = results.reduce((sum, r) => sum + (r.refund ?? (r.dup ? 10 : 0)), 0);
  const shards = results.reduce((sum, r) => sum + (r.shards || 0), 0);

  return openSheet(html`
    <div class="gacha-reveal">
      <div data-gacha-featured></div>
      ${revealed.length > 1 ? html`
        <div class="gacha-choices" role="group" aria-label="アイコンにするキャラを選ぶ">
          ${revealed.map((r) => html`
            <button class="gacha-choice" type="button" data-gacha-choice="${r.code}"
              aria-label="${r.item.name}" aria-pressed="${r.code === selected.code}">
              ${itemPreview(r.item, {}, 52)}
              <span>${rarityTag(r.rarity)}${r.count > 1 ? ` ×${r.count}` : ''}</span>
            </button>`)}
        </div>` : ''}
      ${refund || shards ? html`<p class="small muted center gacha-refund">かぶり分${refund ? ` +${refund}pt` : ''}${shards ? `　💠 かけら +${shards}` : ''}</p>` : ''}
      <a class="linklike small gacha-result-closer" href="#/dressup">きせかえを見る</a>
    </div>`, (body, close) => {
    const preview = body.querySelector('[data-gacha-featured]');
    const choices = body.querySelectorAll('[data-gacha-choice]');
    const drawFeatured = () => {
      const result = selected;
      const equipped = state.me?.equipped?.avatar_skin === result.code;
      mount(preview, html`
        <div class="gacha-feature-art rar-bg-${result.rarity}">${itemPreview(result.item, {}, 192)}</div>
        <div class="gacha-feature-title">
          <div>${rarityTag(result.rarity)} ${result.dup ? '' : html`<span class="new-tag">NEW</span>`}</div>
          <h3>${result.item.name}</h3>
        </div>
        <button class="btn big gacha-equip" type="button" ${equipped ? 'disabled' : ''}>
          ${equipped ? 'アイコンに設定済み' : 'このキャラをアイコンにする'}
        </button>`);
      choices.forEach((button) => button.setAttribute('aria-pressed', String(button.dataset.gachaChoice === result.code)));
      const equip = preview.querySelector('.gacha-equip');
      equip.onclick = async () => {
        if (equip.disabled || state.me?.id !== userId) return;
        choices.forEach((button) => { button.disabled = true; });
        try {
          await busy(equip, async () => {
            const { data, error } = await sb.rpc('equip_item', { p_category: 'avatar_skin', p_code: result.code });
            if (error) throw error;
            if (state.me?.id !== userId) return;
            state.me.equipped = data;
            forgetProfile(userId);
            document.dispatchEvent(new CustomEvent('me-changed'));
            toast('アイコンを変更しました');
            if (preview.isConnected) drawFeatured();
          });
        } catch (error) { showError(error); }
        finally { choices.forEach((button) => { button.disabled = false; }); }
      };
    };
    choices.forEach((button) => {
      button.onclick = () => {
        selected = byCode.get(button.dataset.gachaChoice);
        drawFeatured();
      };
    });
    body.querySelector('.gacha-result-closer').addEventListener('click', close);
    drawFeatured();
  });
}
