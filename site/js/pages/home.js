// ホーム：Twitterのように投稿が並ぶ。
// 上のタブ（全体・学部・学科）と最近見た掲示板で、表示する掲示板を切り替える。
import { sb, state, html, mount, icon, go, myPostableBoards, allBoard, askSheet, showError, busy, toast, recentBoards, rememberBoard, pinnedBoards, togglePin } from '../lib.js';
import { boardDirectoryPath } from './boards.js';
import { renderTimeline, destroy as destroyTimeline } from './questions.js';
import { currentTerm } from './timetable.js';
import { startHomeTalk } from '../home-talk.js';

const CAMPUS_TOPIC = {
  question: '空きコマが1時間あったら、キャンパスの近くでどこに行く？',
  tag: '空きコマの過ごし方',
};

let current = null;    // いま表示している掲示板 { id, name }。null は「全体」
let tabs = [];         // [{ key, label, title, board }] 全体・学部・学科
let closeSheet = null;

export function destroy() {
  closeSheet?.();
  closeSheet = null;
  destroyTimeline();
}

// はじめての人への案内：今の学期の時間割がまだ空の人だけに出す
// 「あとで」を押したら7日間は出さない（ブラウザに覚えておくだけ）
const START_REST_MS = 7 * 86400000;
let startDone = '';   // もう時間割がある人は、同じ学期のあいだ調べ直さない
async function fillStart(box) {
  const now = currentTerm();
  const key = `${state.me.id}:${now.year}${now.term}`;
  const restKey = 'repezen-start-rest:' + key;
  if (startDone === key) return;
  try { if (Date.now() - Number(localStorage.getItem(restKey) || 0) < START_REST_MS) return; } catch { /* 何もしない */ }
  const [tt, syl] = await Promise.all([
    sb.from('timetable_entries').select('id', { count: 'exact', head: true }).eq('year', now.year).eq('term', now.term),
    state.me.faculty_id ? sb.rpc('syllabus_years', { p_faculty: state.me.faculty_id }) : { data: [] },
  ]);
  if (tt.error || !box.isConnected) return;
  if (tt.count) { startDone = key; return; }
  const hasSyllabus = !syl.error && (syl.data || []).length > 0;
  mount(box, html`
    <section class="home-start" aria-labelledby="home-start-title">
      <button class="home-start-close" type="button" aria-label="あとで" title="あとで">×</button>
      <h2 id="home-start-title">まずは${now.term}の時間割を作ろう</h2>
      <p>${hasSyllabus ? '公式シラバスから科目をさがして、自分のコマに入れるだけ。' : 'マスを押して、授業名を入れるだけ。'}自分しか見られません。</p>
      <div class="home-start-actions">
        <a class="btn" href="${hasSyllabus ? '#/syllabus' : '#/timetable'}">${icon('table', 18)} ${hasSyllabus ? '授業をさがす' : '時間割を作る'}</a>
        ${hasSyllabus ? html`<a class="linklike small" href="#/timetable">自分で入力する</a>` : ''}
      </div>
    </section>`);
  box.querySelector('.home-start-close').onclick = () => {
    try { localStorage.setItem(restKey, String(Date.now())); } catch { /* 何もしない */ }
    mount(box, '');
  };
}

function boardMenu() {
  return html`
    <a class="home-x-item home-x-directory" href="#/boards">${icon('note', 16)} 掲示板一覧</a>
    <form class="home-x-board-search" role="search" aria-label="掲示板検索" data-home-board-search>
      <input class="home-x-q" type="search" name="query" placeholder="キーワード"
        aria-label="掲示板をキーワードで検索" maxlength="100" enterkeyhint="search">
      <button class="btn ghost" type="submit" aria-label="掲示板を検索">${icon('search', 16)}</button>
    </form>
    <h3 class="home-x-h">最近見た掲示板</h3>
    <div class="home-x-list" data-home-recent></div>`;
}

