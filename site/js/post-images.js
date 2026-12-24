// 投稿の写真（1枚）。保存先は post-images の「自分のID/ランダムな名前」
import { sb, state } from './lib.js';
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
