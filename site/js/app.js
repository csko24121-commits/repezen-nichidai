// 画面の切り替え（ルーター）とログインの確認
import { fillSideNotices, fillBell } from './notices.js';
import { sb, state, loadMe, loadMasters, html, mount, icon, mascotCut, showError, go, openSheet, levelFromXp } from './lib.js';
import { APP_NAME } from './config.js';
import { openProfileCard } from './friends.js';
import { captureInvite, claimPendingInvite } from './invite.js';
import { showGift } from './gift.js';
import { syncOnline } from './online.js';
import * as login from './pages/login.js';
import * as onboarding from './pages/onboarding.js';
import * as home from './pages/home.js';
import * as invitePage from './pages/invite.js';
import * as board from './pages/board.js';
import * as boards from './pages/boards.js';
import * as thread from './pages/thread.js';
import * as timetable from './pages/timetable.js';
import * as syllabus from './pages/syllabus.js';
import * as talkroom from './pages/talkroom.js';
import * as chat from './pages/chat.js';
import * as dressup from './pages/dressup.js';
import * as me from './pages/me.js';
import * as settings from './pages/settings.js';
import * as admin from './pages/admin.js';
import * as terms from './pages/terms.js';
import * as questions from './pages/questions.js';
import * as play from './pages/play.js';
import * as gacha from './pages/gacha.js';
import * as drop from './pages/drop.js';
import * as flap from './pages/flap.js';
import * as catchGame from './pages/catch.js';
import * as games from './pages/games.js';
import * as ranking from './pages/ranking.js';
import * as profile from './pages/profile.js';
import * as ai from './pages/ai.js';

// 招待リンク（?invite=コード）から来たら、コードを覚えておく（ログインのあとで使う）
captureInvite();

const routes = [
  [/^\/?$/, home],
  [/^\/boards(?:\?.*)?$/, boards],
  [/^\/b\/(\d+)$/, board],
  [/^\/t\/(\d+)$/, thread],
  [/^\/courses$/, { render: () => location.replace('#/boards') }],
  [/^\/questions(?:\?.*)?$/, questions],
  [/^\/invite$/, invitePage],
  [/^\/timetable$/, timetable],
  [/^\/syllabus$/, syllabus],
  [/^\/chat\/(\d+)$/, chat],
  [/^\/chat$/, { render: () => go('/me/friends') }],
  [/^\/connect$/, chat],
  [/^\/ai$/, ai],
  [/^\/douki\/(\d+)$/, talkroom],
  [/^\/shop(?:\/(styles))?$/, dressup], // きせかえの「買う」を開く
  [/^\/dressup$/, dressup],
  [/^\/me(?:\/(friends))?$/, me],
  [/^\/settings(?:\/(profile|privacy|account))?$/, settings],
  [/^\/admin$/, admin],
  [/^\/terms$/, terms],
  [/^\/play$/, play],
  [/^\/gacha$/, gacha],
  [/^\/drop$/, drop],
  [/^\/flap$/, flap],
  [/^\/catch$/, catchGame],
  [/^\/games$/, games],
  [/^\/ranking$/, ranking],
  [/^\/u\/([0-9a-f-]{36})$/, profile],
];

const TABS = [
  ['/', 'home', 'ホーム'],
  ['/connect', 'users', 'つながる'],
  ['/timetable', 'table', '時間割'],
  ['/play', 'game', 'あそぶ'],
  ['/me', 'user', 'マイページ'],
  ['/invite', 'gift', '友だちを招待', 'tab-pc tab-invite'],
  ['/settings', 'gear', '設定', 'tab-pc'],
];

let current = null;
const app = document.getElementById('app');

function renderChrome(path) {
  const loggedIn = !!(state.me && state.me.nickname && state.me.terms_agreed_at && !state.me.is_banned);
  mount(document.getElementById('topbar'), html`
    <a class="brand" href="#/">${mascotCut('header')}<span>${APP_NAME}</span></a>
    ${loggedIn ? html`<div class="top-right">
      <button type="button" class="notice-bell" id="notice-bell" aria-label="運営からのお知らせ">${icon('note', 20)}<span class="notice-dot"></span></button>
      <a class="points-chip" href="#/play" title="レベルとポイント"><span class="lv">Lv${levelFromXp(state.me.xp)}</span>${icon('star', 16)}<span>${state.me.points}</span>pt</a>
    </div>` : ''}`);
  document.body.classList.toggle('authed', loggedIn);
  const tabbar = document.getElementById('tabbar');
  if (!loggedIn) { tabbar.hidden = true; mount(tabbar, ''); return; }
  tabbar.hidden = false;
  const active = '/' + ((path.split('/')[1] || '').split('?')[0]);
  mount(tabbar, html`${TABS.map(([href, ic, label, cls = '']) => {
    const on = href === '/timetable' ? ['/timetable', '/syllabus'].includes(active)
      : href === '/' ? ['/', '/questions', '/boards', '/b', '/t'].includes(active)
      : href === '/play' ? ['/play', '/shop', '/gacha', '/games', '/drop', '/flap', '/catch', '/ranking', '/dressup'].includes(active)
      : href === '/connect' ? ['/connect', '/douki', '/chat', '/ai'].includes(active)
      : href === '/me' ? active === '/me' || (active === '/u' && path === '/u/' + state.me.id)
      : active === href;
    return html`<a href="#${href}" class="${[cls, on ? 'on' : ''].filter(Boolean).join(' ')}">${icon(ic, 22)}<span>${label}</span></a>`;
  })}<div class="side-notice" id="side-notice"></div>`);
  // 運営からのお知らせ（パソコンは左メニューの下、スマホは上のベル）
  fillSideNotices(tabbar.querySelector('#side-notice'));
  const bell = document.getElementById('notice-bell');
  if (bell) fillBell(bell);
}