export async function render(app) {
  current = null;
  // ほかの画面から「この掲示板を見せて」と頼まれていたら、その掲示板を表示する
  try {
    const pending = JSON.parse(sessionStorage.getItem('homeBoard') || 'null');
    sessionStorage.removeItem('homeBoard');
    if (pending?.id) current = { id: Number(pending.id), name: String(pending.name || '') };
  } catch { /* 何もしない */ }
  tabs = [{ key: 'all', label: '全体', title: '全体（日大生みんな）', board: null }];
  mount(app, html`
    <div class="home-x">
      <div class="home-x-main">
        <div class="home-x-top">
          <div class="home-x-current" data-home-current></div>
          <div class="home-x-tabs" role="tablist" aria-label="表示する掲示板" data-home-tabs></div>
          <a class="home-x-tool home-x-only-narrow" href="#/questions" aria-label="投稿を検索">${icon('search', 18)}</a>
          <details class="home-x-boards home-x-only-narrow" data-home-menu>
            <summary class="home-x-tool">掲示板</summary>
            <div class="home-x-panel">${boardMenu()}</div>
          </details>
        </div>
        <div data-home-start></div>
        <div data-home-talk></div>
        <section class="home-topic" aria-labelledby="campus-topic" data-home-topic ${current ? 'hidden' : ''}>
          <div>
            <h2 id="campus-topic">日大の話題</h2>
            <p>${CAMPUS_TOPIC.question}</p>
          </div>
          <div class="home-topic-actions">
            <a class="linklike small" href="#/questions?${new URLSearchParams({ q: CAMPUS_TOPIC.tag })}">みんなの回答</a>
            <button class="btn small ghost" type="button" data-topic-compose>この話題で投稿</button>
          </div>
        </section>
        <div id="home-stream"></div>
      </div>
      <aside class="home-x-side" aria-label="掲示板と検索">
        <a class="home-x-search" href="#/questions">${icon('search', 16)}<span>投稿を検索</span></a>
        <section class="home-x-card">${boardMenu()}</section>
      </aside>
      <button class="btn home-compose" id="home-compose" type="button" aria-label="投稿する">
        ${icon('plus', 26)}
      </button>
    </div>`);

  fillStart(app.querySelector('[data-home-start]')).catch((e) => console.warn(e));   // 出せなくてもホームはそのまま使える

  const compose = app.querySelector('#home-compose');
  const topicCompose = app.querySelector('[data-topic-compose]');
  const openComposer = (button, selectedBoard, draft) => busy(button, async () => {
    try {
      const board = selectedBoard || await allBoard();
      if (!button.isConnected || button.closest('[hidden]')) return;
      destroy();
      closeSheet = askSheet([board], board.id, undefined, { chooseCategory: false, draft });
    } catch (error) { showError(error); }
  });
  startHomeTalk(app.querySelector('[data-home-talk]'), (topic, button) => openComposer(button, null, { title: `【${topic}】`, body: '' }));
  compose.onclick = () => openComposer(compose, current);
  topicCompose.onclick = () => openComposer(topicCompose, null, {
    title: `【${CAMPUS_TOPIC.tag}】`, body: 'キャンパス：\nおすすめ：',
  });

  // タブ・最近見た掲示板を切り替える。
  const root = app.querySelector('.home-x');
  root.addEventListener('click', (e) => {
    const t = e.target.closest('[data-tab]');
    if (t) { const tab = tabs.find((x) => x.key === t.dataset.tab); if (tab) select(app, tab.board); return; }
    const pin = e.target.closest('[data-pin]');
    if (pin) {
      const r = togglePin({ id: pin.dataset.pin, name: pin.dataset.name });
      if (r === null) toast('ピン止めは5つまでです');
      drawSide(app);
      return;
    }
    const b = e.target.closest('[data-board]');
    if (b) {
      const board = { id: Number(b.dataset.board), name: b.dataset.name };
      rememberBoard(board);
      select(app, board);
    }
  });
  root.addEventListener('submit', (e) => {
    const form = e.target.closest('[data-home-board-search]');
    if (!form) return;
    e.preventDefault();
    go(boardDirectoryPath(form.elements.query.value));
  });

  drawTabs(app);
  drawSide(app);
  await Promise.all([showTimeline(app), loadTabs(app)]);
}

