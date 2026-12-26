// 試着して買うシート（「きせかえ」の「買う」から開く）
import { sb, state, html, mount, avatarSVG, showError, busy, loadMe, toast, icon, itemPreview, textClass, rarityTag, forgetProfile, openSheet } from '../lib.js';

export const CATS = [
  ['avatar_skin', 'スキン'],
  ['name_style', '名前の飾り'],
  ['text_style', '投稿の文字'],
];
export const isGachaStyle = (item) => item.character_gacha && ['name_style', 'text_style'].includes(item.category);
let closePreview;

export function closeItem() {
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
  return html`<span class="preview-text ${textClass({ equipped: { text_style: item.code } })}">こんにちは！よろしくね</span>`;
}

// 試着シート：ここで買う・つける
export function openItem(it, redraw) {
  const me = state.me;
  const cat = it.category;
  const short = Math.max(0, it.price - me.points);
  closePreview?.();
  closePreview = openSheet(html`
    <div class="try">
      <p class="try-label">試着中</p>
      <div class="try-stage">${tryOn(it, 140)}</div>
      ${cat.startsWith('avatar_') ? html`<p class="muted small">あなたがつけたときのイメージ</p>` : ''}
      <h3 class="try-name">${it.name} ${rarityTag(it.rarity)}</h3>
      ${short ? html`
        <p class="try-price">${icon('star', 18)} ${it.price}pt</p>
        <button class="btn big" disabled>あと ${short}pt たりません</button>
        <p class="muted small">ホームで投稿・返信するとポイントがたまります。<a href="#/">ホームへ</a></p>`
      : html`
        <p class="try-price">${icon('star', 18)} ${it.price}pt</p>
        <button class="btn big" id="try-buy">${it.price}ptで買ってつける</button>
        <p class="muted small">買ったあとのポイント：${me.points - it.price}pt</p>`}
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
    const bb = body.querySelector('#try-buy');
    if (bb) bb.onclick = () => busy(bb, async () => {
      const rpc = isGachaStyle(it) ? 'purchase_gacha_style' : 'purchase_item';
      const { error } = await sb.rpc(rpc, { p_code: it.code });
      if (error) return showError(error);
      try { await equip(); await after('買ってつけました！'); }
      catch (e) { showError(e); await after('買いました！'); }
    });
  });
}

