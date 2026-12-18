import { sb, state, html, mount, icon, avatarSVG, nameClass, getProfiles, CATEGORIES, THREAD_COLS, threadRow, askSheet, myPostableBoards } from '../lib.js';
import { currentTerm } from './timetable.js';
import { missionCard } from './play.js';
import { diaryList } from './feed.js';

export async function render(app) {
  const me = state.me;
  const { year, term } = currentTerm();

  const [boardsRes, waitingRes, newRes, waitCountRes, ttRes] = await Promise.all([
    sb.from('boards').select('id,kind,name,faculty_id,department_id')
      .or(`kind.eq.all,faculty_id.eq.${me.faculty_id}${me.department_id ? `,department_id.eq.${me.department_id}` : ''}`),
    sb.from('threads').select(THREAD_COLS).is('solved_at', null).eq('reply_count', 0)
      .order('created_at', { ascending: false }).limit(5),
    sb.from('threads').select(THREAD_COLS).order('created_at', { ascending: false }).limit(10),
    sb.from('threads').select('id', { count: 'exact', head: true }).is('solved_at', null).eq('reply_count', 0),
    sb.from('timetable_entries').select('course_id').eq('year', year).eq('term', term).not('course_id', 'is', null),
  ]);
  if (boardsRes.error) throw boardsRes.error;
  if (newRes.error) throw newRes.error;

  const boards = boardsRes.data;
  const allB = boards.find((b) => b.kind === 'all');
  const facB = boards.find((b) => b.kind === 'faculty');
  const depB = boards.find((b) => b.kind === 'department');

  const courseIds = [...new Set((ttRes.data || []).map((e) => e.course_id))];
  let courseBoards = [];
  if (courseIds.length) {
    const { data } = await sb.from('boards').select('id,name').in('course_id', courseIds);
    courseBoards = data || [];
  }

  const waiting = waitingRes.data || [];
  const latest = newRes.data || [];
  const waitCount = waitCountRes.count ?? waiting.length;
  const authors = await getProfiles([...waiting, ...latest].map((t) => t.author_id));

  const boardCard = (b, label, sub, cls) => b ? html`
    <a class="board-card ${cls}" href="#/b/${b.id}"><span class="board-kind">${label}</span><b>${sub || b.name}</b></a>` : '';

  mount(app, html`
    <section class="ask-hero">
      <div class="ask-hero-text">
        <div class="ask-hero-hi">${avatarSVG(me.equipped, 28)}<span class="nick ${nameClass(me)}">${me.nickname}</span> さん</div>
        <h2>日大生と、<br>なんでも話そう。</h2>
        <p>ただの雑談も、授業やテストの質問もOK。</p>
      </div>
      <button class="btn big ask-btn" id="ask">${icon('plus', 20)} 投稿する</button>
    </section>

    <div class="home-grid"><div class="home-main">
    <div class="chips cat-chips">
      ${CATEGORIES.map(([v, l]) => html`<a class="chip cat-${v}" href="#/questions?cat=${v}">${l}</a>`)}
    </div>

    <div class="section-head">
      <h3 class="section-title">返信を待ってる投稿 <span class="count-pill">${waitCount}</span></h3>
      <a class="small" href="#/questions?s=waiting">もっと見る</a>
    </div>
    <p class="muted small hint">ひとこと返してあげよう。質問でベスト返信に選ばれると <b>+10pt</b></p>
    <div class="list">
      ${waiting.length ? waiting.map((t) => threadRow(t, authors[t.author_id], { board: true })) : html`<p class="muted center small">いまは返信待ちの投稿はありません 🎉</p>`}
    </div>

    <div class="section-head">
      <h3 class="section-title">新着の投稿</h3>
      <a class="small" href="#/questions">すべて見る</a>
    </div>
    <div class="list">
      ${latest.length ? latest.map((t) => threadRow(t, authors[t.author_id], { board: true })) : html`<p class="muted center">まだ投稿がありません。最初のひとことを書いてみよう！</p>`}
    </div>

    </div><aside class="home-side">
    <div id="missions" class="home-missions"></div>

    <h3 class="section-title">掲示板</h3>
    <div class="board-grid">
      ${boardCard(allB, 'みんな', '全体掲示板', 'c-all')}
      ${boardCard(facB, '学部', facB?.name, 'c-fac')}
      ${boardCard(depB, '学科', depB?.name.replace(facB?.name || '', '').trim(), 'c-dep')}
      <a class="board-card c-search" href="#/courses"><span class="board-kind">授業</span><b>授業の掲示板をさがす</b></a>
    </div>
    ${courseBoards.length ? html`
      <h3 class="section-title">履修中の授業</h3>
      <div class="chips">${courseBoards.map((b) => html`<a class="chip" href="#/b/${b.id}">${b.name}</a>`)}</div>` : html`
      <p class="muted small hint">時間割に授業を登録すると、授業の掲示板にすぐ行けます。<a href="#/timetable">時間割へ</a></p>`}

    <a class="connect-card card" href="#/chat">
      <div class="connect-art">${avatarSVG(me.equipped, 44)}${avatarSVG({ avatar_color: 'col_sky', avatar_outfit: 'out_headphones' }, 44)}</div>
      <div>
        <b>日大生とつながる</b>
        <p class="muted small">掲示板では聞きにくいことは、知らない日大生と1対1でゆるく話そう。</p>
      </div>
      ${icon('chat', 22)}
    </a>

    <h3 class="section-title">みんなのひとこと <a class="small" href="#/feed">もっと見る・つぶやく</a></h3>
    <div id="diaries"></div>
    </aside></div>`);

  app.querySelector('#ask').onclick = async () => {
    const list = await myPostableBoards();
    askSheet(list, allB?.id);
  };
  await Promise.all([
    missionCard(app.querySelector('#missions'), { compact: true }).catch((e) => console.warn(e)),
    diaryList(app.querySelector('#diaries'), { limit: 3 }).catch((e) => console.warn(e)),
  ]);
}