async function route() {
  syncOnline();   // いまオンラインの人数に入る／抜ける
  const path = location.hash.replace(/^#/, '') || '/';
  // 画面ごとの見た目の切り替え用（パソコンの広い画面で幅を変える）
  document.body.dataset.page = (path.split('/')[1] || 'home').split('?')[0] || 'home';
  try { current?.destroy?.(); } catch (e) { console.error(e); }
  current = null;

  let page; let params = [];
  // ポイントや利用停止の状態を最新にする
  if (state.session) { try { await loadMe(); } catch (e) { console.warn(e); } }
  if (!state.session) {
    page = path === '/terms' ? terms : login;
  } else if (state.me?.is_banned) {
    renderChrome(path);
    mount(app, html`<div class="card center"><h2>利用停止中</h2><p>このアカウントは管理者により利用が停止されています。</p><button class="btn ghost" id="lo">ログアウト</button></div>`);
    app.querySelector('#lo').onclick = () => sb.auth.signOut();
    return;
  } else if (!state.me?.nickname || !state.me?.terms_agreed_at) {
    page = path === '/terms' ? terms : onboarding;
  } else {
    for (const [re, mod] of routes) {
      const m = path.match(re);
      if (m) { page = mod; params = m.slice(1); break; }
    }
    if (!page) { go('/'); return; }
  }
  renderChrome(path);
  window.scrollTo(0, 0);
  current = page;
  if (page !== login && page !== onboarding && page !== terms) { loginBonus(); claimPendingInvite(); showGift(); }
  mount(app, html`<div class="loading">読み込み中…</div>`);
  try {
    await page.render(app, ...params);
  } catch (e) {
    showError(e);
    mount(app, html`<div class="card center"><p>読み込みに失敗しました。</p><a class="btn" href="#/">ホームへ</a></div>`);
  }
}

// ログインボーナス：その日はじめて開いたときに1回だけ受け取る
let bonusTried = '';
async function loginBonus() {
  const today = new Date().toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });
  if (bonusTried === today + state.me.id) return;
  bonusTried = today + state.me.id;
  try {
    const { data, error } = await sb.rpc('claim_login_bonus');
    if (error) throw error;
    if (!data?.claimed) return;
    const pct = Math.round(((Math.min(data.points, 30) - 10) / 20) * 100);   // 10pt → 30pt（上限）
    openSheet(html`
      <div class="center bonus">
        <div class="bonus-title">ログインボーナス</div>
        <div class="bonus-streak"><b>${data.streak}</b>日連続ログイン！</div>
        <div class="big-points">+${data.points}<small>pt</small></div>
        <div class="bonus-meter" aria-label="ログインボーナスの上がりぐあい"><span style="width:${pct}%"></span></div>
        <div class="bonus-meter-labels"><span>10pt</span><span>${data.points >= 30 ? 'MAX！' : '30pt（MAX）'}</span></div>
        <p class="muted small">${data.points >= 30 ? '最大の30ptです。毎日ログインすると、このまま30ptもらえます。' : html`明日もログインすると +${data.next}pt。連続でログインすると、30ptまで上がります。`}</p>
        <button class="btn big" id="bonusOk">受け取る</button>
      </div>`, (body, close) => { body.querySelector('#bonusOk').onclick = close; });
    await loadMe();
    renderChrome(location.hash.replace(/^#/, '') || '/');
    document.dispatchEvent(new CustomEvent('me-changed'));
  } catch (e) { console.warn(e); }
}

async function start() {
  // ログイン失敗（大学以外のアカウントなど）で戻ってきたとき
  const q = new URLSearchParams(location.search);
  if (q.get('error') || q.get('error_description')) {
    sessionStorage.setItem('login_error', q.get('error_description') || q.get('error'));
  }
  const { data } = await sb.auth.getSession();
  state.session = data.session;
  if (location.search) history.replaceState(null, '', location.pathname + location.hash);
  if (state.session) {
    await Promise.all([loadMe(), loadMasters()]).catch(showError);
  }
  sb.auth.onAuthStateChange((event, session) => {
    const changed = (session?.user?.id || null) !== (state.session?.user?.id || null);
    state.session = session;
    if (!changed) return;
    // この中で直接データベースを呼ぶと固まることがあるので、少し後で実行する
    setTimeout(async () => {
      if (session) await Promise.all([loadMe(), loadMasters()]).catch(showError);
      else state.me = null;
      route();
    }, 0);
  });
  window.addEventListener('hashchange', route);
  // 投稿などの名前・アイコンを押したら、ページを移動せずにプロフィールを出す（フレンド依頼もここから）
  document.addEventListener('click', (e) => {
    const a = e.target.closest('a.user-chip[href^="#/u/"]');
    if (!a || e.ctrlKey || e.metaKey || e.shiftKey || e.button !== 0) return;
    if (a.closest('.sheet')) return;   // ポップアップの中ではふつうに移動
    e.preventDefault();
    openProfileCard(a.getAttribute('href').slice(4));
  });
  document.addEventListener('me-changed', () => renderChrome(location.hash.replace(/^#/, '') || '/'));
  route();
}

start();
