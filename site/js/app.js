// 画面の切り替え（ルーター）とログインの確認
import { sb, state, loadMe, loadMasters, html, mount, icon, sunLogo, showError, go } from './lib.js';
import { APP_NAME } from './config.js';
import * as login from './pages/login.js';
import * as onboarding from './pages/onboarding.js';
import * as home from './pages/home.js';
import * as board from './pages/board.js';
import * as thread from './pages/thread.js';
import * as courses from './pages/courses.js';
import * as timetable from './pages/timetable.js';
import * as chat from './pages/chat.js';
import * as shop from './pages/shop.js';
import * as me from './pages/me.js';
import * as admin from './pages/admin.js';
import * as terms from './pages/terms.js';
import * as questions from './pages/questions.js';

const routes = [
  [/^\/?$/, home],
  [/^\/b\/(\d+)$/, board],
  [/^\/t\/(\d+)$/, thread],
  [/^\/courses$/, courses],
  [/^\/questions(?:\?.*)?$/, questions],
  [/^\/timetable$/, timetable],
  [/^\/chat(?:\/(\d+))?$/, chat],
  [/^\/shop$/, shop],
  [/^\/me$/, me],
  [/^\/admin$/, admin],
  [/^\/terms$/, terms],
];

const TABS = [
  ['/', 'home', 'ホーム'],
  ['/questions', 'search', '相談'],
  ['/timetable', 'table', '時間割'],
  ['/chat', 'chat', 'つながる'],
  ['/me', 'user', 'マイページ'],
];

let current = null;
const app = document.getElementById('app');

function renderChrome(path) {
  const loggedIn = !!(state.me && state.me.nickname && state.me.terms_agreed_at && !state.me.is_banned);
  mount(document.getElementById('topbar'), html`
    <a class="brand" href="#/">${sunLogo(28)}<span>${APP_NAME}</span></a>
    ${loggedIn ? html`<a class="points-chip" href="#/shop" title="ポイント">${icon('star', 16)}<span>${state.me.points}</span>pt</a>` : ''}`);
  const tabbar = document.getElementById('tabbar');
  if (!loggedIn) { tabbar.hidden = true; mount(tabbar, ''); return; }
  tabbar.hidden = false;
  const active = '/' + ((path.split('/')[1] || '').split('?')[0]);
  mount(tabbar, TABS.map(([href, ic, label]) => {
    const on = href === '/' ? ['/', '/b', '/t', '/courses'].includes(active) : active === href;
    return html`<a href="#${href}" class="${on ? 'on' : ''}">${icon(ic, 22)}<span>${label}</span></a>`;
  }));
}

async function route() {
  const path = location.hash.replace(/^#/, '') || '/';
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
  mount(app, html`<div class="loading">読み込み中…</div>`);
  try {
    await page.render(app, ...params);
  } catch (e) {
    showError(e);
    mount(app, html`<div class="card center"><p>読み込みに失敗しました。</p><a class="btn" href="#/">ホームへ</a></div>`);
  }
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
  document.addEventListener('me-changed', () => renderChrome(location.hash.replace(/^#/, '') || '/'));
  route();
}

start();
