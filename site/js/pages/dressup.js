// きせかえ：持っているアイテムをつける・新しいアイテムを買う（前のショップもここにまとめた）
import { sb, state, html, mount, icon, avatarSVG, nameClass, textClass, itemPreview, toSlot, rarityTag, showError, loadMe, forgetProfile, toast } from '../lib.js';
import { CATS, openItem, closeItem, isGachaStyle } from './shop.js';
import { introSheet } from './douki.js';

const RANK = { SSR: 4, SR: 3, R: 2, N: 1 };
const rank = (it) => RANK[it.rarity] || 0;
// 並び順。同じ順位のときは、もとの並び（sort）のまま
const SORTS = {
  mine: {
    new: ['手に入れたのが新しい順', (a, b) => b.at - a.at],
    old: ['手に入れたのが古い順', (a, b) => a.at - b.at],
    rare: ['レア度が高い順', (a, b) => rank(b) - rank(a) || b.at - a.at],
    common: ['レア度が低い順', (a, b) => rank(a) - rank(b) || b.at - a.at],
  },
  buy: {
    cheap: ['値段が安い順', (a, b) => a.price - b.price],
    high: ['値段が高い順', (a, b) => b.price - a.price],
    rare: ['レア度が高い順', (a, b) => rank(b) - rank(a) || a.price - b.price],
    common: ['レア度が低い順', (a, b) => rank(a) - rank(b) || a.price - b.price],
  },
};
const SORT_KEY = 'rn_dress_sort';
const sortBy = { mine: 'new', buy: 'cheap' };
try {
  const saved = JSON.parse(localStorage.getItem(SORT_KEY) || '{}');
  for (const m of ['mine', 'buy']) if (Object.hasOwn(SORTS[m], saved?.[m] ?? '')) sortBy[m] = saved[m];
} catch { /* 保存できない環境では、最初の並び順のまま */ }

let selected = 'avatar_skin';
let mode = 'mine'; // mine＝もっている / buy＝買う
let renderVersion = 0;

export function destroy() { renderVersion++; closeItem(); }