// 全体・学部・学科のタブ（自分の学部・学科だけ）
async function loadTabs(app) {
  try {
    const boards = await myPostableBoards();
    const fac = boards.find((b) => b.kind === 'faculty');
    const dep = boards.find((b) => b.kind === 'department');
    if (fac) tabs.push({ key: 'faculty', label: '学部', title: fac.name, board: { id: fac.id, name: fac.name } });
    if (dep) tabs.push({ key: 'department', label: '学科', title: dep.name, board: { id: dep.id, name: dep.name } });
  } catch (e) { console.warn(e); }
  if (!app.isConnected) return;
  drawTabs(app);
  drawSide(app);   // タブにある掲示板は履歴から外す
}

const tabIds = () => tabs.filter((t) => t.board).map((t) => t.board.id);

async function select(app, board) {
  current = board;
  const menu = app.querySelector('[data-home-menu]');
  if (menu) menu.open = false;
  window.scrollTo(0, 0);
  drawTabs(app);
  drawSide(app);
  await showTimeline(app);
}

function drawTabs(app) {
  const box = app.querySelector('[data-home-tabs]');
  if (!box) return;
  app.querySelector('[data-home-topic]').hidden = !!current;
  app.querySelector('[data-home-talk]').hidden = !!current;
  mount(box, tabs.map((t) => {
    const on = t.board ? current?.id === t.board.id : !current;
    return html`<button type="button" role="tab" class="home-x-tab ${on ? 'on' : ''}" aria-selected="${on}" title="${t.title}" data-tab="${t.key}">${t.label}</button>`;
  }));
  // タブ以外の掲示板（授業など）を見ているときは、左に名前を出す
  const other = current && !tabIds().includes(current.id);
  mount(app.querySelector('[data-home-current]'), other ? html`<b class="home-x-title" title="${current.name}">${current.name}</b>` : '');
}

async function showTimeline(app) {
  const stream = app.querySelector('#home-stream');
  // 切り替えるたびに新しい入れ物を使う（前の読み込みが後から上書きしないように）
  const box = document.createElement('div');
  stream.replaceChildren(box);
  await renderTimeline(box, '', current ? { boardId: current.id } : {});
}

function drawSide(app) {
  const hide = new Set(tabIds());
  const pins = pinnedBoards().filter((r) => !hide.has(r.id));
  const pinIds = new Set(pins.map((b) => b.id));
  const recent = [...pins, ...recentBoards().filter((r) => !hide.has(r.id) && !pinIds.has(r.id))];
  // 掲示板の名前と、ピン止めボタン（📌）を1行に
  const item = (b) => {
    const on = pinIds.has(b.id);
    return html`<div class="home-x-row ${on ? 'pinned' : ''}">
      <button type="button" class="home-x-item ${current?.id === b.id ? 'on' : ''}" data-board="${b.id}" data-name="${b.name}">${b.name}</button>
      <button type="button" class="home-x-pin ${on ? 'on' : ''}" data-pin="${b.id}" data-name="${b.name}" aria-pressed="${on ? 'true' : 'false'}" aria-label="${on ? 'ピン止めをはずす' : 'ピン止めする'}" title="${on ? 'ピン止めをはずす' : 'いちばん上にピン止め'}">📌</button>
    </div>`;
  };
  app.querySelectorAll('[data-home-recent]').forEach((box) => {
    mount(box, recent.length ? recent.map(item) : html`<p class="muted small home-x-empty">まだありません</p>`);
  });
}
