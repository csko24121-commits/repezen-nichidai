// いまサイトを開いている人の数（オンライン数）
// だれがいるかは分からないように、ブラウザごとのランダムな合言葉で数える（ユーザーIDは送らない）
import { sb, state } from './lib.js';

let channel = null;
let forUser = null;
let count = null;
const listeners = new Set();

function browserKey() {
  const k = 'repezen-online-key';
  try {
    let v = localStorage.getItem(k);
    if (!v) { v = crypto.randomUUID(); localStorage.setItem(k, v); }
    return v;
  } catch {
    return crypto.randomUUID();
  }
}

function emit() { listeners.forEach((fn) => { try { fn(count); } catch (e) { console.warn(e); } }); }

// ログインしている人だけ数に入る。ログアウトしたら抜ける。何回呼んでも大丈夫
export function syncOnline() {
  const uid = state.me?.nickname ? state.me.id : null;
  if (uid === forUser) return;
  if (channel) { sb.removeChannel(channel); channel = null; }
  forUser = uid;
  count = null;
  emit();
  if (!uid) return;
  const ch = sb.channel('site-online:' + location.hostname, { config: { presence: { key: browserKey() } } });
  channel = ch;
  ch.on('presence', { event: 'sync' }, () => {
    if (channel !== ch) return;
    count = Object.keys(ch.presenceState()).length;
    emit();
  }).subscribe((status) => {
    if (channel !== ch) return;
    if (status === 'SUBSCRIBED') ch.track({ at: Date.now() }).catch(() => {});
    else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) { count = null; emit(); }
  });
}

export const onlineCount = () => count;

// 数が変わったら呼ばれる。戻り値を呼ぶと止まる
export function onOnline(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
