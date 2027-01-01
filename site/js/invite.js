// 友だち招待
//   ・招待リンク（https://…/?invite=コード）から来たら、コードをこのブラウザに覚えておく
//   ・Googleでログインして、プロフィールと規約の同意が終わったら、そのコードを使う（両方にポイント）
//   ・マイページの「友だちを招待」から、自分の招待リンクをコピー・LINE・Xで送れる
import { sb, state, html, openSheet, showError, toast } from './lib.js';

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

// マイページの「友だちを招待」
export async function openInviteSheet() {
  let info;
  try {
    const { data, error } = await sb.rpc('my_invite');
    if (error) throw error;
    info = data[0];
  } catch (e) { showError(e); return; }
  const link = `${location.origin}/?invite=${info.code}`;
  const text = `日大生だけのコミュニティ「レペゼン日大」に招待するよ！授業の掲示板・時間割・過去のテスト情報など。このリンクから登録すると50ptもらえる👇\n${link}`;
  const close = openSheet(html`
    <div class="invite">
      <h3>友だちを招待</h3>
      <p class="invite-lead">このリンクから友だちが登録すると、<b>あなたに100pt</b>、<b>友だちに50pt</b>。</p>
      <div class="invite-link">
        <input type="text" readonly value="${link}" aria-label="あなたの招待リンク" data-invite-link>
        <button type="button" class="btn small" data-invite="copy">コピー</button>
      </div>
      <div class="invite-share">
        <a class="btn invite-line" href="https://line.me/R/share?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">LINEで送る</a>
        <a class="btn ghost" href="https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}" target="_blank" rel="noopener noreferrer">Xでポスト</a>
        ${navigator.share ? html`<button type="button" class="btn ghost" data-invite="share">ほかのアプリで送る</button>` : ''}
      </div>
      <div class="invite-count"><b>${info.invited}</b>人が招待リンクから登録しました</div>
      <p class="muted small">招待コード：<b>${info.code}</b><br>
        ・登録に使えるのは日大のメールアドレス（@g.nihon-u.ac.jp）だけです。<br>
        ・友だちが登録して、プロフィールと規約の同意まで終えるとポイントが入ります。<br>
        ・ポイントがもらえるのは1日10人までです。同じ人を2回招待することはできません。</p>
    </div>`, (body) => {
    const input = body.querySelector('[data-invite-link]');
    input.addEventListener('focus', () => input.select());
    body.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-invite]');
      if (!b) return;
      if (b.dataset.invite === 'copy') {
        try { await navigator.clipboard.writeText(link); toast('招待リンクをコピーしました'); }
        catch { input.focus(); input.select(); toast('選択したリンクをコピーしてください'); }
      }
      if (b.dataset.invite === 'share') {
        try { await navigator.share({ title: 'レペゼン日大', text, url: link }); } catch { /* 閉じただけ */ }
      }
    });
  });
  return close;
}