export async function render(app, section) {
  const version = ++renderVersion;
  mode = location.hash.startsWith('#/shop') ? 'buy' : 'mine';
  if (section === 'styles') selected = 'text_style';
  const catCodes = CATS.map(([c]) => c);
  let mine = [];
  let buyable = [];
  const load = async () => {
    const [itemsRes, ownRes, catalogRes] = await Promise.all([
      sb.from('shop_items').select('*').order('sort'),
      sb.from('user_items').select('item_code, acquired_at'),
      sb.from('icon_gacha_catalog').select('code,rarity'),
    ]);
    if (itemsRes.error) throw itemsRes.error;
    if (ownRes.error) throw ownRes.error;
    if (catalogRes.error) throw catalogRes.error;
    const got = new Map((ownRes.data || []).map((x) => [x.item_code, Date.parse(x.acquired_at) || 0]));
    const rarities = new Map((catalogRes.data || []).map(({ code, rarity }) => [code, rarity]));
    const items = itemsRes.data.map(toSlot).filter((i) => catCodes.includes(i.category))
      .map((i) => ({ ...i, rarity: rarities.get(i.code) || i.rarity, at: got.get(i.code) || 0 }));
    const inShop = (i) => isGachaStyle(i) || (!i.gacha_only && !i.avatar_gacha_only);
    // 0ptのものは最初から持っている扱い。ガチャ限定のものは「買う」に出さない
    mine = items.filter((i) => got.has(i.code) || (i.price === 0 && inShop(i)));
    buyable = items.filter((i) => !got.has(i.code) && i.price > 0 && inShop(i));
  };
  await load();
  if (version !== renderVersion) return;

  // 最初は、アイテムを持っている種類を開く
  if (mode === 'mine' && !mine.some((i) => i.category === selected)) selected = (CATS.find(([c]) => mine.some((i) => i.category === c)) || CATS[0])[0];
  const draw = () => {
    if (version !== renderVersion) return;
    const me = state.me;
    const eq = me.equipped || {};
    const cat = selected;
    const pool = mode === 'buy' ? buyable : mine;
    const list = pool.filter((i) => i.category === cat).sort(SORTS[mode][sortBy[mode]][1]);
    const preview = (it) => {
      if (cat.startsWith('avatar_')) return itemPreview(it, eq, 60);
      if (cat === 'name_style') return html`<span class="preview-name nick ${it.code}">${me.nickname}</span>`;
      return itemPreview(it, eq);
    };

    mount(app, html`
      <div class="dress">
        <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>きせかえ</h2></div>
        <section class="card dress-stage">
          <div class="dress-av">${avatarSVG(eq, 128)}</div>
          <div class="dress-stage-main">
            <div class="nick big ${nameClass(me)}">${me.nickname}</div>
            <div class="dress-sample ${textClass(me)}">投稿の文字の見え方</div>
            <div class="dress-points">${icon('star', 16)} <b>${me.points}pt</b></div>
            <div class="dress-links">
              <a class="btn small ghost" href="#/settings/profile">${icon('edit', 14)} ニックネーム・学部</a>
              <button class="btn small ghost" type="button" id="dress-intro">${icon('user', 14)} 自己紹介カード</button>
            </div>
          </div>
        </section>

        <div class="seg wide dress-mode">
          <button type="button" data-mode="mine" aria-pressed="${mode === 'mine'}" class="${mode === 'mine' ? 'on' : ''}">もっている</button>
          <button type="button" data-mode="buy" aria-pressed="${mode === 'buy'}" class="${mode === 'buy' ? 'on' : ''}">買う</button>
        </div>
        <div class="tabs-scroll" role="tablist">
          ${CATS.map(([c, label]) => {
            const n = pool.filter((i) => i.category === c).length;
            return html`<button role="tab" aria-selected="${c === cat}" class="${c === cat ? 'on' : ''}" data-cat="${c}">${label}<span class="tab-count">${n}</span></button>`;
          })}
        </div>
        <div class="dress-tools">
          <span class="muted small">${mode === 'buy' ? 'タップすると試着できます' : 'タップするとつけられます'}</span>
          <label class="dress-sort"><span>並び順</span>
            <select id="dress-sort">${Object.entries(SORTS[mode]).map(([k, [label]]) => html`<option value="${k}" ${k === sortBy[mode] ? 'selected' : ''}>${label}</option>`)}</select>
          </label>
        </div>
        <div class="dress-grid">
          ${mode === 'mine' ? html`
            <button type="button" class="dress-item ${!eq[cat] ? 'on' : ''}" data-code="">
              <span class="dress-prev">${cat.startsWith('avatar_') ? avatarSVG({ ...eq, avatar_skin: null, [cat]: null }, 60) : html`<span class="preview-text">ふつう</span>`}</span>
              <span class="dress-name">なし</span>
              ${!eq[cat] ? html`<span class="dress-check">${icon('star', 12)} つけている</span>` : ''}
            </button>` : ''}
          ${list.map((it) => {
            if (mode === 'buy') {
              const short = Math.max(0, it.price - me.points);
              return html`
                <button type="button" class="dress-item" data-buy="${it.code}">
                  <span class="dress-prev">${preview(it)}</span>
                  <span class="dress-name">${it.name} ${rarityTag(it.rarity)}</span>
                  <span class="shop-card-price ${short ? 'short' : ''}">${icon('star', 13)} ${it.price}pt</span>
                  ${short ? html`<span class="shop-card-short">あと${short}pt</span>` : ''}
                </button>`;
            }
            const on = eq[cat] === it.code;
            return html`
              <button type="button" class="dress-item ${on ? 'on' : ''}" data-code="${it.code}">
                <span class="dress-prev">${preview(it)}</span>
                <span class="dress-name">${it.name} ${rarityTag(it.rarity)}</span>
                ${on ? html`<span class="dress-check">${icon('star', 12)} つけている</span>` : ''}
              </button>`;
          })}
        </div>
        ${list.length ? '' : html`<p class="muted small center">${mode === 'buy' ? '買えるものは全部持っています！' : 'この種類のアイテムはまだ持っていません。'}</p>`}

        <section class="dress-more">
          <span>もっとアイテムがほしい？</span>
          ${mode === 'mine' ? html`<button type="button" class="btn small" id="dress-buy">${icon('shop', 14)} 買う</button>` : ''}
          <a class="btn small ghost" href="#/gacha">${icon('gacha', 14)} ガチャ</a>
        </section>
      </div>`);

    app.querySelector('#dress-intro').onclick = () => introSheet(() => {});
    app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { selected = b.dataset.cat; draw(); }; });
    const setMode = (m) => { mode = m; draw(); };
    app.querySelectorAll('[data-mode]').forEach((b) => { b.onclick = () => setMode(b.dataset.mode); });
    const goBuy = app.querySelector('#dress-buy');
    if (goBuy) goBuy.onclick = () => { setMode('buy'); app.querySelector('.dress-mode')?.scrollIntoView({ block: 'start' }); };
    app.querySelector('#dress-sort').onchange = (e) => {
      sortBy[mode] = e.target.value;
      try { localStorage.setItem(SORT_KEY, JSON.stringify(sortBy)); } catch { /* 保存できなくても並び替えはできる */ }
      draw();
    };
    app.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = () => {
        const it = buyable.find((x) => x.code === b.dataset.buy);
        if (it) openItem(it, async () => { await load(); draw(); });
      };
    });
    app.querySelectorAll('.dress-item[data-code]').forEach((b) => {
      b.onclick = async () => {
        if (b.classList.contains('on')) return;
        app.querySelectorAll('.dress-item').forEach((x) => { x.disabled = true; });
        const code = b.dataset.code || null;
        const { error } = await sb.rpc('equip_item', { p_category: cat, p_code: code });
        if (error) { showError(error); draw(); return; }
        await loadMe(); forgetProfile(me.id); document.dispatchEvent(new CustomEvent('me-changed'));
        toast(code ? 'つけました' : '外しました');
        draw();
      };
    });
  };
  draw();
}
