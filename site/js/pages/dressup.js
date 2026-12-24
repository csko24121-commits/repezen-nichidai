// きせかえ：持っているアイテムで見た目を変える（買い物はショップ、ここは無料）
import { sb, state, html, mount, icon, avatarSVG, nameClass, textClass, itemPreview, rarityTag, showError, loadMe, forgetProfile, toast } from '../lib.js';
import { CATS } from './shop.js';
import { introSheet } from './douki.js';

let selected = 'avatar_skin';
let renderVersion = 0;

export function destroy() { renderVersion++; }

export async function render(app) {
  const version = ++renderVersion;
  const [itemsRes, ownRes] = await Promise.all([
    sb.from('shop_items').select('*').order('sort'),
    sb.from('user_items').select('item_code'),
  ]);
  if (version !== renderVersion) return;
  if (itemsRes.error) throw itemsRes.error;
  if (ownRes.error) throw ownRes.error;
  const owned = new Set((ownRes.data || []).map((x) => x.item_code));
  const catCodes = CATS.map(([c]) => c);
  // 持っているもの（0ptのものは最初から持っている扱い）
  const items = itemsRes.data.map((item) => item.category === 'character_skin' ? { ...item, category: 'avatar_skin' } : item);
  const mine = items.filter((i) => catCodes.includes(i.category) && (i.price === 0 && !i.gacha_only && !i.avatar_gacha_only || owned.has(i.code)));

  // 最初は、アイテムを持っている種類を開く
  if (!mine.some((i) => i.category === selected)) selected = (CATS.find(([c]) => mine.some((i) => i.category === c)) || CATS[0])[0];
  const draw = () => {
    if (version !== renderVersion) return;
    const me = state.me;
    const eq = me.equipped || {};
    const cat = selected;
    const list = mine.filter((i) => i.category === cat);
    const canRemove = cat !== 'avatar_color' && cat !== 'avatar_bg';
    const isDefault = (it) => (cat === 'avatar_color' && !eq[cat] && it.code === 'col_sun') || (cat === 'avatar_bg' && !eq[cat] && it.code === 'bg_cream');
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
            <div class="dress-links">
              <a class="btn small ghost" href="#/settings/profile">${icon('edit', 14)} ニックネーム・学部</a>
              <button class="btn small ghost" type="button" id="dress-intro">${icon('user', 14)} 自己紹介カード</button>
            </div>
          </div>
        </section>

        <div class="tabs-scroll" role="tablist">
          ${CATS.map(([c, label]) => {
            const n = mine.filter((i) => i.category === c).length;
            return html`<button role="tab" aria-selected="${c === cat}" class="${c === cat ? 'on' : ''}" data-cat="${c}">${label}<span class="tab-count">${n}</span></button>`;
          })}
        </div>
        ${cat.startsWith('avatar_') && cat !== 'avatar_skin' && eq.avatar_skin
          ? html`<p class="dress-note">いまはスキンをつけているので、このパーツは見えません。「スキン」で「なし」にすると見えます。</p>` : ''}

        <div class="dress-grid">
          ${canRemove ? html`
            <button type="button" class="dress-item ${!eq[cat] ? 'on' : ''}" data-code="">
              <span class="dress-prev">${cat.startsWith('avatar_') ? avatarSVG({ ...eq, avatar_skin: null, [cat]: null }, 60) : html`<span class="preview-text">ふつう</span>`}</span>
              <span class="dress-name">なし</span>
              ${!eq[cat] ? html`<span class="dress-check">${icon('star', 12)} つけている</span>` : ''}
            </button>` : ''}
          ${list.map((it) => {
            const on = eq[cat] === it.code || isDefault(it);
            return html`
              <button type="button" class="dress-item ${on ? 'on' : ''}" data-code="${it.code}">
                <span class="dress-prev">${preview(it)}</span>
                <span class="dress-name">${it.name} ${rarityTag(it.rarity)}</span>
                ${on ? html`<span class="dress-check">${icon('star', 12)} つけている</span>` : ''}
              </button>`;
          })}
        </div>
        ${list.length ? '' : html`<p class="muted small center">この種類のアイテムはまだ持っていません。</p>`}

        <section class="dress-more">
          <span>もっとアイテムがほしい？</span>
          <a class="btn small" href="#/shop">${icon('shop', 14)} ショップ</a>
          <a class="btn small ghost" href="#/gacha">${icon('gacha', 14)} ガチャ</a>
        </section>
      </div>`);

    app.querySelector('#dress-intro').onclick = () => introSheet(() => {});
    app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { selected = b.dataset.cat; draw(); }; });
    app.querySelectorAll('.dress-item').forEach((b) => {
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
