import { sb } from './lib.js';

export async function setPostLike(kind, id, enabled, userId) {
  const table = kind === 'thread' ? 'thread_likes' : 'reply_likes';
  const key = kind === 'thread' ? 'thread_id' : 'reply_id';
  if (enabled) {
    const { error } = await sb.from(table).insert({ [key]: id });
    if (error?.code === '23505') return false;
    if (error) throw error;
    return true;
  }
  const { data, error } = await sb.from(table).delete()
    .eq(key, id).eq('user_id', userId).select(key).maybeSingle();
  if (error) throw error;
  return !!data;
}

export async function sendThreadReply(threadId, text) {
  const body = text.trim();
  if (!body) throw new Error('リプライを入力してください。');
  const { error } = await sb.from('replies').insert({ thread_id: threadId, body });
  if (error) throw error;
}
