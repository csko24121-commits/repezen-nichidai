import { sb, state, html, mount, avatarSVG, showError, busy, loadMe, toast, confirmBox, icon, itemPreview, rarityTag, forgetProfile, openSheet } from '../lib.js';

const CATS = [
  ['avatar_skin', 'スキン'],
  ['avatar_color', 'からだの色'],
  ['avatar_outfit', 'アクセサリー'],
  ['avatar_bg', '背景'],
  ['avatar_frame', 'フレーム'],
  ['name_style', '名前の装飾'],
  ['text_style', '投稿の文字'],
  ['furniture', '家具'],
  ['wall', '壁紙'],
  ['floor', '床'],
];
const ROOM_CATS = ['furniture', 'wall', 'floor'];
let selectedCategory = 'avatar_skin';
let closePreview;
let renderVersion = 0;

export function destroy() {
  renderVersion++;
  closePreview?.();
  closePreview = null;
}

export async function render(app) {
  const version = ++renderVersion;
  let drawVersion = 0;
  const draw = async () => {
    const currentDraw = ++drawVersion;
    const cat = selectedCategory;
    const [itemsRes, ownRes] = await Promise.all([
      sb.from('shop_items').select('*').order('category').order('sort'),
      sb.from('user_items').select('item_code'),
    ]);
    if (version !== renderVersion || currentDraw !== drawVersion) return;
    if (itemsRes.error) throw itemsRes.error;
    if (ownRes.error) throw ownRes.error;
    const owned = new Set((ownRes.data || []).map((x) => x.item_code));
    const me = state.me;
    const eq = me.equipped || {};
    // ガチャ限定のアイテムは、持っているときだけ表示する
    const items = itemsRes.data.filter((i) => i.category === cat && (!i.gacha_only || owned.has(i.code)));

    const preview = (item) => {
      if (cat.startsWith('avatar_') || ROOM_CATS.includes(cat)) return itemPreview(item, eq);
      if (cat === 'name_style') return html`<span class="preview-name nick ${item.code}">${me.nickname}</span>`;
      return html`<span class="preview-text ${item.code}">こんにちは！</span>`;
    };

    mount(app, html`
      <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ショップ</h2></div>
      <section class="card shop-me">
        ${avatarSVG(eq, 72)}
        <div>
          <div class="muted small">いまのポイント</div>
          <div class="big-points">${icon('star', 22)} ${me.points}<small>pt</small></div>
          <div class="muted small">投稿・返信・いいね・チャットでたまります（1日100ptまで。チャットは1日30ptまで）。ログボ・ミッション・実績のごほうびは別にもらえます</div>
          <a class="small" href="#/gacha">${icon('gacha', 14)} ガチャ限定のアイテムはこちら</a>
        </div>
      </section>
      <div class="tabs-scroll">
        ${CATS.map(([c, label]) => html`<button class="${c === cat ? 'on' : ''}" data-cat="${c}">${label}</button>`)}
      </div>
      ${cat.startsWith('avatar_') && cat !== 'avatar_skin' && eq.avatar_skin
        ? html`<p class="muted small">スキンを外すと、このパーツが表示されます。</p>` : ''}
      <div class="shop-grid">
        ${cat !== 'avatar_color' && cat !== 'avatar_bg' && !ROOM_CATS.includes(cat) ? html`
          <div class="shop-item ${!eq[cat] ? 'equipped' : ''}">
            <div class="shop-prev">${cat.startsWith('avatar_') ? avatarSVG({ ...eq, avatar_skin: null, [cat]: null }, 64) : html`<span class="preview-text">なし</span>`}</div>
            <div class="shop-name">${cat === 'avatar_skin' ? 'スキンなし' : 'なし'}</div>
            ${eq[cat] ? html`<button class="btn small ghost" data-unequip="1">外す</button>` : html`<span class="badge">使用中</span>`}
          </div>` : ''}
        ${items.map((it) => {
          const have = it.price === 0 || owned.has(it.code);
          const using = eq[cat] === it.code
            || (cat === 'avatar_color' && !eq[cat] && it.code === 'col_sun')
            || (cat === 'avatar_bg' && !eq[cat] && it.code === 'bg_cream');
          if (ROOM_CATS.includes(cat)) {
            return html`
            <div class="shop-item">
              <div class="shop-prev">${preview(it)}</div>
              <div class="shop-name">${it.name} ${rarityTag(it.rarity)}</div>
              ${have ? html`<a class="small" href="#/room">${it.price === 0 && !it.gacha_only ? '無料・' : '持っている・'}マイルームで使う</a>`
                : html`<button class="btn small buy" data-buy="${it.code}" data-price="${it.price}" data-name="${it.name}" ${me.points < it.price ? 'disabled' : ''}>${icon('star', 14)} ${it.price}pt</button>`}
            </div>`;
          }
          return html`
            <div class="shop-item ${using ? 'equipped' : ''}">
              <div class="shop-prev">${preview(it)}</div>
              <div class="shop-name">${it.name} ${rarityTag(it.rarity)}</div>
              ${cat === 'avatar_skin' ? html`<button class="btn small ghost" type="button" data-skin-preview="${it.code}" aria-label="${it.name}を試着">試着</button>` : ''}
              ${using ? html`<span class="badge">使用中</span>`
                : have ? html`<button class="btn small" data-equip="${it.code}">つける</button>`
                : html`<button class="btn small buy" data-buy="${it.code}" data-price="${it.price}" data-name="${it.name}" ${me.points < it.price ? 'disabled' : ''}>${icon('star', 14)} ${it.price}pt</button>`}
            </div>`;
        })}
      </div>`);

    app.querySelectorAll('[data-cat]').forEach((b) => { b.onclick = () => { selectedCategory = b.dataset.cat; draw().catch(showError); }; });
    app.querySelectorAll('[data-skin-preview]').forEach((button) => {
      button.onclick = () => {
        const item = items.find((entry) => entry.code === button.dataset.skinPreview);
        if (!item) return;
        closePreview?.();
        closePreview = openSheet(html`
          <div class="center">
            <h3>${item.name}</h3>
            <div class="shop-prev" style="height:auto">${itemPreview(item, eq, 128)}</div>
            <p class="muted small">試着中</p>
          </div>`);
      };
    });
    app.querySelectorAll('[data-equip]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const { error } = await sb.rpc('equip_item', { p_category: cat, p_code: b.dataset.equip });
        if (error) return showError(error);
        await loadMe(); forgetProfile(me.id); document.dispatchEvent(new CustomEvent('me-changed')); await draw();
      });
    });
    const un = app.querySelector('[data-unequip]');
    if (un) un.onclick = () => busy(un, async () => {
      const { error } = await sb.rpc('equip_item', { p_category: cat, p_code: null });
      if (error) return showError(error);
      await loadMe(); forgetProfile(me.id); document.dispatchEvent(new CustomEvent('me-changed')); await draw();
    });
    app.querySelectorAll('[data-buy]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        if (!confirmBox(`「${b.dataset.name}」を ${b.dataset.price}pt で買いますか？`)) return;
        const { error } = await sb.rpc('purchase_item', { p_code: b.dataset.buy });
        if (error) return showError(error);
        const roomItem = ROOM_CATS.includes(cat);
        const equipped = roomItem ? null : await sb.rpc('equip_item', { p_category: cat, p_code: b.dataset.buy });
        await loadMe(); forgetProfile(me.id); document.dispatchEvent(new CustomEvent('me-changed'));
        if (equipped?.error) showError(equipped.error);
        toast(roomItem ? '購入しました！マイルームで置けます'
          : equipped?.error || (cat !== 'avatar_skin' && cat.startsWith('avatar_') && state.me?.equipped?.avatar_skin)
            ? '購入しました！' : '購入して装備しました！');
        await draw();
      });
    });
  };
  await draw();
}
