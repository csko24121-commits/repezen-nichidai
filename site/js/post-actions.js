import { sb } from './lib.js';

// named: true … 「投稿した人に名前が見えます」と案内している画面から押した、という印
export async function setPostLike(kind, id, enabled, userId) {
  const table = kind === 'thread' ? 'thread_likes' : 'reply_likes';
  const key = kind === 'thread' ? 'thread_id' : 'reply_id';
  if (enabled) {
    const { error } = await sb.from(table).insert({ [key]: id, named: true });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  const { data, error } = await sb.from(table).delete()
    .eq(key, id).eq('user_id', userId).select(key).maybeSingle();
  if (error) throw error;
  return !!data;
}

// 写真（prepared）があれば先に置いてから返信する。写真だけの返信もOK
export async function sendThreadReply(threadId, text, prepared = null) {
  const body = text.trim();
  if (!body && !prepared) throw new Error('リプライか写真を入れてください。');
  let image_path = null;
  const pics = prepared ? await import('./post-images.js') : null;
  if (prepared) image_path = await pics.uploadPostImage(prepared);
  const { error } = await sb.from('replies').insert({ thread_id: threadId, body, ...(image_path ? { image_path } : {}) });
  if (error) { if (image_path) await pics.removePostImage(image_path); throw error; }
}
