// 投稿の写真（1枚）。保存先は post-images の「自分のID/ランダムな名前」
import { sb, state, html, icon, showError } from './lib.js';
import { prepareImage } from './notices.js';

const BUCKET = 'post-images';
const PATH_RE = /^[0-9a-f-]{36}\/[0-9a-f-]{36}\.(jpg|png|webp)$/;

export function postImageUrl(path) {
  if (!path || !PATH_RE.test(path)) return '';
  return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}
export { prepareImage };

export async function uploadPostImage(prepared) {
  const path = `${state.me.id}/${prepared.path}`;
  const { error } = await sb.storage.from(BUCKET).upload(path, prepared.blob, { contentType: prepared.blob.type, upsert: false });
  if (error) {
    if (/row-level security|policy/i.test(error.message || '')) throw new Error('今日はもう写真をのせられません（1日20枚まで）');
    throw error;
  }
  return path;
}

export async function removePostImage(path) {
  if (!path || !PATH_RE.test(path)) return;
  const { error } = await sb.storage.from(BUCKET).remove([path]);
  if (error) console.warn(error);
}

// 返信フォーム用の小さい写真ボタン（📷）＋見本
export const photoButton = () => html`
  <label class="photo-btn" title="写真をつける">${icon('plus', 15)} 写真<input type="file" name="photo" accept="image/*" hidden></label>
  <div class="photo-preview" hidden><img alt="選んだ写真"><button type="button" class="btn small ghost" data-photo-clear>写真をはずす</button></div>`;

// フォームの写真えらびを動かす。get() で小さくした写真（なければ null）、clear() で取り消し
export function bindPhoto(form) {
  const input = form.querySelector('input[name=photo]');
  const preview = form.querySelector('.photo-preview');
  let prepared = null;
  const clear = () => { prepared = null; input.value = ''; preview.hidden = true; };
  input.onchange = async () => {
    const file = input.files[0];
    clear();
    if (!file) return;
    try { prepared = await prepareImage(file); } catch (err) { input.value = ''; return showError(err); }
    preview.querySelector('img').src = URL.createObjectURL(prepared.blob); preview.hidden = false;
  };
  form.querySelector('[data-photo-clear]').onclick = clear;
  return { get: () => prepared, clear };
}
