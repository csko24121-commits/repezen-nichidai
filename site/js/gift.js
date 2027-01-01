// 運営からのプレゼント（お年玉など）を、画面いっぱいに出す
//   ・対象：point_events の ref が「gift:」か「newyear2027:」で始まるもの（配り方は docs/プレゼントの配り方.md）
//   ・ポイントは配ったときにもう入っている。ここは「もらったよ」と見せるだけ（押してもポイントは増えない）
//   ・一度見たものは、この端末では出さない
import { sb, state, html, raw, mount } from './lib.js';

const GIFT_RE = /^(gift|newyear2027):/;
const DAYS = 30;
const COLORS = ['#ffd84d', '#ff5d7a', '#7a4bd6', '#39c6a5', '#ffffff'];
const key = () => 'giftSeen:' + state.me.id;
let checked = '';

export async function showGift() {
  if (!state.me?.id || checked === state.me.id) return;
  checked = state.me.id;
  try {
    let seen = 0;
    try { seen = Number(localStorage.getItem(key())) || 0; } catch { /* 覚えられない環境 */ }
    const { data, error } = await sb.from('point_events').select('id,amount,reason,ref')
      .eq('user_id', state.me.id).eq('bonus', true).gt('id', seen)
      .gte('created_at', new Date(Date.now() - DAYS * 86400000).toISOString())
      .order('id', { ascending: false }).limit(100);
    if (error) throw error;
    const gifts = (data || []).filter((g) => g.amount > 0 && GIFT_RE.test(g.ref || ''));
    if (gifts.length) openGift(gifts);
  } catch (e) { console.warn(e); }
}

function openGift(gifts) {
  const total = gifts.reduce((n, g) => n + g.amount, 0);
  const newYear = gifts.some((g) => g.ref.startsWith('newyear'));
  const bits = Array.from({ length: 36 }, (_, i) =>
    `<i style="left:${(i * 37) % 100}%;background:${COLORS[i % COLORS.length]};animation-delay:${((i * 7) % 20) / 10}s;animation-duration:${2.6 + (i % 5) * 0.4}s"></i>`).join('');
  const before = document.activeElement;
  const box = document.createElement('div');
  box.className = 'gift-full';
  box.setAttribute('role', 'dialog');
  box.setAttribute('aria-modal', 'true');
  box.setAttribute('aria-label', '運営からのプレゼント');
  mount(box, html`
    <div class="gift-rays" aria-hidden="true"></div>
    <div class="gift-confetti" aria-hidden="true">${raw(bits)}</div>
    <div class="gift-in">
      <p class="gift-reason">${gifts[0].reason}</p>
      <img src="img/peze-gacha/peace.webp" alt="">
      <p class="gift-label">${newYear ? '🎍 お年玉 🎍' : '🎁 プレゼント 🎁'}</p>
      <p class="gift-pt">+${total}<small>pt</small></p>
      <p class="gift-sub">運営からみんなへ。ガチャやきせかえに使ってね！</p>
      <button class="btn big" type="button">やったー！</button>
    </div>`);
  const close = () => {
    try { localStorage.setItem(key(), String(Math.max(...gifts.map((g) => g.id)))); } catch { /* 覚えられない環境 */ }
    document.removeEventListener('keydown', onKey);
    box.remove();
    before?.focus?.();
  };
  const onKey = (e) => {
    if (e.key === 'Escape') close();
    if (e.key === 'Tab') { e.preventDefault(); box.querySelector('button').focus(); }
  };
  box.querySelector('button').onclick = close;
  document.addEventListener('keydown', onKey);
  document.body.appendChild(box);
  box.querySelector('button').focus();
}
