// 友だち招待
//   ・招待リンク（https://…/?invite=コード）から来たら、コードをこのブラウザに覚えておく
//   ・Googleでログインして、プロフィールと規約の同意が終わったら、そのコードを使う（両方にポイント）
//   ・「友だちを招待」のページ（#/invite）から、自分の招待リンクをコピー・LINE・Xで送れる
import { sb, state, html, toast } from './lib.js';

const KEY = 'inviteCode';
const CODE_RE = /^[A-Z2-9]{8}$/;

// ページを開いたときに1回だけ呼ぶ：アドレスの ?invite=コード を覚えて、アドレスからは消す
export function captureInvite() {
  try {
    const url = new URL(location.href);
    const code = (url.searchParams.get('invite') || '').trim().toUpperCase();
    if (!code) return;
    if (CODE_RE.test(code)) localStorage.setItem(KEY, code);
    url.searchParams.delete('invite');
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch { /* 何もしない */ }
}

// 登録が終わっている人が画面を開いたときに呼ぶ：覚えているコードがあれば使う
let claiming = false;
export async function claimPendingInvite() {
  let code = null;
  try { code = localStorage.getItem(KEY); } catch { return; }
  if (!code || claiming || !state.me?.nickname || !state.me?.terms_agreed_at) return;
  claiming = true;
  try {
    const { data, error } = await sb.rpc('claim_invite', { p_code: code });
    if (error) throw error;
    try { localStorage.removeItem(KEY); } catch { /* 何もしない */ }
    if (data === 'ok') toast('招待ボーナス +50pt！ようこそレペゼン日大へ');
    else if (data === 'ok_no_reward') toast('招待リンクから登録しました！');
  } catch (e) {
    console.warn(e);   // 通信の失敗などは、次に開いたときにもう一度ためす
  } finally {
    claiming = false;
  }
}

// 自分の招待リンクと人数（なければ招待コードを作る）
export async function loadInvite() {
  const { data, error } = await sb.rpc('my_invite');
  if (error) throw error;
  const info = data[0];
  const link = `${location.origin}/?invite=${info.code}`;
  const text = `日大生だけのコミュニティ「レペゼン日大」に招待するよ！授業の掲示板・時間割・テスト情報など。このリンクから登録すると50ptもらえる👇\n${link}`;
  return { ...info, link, text };
}

// 招待リンクのコピー欄と、LINE・X・ほかのアプリで送るボタン
export function shareBlock(info) {
  return html`
    <div class="invite-link">
      <input type="text" readonly value="${info.link}" aria-label="あなたの招待リンク" data-invite-link>
      <button type="button" class="btn" data-invite="copy">コピー</button>
    </div>
    <div class="invite-share">
      <a class="btn invite-line" href="https://line.me/R/share?text=${encodeURIComponent(info.text)}" target="_blank" rel="noopener noreferrer">LINEで送る</a>
      <a class="btn ghost" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(info.text)}" target="_blank" rel="noopener noreferrer">Xでポスト</a>
      ${navigator.share ? html`<button type="button" class="btn ghost" data-invite="share">ほかのアプリで送る</button>` : ''}
    </div>`;
}

// shareBlock のボタンを押せるようにする
export function bindShare(root, info) {
  const input = root.querySelector('[data-invite-link]');
  input?.addEventListener('focus', () => input.select());
  root.addEventListener('click', async (e) => {
    const b = e.target.closest('[data-invite]');
    if (!b) return;
    if (b.dataset.invite === 'copy') {
      try { await navigator.clipboard.writeText(info.link); toast('招待リンクをコピーしました'); }
      catch { input?.focus(); input?.select(); toast('選択したリンクをコピーしてください'); }
    }
    if (b.dataset.invite === 'share') {
      try { await navigator.share({ title: 'レペゼン日大', text: info.text, url: info.link }); } catch { /* 閉じただけ */ }
    }
  });
}

// ホームの上に出す「友だちを招待」の帯（閉じたら7日間は出さない）
const BANNER_KEY = 'inviteBannerHiddenUntil';
export function inviteBanner() {
  try { if (Number(localStorage.getItem(BANNER_KEY) || 0) > Date.now()) return ''; } catch { /* 何もしない */ }
  return html`
    <aside class="invite-banner" aria-label="友だち招待" data-invite-banner>
      <img src="img/peze-gacha/peace.webp" alt="" decoding="async">
      <div class="invite-banner-text">
        <b>友だちを招待して <span>100pt</span> ゲット！</b>
        <span>招待された友だちにも50pt。リンクを送るだけ</span>
      </div>
      <a class="btn small" href="#/invite">招待する</a>
      <button type="button" class="invite-banner-x" aria-label="この案内を閉じる（7日間）" data-invite-banner-x>×</button>
    </aside>`;
}
export function bindBanner(root) {
  root.querySelector('[data-invite-banner-x]')?.addEventListener('click', () => {
    try { localStorage.setItem(BANNER_KEY, String(Date.now() + 7 * 86400000)); } catch { /* 何もしない */ }
    root.querySelector('[data-invite-banner]')?.remove();
  });
}
