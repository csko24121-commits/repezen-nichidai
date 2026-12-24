// ショップ：アイテムを選ぶ → 試着 → 買う（つけかえは「きせかえ」で）
import { sb, state, html, mount, avatarSVG, showError, busy, loadMe, toast, icon, itemPreview, rarityTag, forgetProfile, openSheet } from '../lib.js';

export const CATS = [
  ['avatar_skin', 'スキン'],
  ['avatar_color', 'からだの色'],
  ['avatar_outfit', 'アクセサリー'],
  ['avatar_bg', '背景'],
  ['avatar_frame', 'フレーム'],
  ['name_style', '名前の飾り'],
  ['text_style', '投稿の文字'],
];
let selectedCategory = 'avatar_skin';
let closePreview;
let renderVersion = 0;

export function destroy() {
  renderVersion++;
  closePreview?.();
  closePreview = null;
}

// 自分がつけたときの見た目（大きいプレビュー）
function tryOn(item, size) {
  const me = state.me;
  const eq = me.equipped || {};
  if (item.category === 'avatar_skin') return itemPreview(item, eq, size);
  if (item.category.startsWith('avatar_')) return avatarSVG({ ...eq, [item.category]: item.code }, size);
  if (item.category === 'name_style') return html`<span class="preview-name nick big ${item.code}">${me.nickname}</span>`;
  return html`<span class="preview-text ${item.code}">こんにちは！よろしくね</span>`;
}

export async function render(app) {
  const version = ++renderVersion;
  const draw = async () => {
    const cat = selectedCategory;
    const [itemsRes, ownRes] = await Promise.all([
      sb.from('shop_items').select('*').order('category').order('sort'),
      sb.from('user_items').select('item_code'),
    ]);
    if (version !== renderVersion) return;
    if (itemsRes.error) throw itemsRes.error;
    if (ownRes.error) throw ownRes.error;
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const me = state.me;
    const eq = me.equipped || {};
    // ショップで買えるもの（ガチャ限定は出さない）
    const items = itemsRes.data.filter((i) => i.category === cat && !i.gacha_only && !i.avatar_gacha_only);
    const has = (it) => it.price === 0 || owned.has(it.code);

    const card = (it) => {
      const have = has(it);
      const short = Math.max(0, it.price - me.points);
      const cardPrev = cat.startsWith('avatar_') ? itemPreview(it, eq, 64)
        : cat === 'name_style' ? html`<span class="preview-name nick ${it.code}">${me.nickname}</span>`
        : html`<span class="preview-text ${it.code}">こんにちは！</span>`;
      return html`
        <button type="button" class="shop-card ${have ? 'have' : ''}" data-open="${it.code}">
          <span class="shop-card-prev">${cardPrev}</span>
          <span class="shop-card-name">${it.name} ${rarityTag(it.rarity)}</span>
          ${have ? html`<span class="shop-card-price have">持っている</span>`
            : html`<span class="shop-card-price ${short ? 'short' : ''}">${icon('star', 13)} ${it.price}pt</span>
                   ${short ? html`<span class="shop-card-short">あと${short}pt</span>` : ''}`}
        </button>`;
    };

    mount(app, html`
      <div class="shop">
        <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ショップ</h2></div>
        <section class="shop-bar">
          <a class="shop-bar-me" href="#/dressup">${avatarSVG(eq, 44)}<span><small>いまのポイント</small><b>${icon('star', 16)} ${me.points}pt</b></span></a>
          <a class="btn small ghost" href="#/dressup">${icon('user', 14)} きせかえ</a>
        </section>
        <div class="tabs-scroll" role="tablist">
          ${CATS.map(([c, label]) => html`<button role="tab" aria-selected="${c === cat}" class="${c === cat ? 'on' : ''}" data-cat="${c}">${label}</button>`)}
        </div>
        <p class="shop-hint">${icon('star', 13)} アイテムをタップすると試着できます</p>
        <div class="shop-cards">${items.map(card)}</div>
        ${items.length ? '' : html`<p class="muted small center">この種類のアイテムはまだありません。</p>`}
        <p class="muted small center shop-foot">ガチャでしか手に入らないアイテムもあります。<a href="#/gacha">ガチャを見る</a></p>
      </div>`);

    app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { selectedCategory = b.dataset.cat; draw().catch(showError); }; });
    app.querySelectorAll('[data-open]').forEach((b) => {
      b.onclick = () => {
        const it = items.find((x) => x.code === b.dataset.open);
        if (it) openItem(it, has(it), eq[cat] === it.code, draw);
      };
    });
  };
  await draw();
}

// 試着シート：ここで買う・つける
function openItem(it, have, using, redraw) {
  const me = state.me;
  const cat = it.category;
  const short = Math.max(0, it.price - me.points);
  const hiddenBySkin = cat.startsWith('avatar_') && cat !== 'avatar_skin' && me.equipped?.avatar_skin;
  closePreview?.();
  closePreview = openSheet(html`
    <div class="try">
      <p class="try-label">試着中</p>
      <div class="try-stage">${tryOn(it, 140)}</div>
      ${cat.startsWith('avatar_') ? html`<p class="muted small">今のあなたの見た目につけたときのイメージです</p>` : ''}
      <h3 class="try-name">${it.name} ${rarityTag(it.rarity)}</h3>
      ${have ? html`
        ${using ? html`<p class="try-now">${icon('star', 14)} いまつけています</p>`
          : html`<button class="btn big" id="try-equip">つける</button>`}`
      : short ? html`
        <p class="try-price">${icon('star', 18)} ${it.price}pt</p>
        <button class="btn big" disabled>あと ${short}pt たりません</button>
        <p class="muted small">ホームで投稿・返信するとポイントがたまります。<a href="#/">ホームへ</a></p>`
      : html`
        <p class="try-price">${icon('star', 18)} ${it.price}pt</p>
        <button class="btn big" id="try-buy">${it.price}ptで買ってつける</button>
        <p class="muted small">買ったあとのポイント：${me.points - it.price}pt</p>`}
      ${hiddenBySkin ? html`<p class="muted small">※いまはスキンをつけているので、このパーツは見えません（きせかえでスキンを「なし」にすると見えます）</p>` : ''}
    </div>`,
  (body, close) => {
    body.querySelectorAll('a').forEach((a) => a.addEventListener('click', close));
    const equip = async () => {
      const { error } = await sb.rpc('equip_item', { p_category: cat, p_code: it.code });
      if (error) throw error;
    };
    const after = async (msg) => {
      await loadMe(); forgetProfile(me.id); document.dispatchEvent(new CustomEvent('me-changed'));
      close(); toast(msg); await redraw();
    };
    const eb = body.querySelector('#try-equip');
    if (eb) eb.onclick = () => busy(eb, async () => {
      try { await equip(); await after('つけました！'); } catch (e) { showError(e); }
    });
    const bb = body.querySelector('#try-buy');
    if (bb) bb.onclick = () => busy(bb, async () => {
      const { error } = await sb.rpc('purchase_item', { p_code: it.code });
      if (error) return showError(error);
      try { await equip(); await after('買ってつけました！'); }
      catch (e) { showError(e); await after('買いました！'); }
    });
  });
}

