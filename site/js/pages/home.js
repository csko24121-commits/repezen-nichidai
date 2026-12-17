import { sb, state, html, mount, icon, avatarSVG, nameClass, getProfiles, timeAgo, facultyName, departmentName } from '../lib.js';
import { currentTerm } from './timetable.js';
import { missionCard } from './play.js';
import { diaryList } from './feed.js';

export async function render(app) {
  const me = state.me;
  const { year, term } = currentTerm();

  const [boardsRes, threadsRes, ttRes] = await Promise.all([
    sb.from('boards').select('id,kind,name,faculty_id,department_id,course_id')
      .or(`kind.eq.all,faculty_id.eq.${me.faculty_id}${me.department_id ? `,department_id.eq.${me.department_id}` : ''}`),
    sb.from('threads').select('id,title,body,board_id,author_id,reply_count,like_count,created_at,boards(name,kind)')
      .order('created_at', { ascending: false }).limit(15),
    sb.from('timetable_entries').select('course_id,course_name').eq('year', year).eq('term', term).not('course_id', 'is', null),
  ]);
  if (boardsRes.error) throw boardsRes.error;
  if (threadsRes.error) throw threadsRes.error;

  const boards = boardsRes.data;
  const allB = boards.find((b) => b.kind === 'all');
  const facB = boards.find((b) => b.kind === 'faculty');
  const depB = boards.find((b) => b.kind === 'department');

  const courseIds = [...new Set((ttRes.data || []).map((e) => e.course_id))];
  let courseBoards = [];
  if (courseIds.length) {
    const { data } = await sb.from('boards').select('id,name,course_id').in('course_id', courseIds);
    courseBoards = data || [];
  }

  const threads = threadsRes.data;
  const authors = await getProfiles(threads.map((t) => t.author_id));

  const boardCard = (b, label, sub, cls) => b ? html`
    <a class="board-card ${cls}" href="#/b/${b.id}"><span class="board-kind">${label}</span><b>${sub || b.name}</b></a>` : '';

  mount(app, html`
    <section class="greet card">
      ${avatarSVG(me.equipped, 56)}
      <div>
        <div class="muted small">おかえりなさい</div>
        <div class="greet-name ${nameClass(me)}">${me.nickname}</div>
        <div class="muted small">${facultyName(me.faculty_id)} ${departmentName(me.department_id)}</div>
      </div>
      <a class="btn small chat-cta" href="#/chat">${icon('chat', 16)} だれかと話す</a>
    </section>

    <div id="missions"></div>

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
      <p class="muted small hint">時間割に授業を登録すると、ここから授業の掲示板にすぐ行けます。<a href="#/timetable">時間割へ</a></p>`}

    <h3 class="section-title">新着スレッド</h3>
    <div class="list">
      ${threads.length ? threads.map((t) => html`
        <a class="thread-row" href="#/t/${t.id}">
          ${avatarSVG(authors[t.author_id]?.equipped, 36)}
          <div class="thread-main">
            <div class="thread-meta"><span class="tag">${t.boards?.name || ''}</span><span class="nick ${nameClass(authors[t.author_id])}">${authors[t.author_id]?.nickname}</span> · ${timeAgo(t.created_at)}</div>
            <div class="thread-title">${t.title}</div>
            <div class="thread-stats">${icon('reply', 14)} ${t.reply_count}　${icon('heart', 14)} ${t.like_count}</div>
          </div>
        </a>`) : html`<p class="muted center">まだ投稿がありません。最初のスレッドを立ててみよう！</p>`}
    </div>

    <h3 class="section-title">みんなのひとこと <a class="small" href="#/feed">もっと見る・つぶやく</a></h3>
    <div id="diaries"></div>`);
  await Promise.all([
    missionCard(app.querySelector('#missions'), { compact: true }).catch((e) => console.warn(e)),
    diaryList(app.querySelector('#diaries'), { limit: 3 }).catch((e) => console.warn(e)),
  ]);
}
