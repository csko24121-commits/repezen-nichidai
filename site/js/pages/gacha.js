// ガチャ（サイト内のポイントだけで引ける。お金はかからない）
import { sb, state, html, mount, icon, showError, refreshPoints, openSheet, confirmBox, itemPreview, rarityTag } from '../lib.js';
import { playGachaFx, unlockGachaAudio, preloadGachaPoses } from '../gacha-fx.js';

const CAT_LABEL = { avatar_color: 'からだの色', avatar_outfit: 'アクセサリー', avatar_bg: '背景', avatar_frame: 'フレーム',
  avatar_skin: 'スキン', text_style: '投稿の文字' };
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
  preloadGachaPoses();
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
    const items = itemsRes.data.filter((item) => item.category !== 'text_style' || item.avatar_gacha_only);
    const hasTextRewards = items.some((item) => item.category === 'text_style' && item.avatar_gacha_only);
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const rates = Object.fromEntries((rateRes.data || []).map((r) => [r.rarity, r.weight]));
    const order = ['SSR', 'SR', 'R', 'N'];
    const me = state.me;
    const got = items.filter((i) => owned.has(i.code)).length;

    const short1 = Math.max(0, GACHA_COST[1] - me.points);
    const short10 = Math.max(0, GACHA_COST[10] - me.points);
    const ssr = items.filter((i) => i.rarity === 'SSR');
    mount(app, html`
      <div class="gacha-page">
        <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ガチャ</h2></div>
        <section class="card gacha-hero">
          <div class="gacha-hero-top">
            <div class="gacha-mascot" aria-hidden="true"><img class="gacha-pose" src="img/peze-gacha/capsule.webp" alt="" decoding="async"></div>
            <div>
              <b>着せ替えガチャ</b>
              <p class="small">スキン・アクセサリー・背景${hasTextRewards ? '・投稿の文字' : ''}などが当たります。持っているものが出たら10pt返ってきます。</p>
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

        <section class="card gacha-collection">
          <div class="play-section-heading"><h3>ガチャコレクション</h3><span class="muted small">${got === items.length && items.length ? 'コンプリート！' : `あと${items.length - got}種類`}</span></div>
          <div class="play-collection-total"><strong>${got} / ${items.length} 種類</strong></div>
          <progress class="play-progress" value="${got}" max="${items.length || 1}" aria-label="ガチャアイテムの収集状況"></progress>
          <ul class="play-rarities" aria-label="レア度別の収集状況">
            ${['N', 'R', 'SR', 'SSR'].map((r) => {
              const g = items.filter((i) => i.rarity === r);
              return html`<li><button type="button" class="rar-open" data-rar="${r}" aria-label="${r}のアイテムを見る">${rarityTag(r)}<span>${g.filter((i) => owned.has(i.code)).length} / ${g.length}</span><small>中身を見る</small></button></li>`;
            })}
          </ul>
        </section>

        ${ssr.length ? html`
          <section class="card gacha-pickup">
            <div class="play-section-heading"><h3>${rarityTag('SSR')} 目玉アイテム</h3><span class="muted small">${rates.SSR ?? 0}%</span></div>
            <div class="gacha-pickup-row">
              ${ssr.map((i) => html`<div class="gacha-pickup-item ${owned.has(i.code) ? 'own' : ''}">${itemPreview(i, me.equipped || {}, 56)}<span>${i.name}</span></div>`)}
            </div>
          </section>` : ''}

        <details class="card gacha-lineup">
          <summary>ラインナップと出る確率</summary>
          <div class="gacha-hint">
            <b>演出のヒント</b>
            <p>色の順番：<span class="gh gh-blue">青</span>＜<span class="gh gh-green">緑</span>＜<span class="gh gh-purple">紫</span>＜<span class="gh gh-red">赤</span>＜<span class="gh gh-gold">金</span>＜<span class="gh gh-rainbow">虹</span></p>
            <p>最後が紫・赤ならSR以上、金・虹ならSSR確定。「うさぎが落ちてくる」「激熱」「PUSHボタン」が出たらチャンス！</p>
            <p>上の<b>期待度メーター</b>が上がるほどアツい。「先バレ」の音、疑似連（×3・×4）、カウントダウン、暗転、ステップアップが金まで行ったら大チャンス！画面が急に真っ暗で止まったら…？</p>
            <p>「タップでスタート」「連打」「タップで開けろ」は自分でたたこう（たたかなくても少しで進みます）。</p>
            <p class="muted small">効果音：効果音ラボ／ミヤノーヴァ／SE:hitoshi by <a href="https://www.senses-circuit.com" target="_blank" rel="noopener">Senses Circuit</a></p>
          </div>
          <p class="muted small">同じレア度の中では、どのアイテムも同じ確率で出ます。色がうすいものはまだ持っていません。</p>
          <div class="rates">${order.map((r) => html`<div>${rarityTag(r)} <b>${rates[r] ?? 0}%</b></div>`)}</div>
          ${order.map((r) => html`
            <h3 class="section-title">${rarityTag(r)} ${items.filter((i) => i.rarity === r).length}種類</h3>
            <div class="shop-grid gacha-lineup-grid">
              ${items.filter((i) => i.rarity === r).map((i) => html`
                <div class="shop-item ${owned.has(i.code) ? '' : 'not-owned'}">
                  <div class="shop-prev">${itemPreview(i, me.equipped || {})}</div>
                  <div class="shop-name">${i.name}</div>
                  <span class="muted small">${CAT_LABEL[i.category] || ''}${i.avatar_gacha_only ? '・限定' : ''}</span>
                  ${owned.has(i.code) ? html`<span class="own-mark">持っている</span>` : ''}
                </div>`)}
            </div>`)}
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
          const args = { p_count: count, p_avatar_only: true };
          if (hasTextRewards) args.p_include_text_rewards = true;
          const { data, error } = await sb.rpc('pull_gacha', args);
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

// レア度ごとの中身（持っていないものはうすく表示）
function rarityList(r, items, owned, rates, eq) {
  const list = items.filter((i) => i.rarity === r);
  const got = list.filter((i) => owned.has(i.code)).length;
  openSheet(html`
    <div class="rar-sheet">
      <h3>${rarityTag(r)} のアイテム <span class="muted small">${got} / ${list.length}種類</span></h3>
      <p class="muted small">${r}が出る確率は ${rates[r] ?? 0}%。その中で、どのアイテムも同じ確率で出ます。色がうすいものはまだ持っていません。</p>
      <div class="rar-grid">
        ${list.map((i) => html`
          <div class="rar-item ${owned.has(i.code) ? 'own' : ''}">
            <div class="rar-prev">${itemPreview(i, eq, 56)}</div>
            <div class="rar-name">${i.name}</div>
            <div class="rar-cat">${CAT_LABEL[i.category] || ''}</div>
            ${owned.has(i.code) ? html`<span class="own-mark">持っている</span>` : ''}
          </div>`)}
      </div>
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
          <div class="shop-name">${r.item?.name || r.code}</div>
          ${r.dup ? html`<span class="muted small">かぶり +10pt</span>` : html`<span class="new-tag">NEW</span>`}
        </div>`)}
    </div>
    <p class="muted small center">${results.some((r) => r.item?.category === 'text_style')
      ? '文字は「きせかえ」の「投稿の文字」から装備できます。'
      : '当たったアイテムは「きせかえ」でつけられます。'}</p>
    <div class="row" style="justify-content:center"><a class="btn" href="#/dressup">きせかえでつける</a></div>`,
  (body, close) => body.querySelectorAll('a').forEach((a) => { a.addEventListener('click', close); }));
}
