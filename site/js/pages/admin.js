import { removePostImage, postImageUrl } from '../post-images.js';
import { forgetNotices, prepareImage, uploadNoticeImage, removeNoticeImage, noticeImageUrl } from '../notices.js';
import { sb, state, html, mount, icon, showError, busy, toast, confirmBox, getProfiles, forgetProfile, timeAgo, loadMasters, multiline, userChip, openSheet, facultyName, departmentName, levelFromXp } from '../lib.js';

const TABS = [['reports', '通報'], ['feedback', '意見'], ['notices', 'お知らせ'], ['users', 'ユーザー'], ['masters', '学部・学科'], ['boards', '掲示板'], ['ng', 'NGワード']];
let tab = 'reports';

// 名前とアイコン。押すとその人のプロフィールが開く（退会した人は文字だけ）
// 見えるのは、ほかの利用者と同じ公開プロフィールだけ（メールアドレスなどは出さない）
const who = (p, fallback = '退会したユーザー') => (p?.id && p.nickname !== '退会したユーザー' ? userChip(p, { size: 28 }) : html`<b>${fallback}</b>`);

export async function render(app) {
  if (!state.me.is_admin) { mount(app, html`<div class="card center"><p>管理者だけが見られるページです。</p></div>`); return; }
  mount(app, html`
    <div class="page-head"><a class="back" href="#/me">${icon('back')}</a><h2>管理画面</h2></div>
    <div class="tabs-scroll">${TABS.map(([k, l]) => html`<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`)}</div>
    <div id="pane"></div>`);
  app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(app); }; });
  const pane = app.querySelector('#pane');
  cleanStorageTrash();   // 自動で消えた投稿の写真を、裏でまとめて消す
  await ({ reports, feedback, notices, users, masters, boards, ng })[tab](pane);
}

// ---------------------------------------------------------------------
async function reports(pane) {
  const { data: list, error } = await sb.from('reports').select('*').eq('status', 'open').order('created_at', { ascending: false }).limit(100);
  if (error) throw error;
  const ids = (t) => list.filter((r) => r.target_type === t).map((r) => r.target_id);
  const [th, rp, cm, dy, rn, tk] = await Promise.all([
    ids('thread').length ? sb.from('threads').select('id,title,body,author_id,board_id,image_path').in('id', ids('thread')) : { data: [] },
    ids('reply').length ? sb.from('replies').select('id,body,author_id,thread_id,image_path').in('id', ids('reply')) : { data: [] },
    ids('chat').length ? sb.from('chat_messages').select('*').in('session_id', ids('chat')).order('id').limit(1000) : { data: [] },
    ids('diary').length ? sb.from('diaries').select('id,body,author_id').in('id', ids('diary')) : { data: [] },
    ids('room_note').length ? sb.from('room_notes').select('id,body,author_id,owner_id').in('id', ids('room_note')) : { data: [] },
    ids('talk').length ? sb.from('talk_messages').select('id,body,sender_id,room_id').in('id', ids('talk')) : { data: [] },
  ]);
  const people = await getProfiles(list.flatMap((r) => [r.reported_user_id, r.reporter_id]));
  const content = (r) => {
    if (r.target_type === 'thread') {
      const t = (th.data || []).find((x) => x.id === r.target_id);
      return t ? html`<div class="quote"><b>${t.title}</b><br>${multiline(t.body)}${postImageUrl(t.image_path) ? html`<img class="post-photo" src="${postImageUrl(t.image_path)}" alt="通報された写真" loading="lazy">` : ''}</div><a class="small" href="#/t/${t.id}">スレッドを開く</a>` : html`<p class="muted small">削除済み</p>`;
    }
    if (r.target_type === 'diary' || r.target_type === 'room_note') {
      const t = ((r.target_type === 'diary' ? dy : rn).data || []).find((x) => x.id === r.target_id);
      return t ? html`<div class="quote">${multiline(t.body)}</div>${t.owner_id ? html`<a class="small" href="#/u/${t.owner_id}">ルームを開く</a>` : ''}` : html`<p class="muted small">削除済み</p>`;
    }
    if (r.target_type === 'talk') {
      const t = (tk.data || []).find((x) => x.id === r.target_id);
      return t ? html`<div class="quote">${multiline(t.body)}</div><span class="muted small">同期ルーム・グループのメッセージ</span>` : html`<p class="muted small">削除済み</p>`;
    }
    if (r.target_type === 'reply') {
      const t = (rp.data || []).find((x) => x.id === r.target_id);
      return t ? html`<div class="quote">${multiline(t.body)}${postImageUrl(t.image_path) ? html`<img class="post-photo" src="${postImageUrl(t.image_path)}" alt="通報された写真" loading="lazy">` : ''}</div><a class="small" href="#/t/${t.thread_id}">スレッドを開く</a>` : html`<p class="muted small">削除済み</p>`;
    }
    const msgs = (cm.data || []).filter((m) => m.session_id === r.target_id);
    return html`<div class="quote chatlog">${msgs.length ? msgs.map((m) => html`<div><b class="${m.sender_id === r.reported_user_id ? 'danger-text' : ''}">${people[m.sender_id]?.nickname || (m.sender_id === r.reported_user_id ? '通報された人' : '通報した人')}</b>：${m.body}</div>`) : html`<span class="muted">メッセージなし</span>`}</div>`;
  };
  const LABEL = { thread: 'スレッド', reply: '返信', chat: 'チャット', diary: 'ひとこと', room_note: '伝言板', talk: '同期ルーム' };
  const TABLE = { thread: 'threads', reply: 'replies', diary: 'diaries', room_note: 'room_notes', talk: 'talk_messages' };
  mount(pane, list.length ? list.map((r) => html`
    <div class="card report">
      <div class="report-head"><span class="tag">${LABEL[r.target_type]}</span><span class="muted small">${timeAgo(r.created_at)}</span></div>
      <div class="admin-who small"><span>通報された人：</span>${who(people[r.reported_user_id], r.reported_user_id ? '退会したユーザー' : '不明')}</div>
      <div class="small">理由：${r.reason || 'なし'}</div>
      ${content(r)}
      <div class="row wrap">
        <button class="btn small" data-resolve="${r.id}">対応済みにする</button>
        ${r.target_type !== 'chat' ? html`<button class="btn small ghost danger-text" data-delete="${r.target_type}:${r.target_id}:${r.id}">投稿を削除</button>` : ''}
        ${r.reported_user_id ? html`
          <button class="btn small ghost danger-text" data-ban="${r.reported_user_id}:chat">チャット停止</button>
          <button class="btn small ghost danger-text" data-ban="${r.reported_user_id}:all">利用停止</button>` : ''}
      </div>
    </div>`) : html`<p class="muted center">未対応の通報はありません 🎉</p>`);

  const resolve = async (id) => {
    const { error: e } = await sb.from('reports').update({ status: 'resolved' }).eq('id', id);
    if (e) throw e;
  };
  pane.querySelectorAll('[data-resolve]').forEach((b) => {
    b.onclick = () => busy(b, async () => { try { await resolve(Number(b.dataset.resolve)); reports(pane); } catch (e) { showError(e); } });
  });
  pane.querySelectorAll('[data-delete]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const [type, id, rid] = b.dataset.delete.split(':');
      if (!confirmBox('この投稿を削除しますか？')) return;
      const img = ['thread', 'reply'].includes(type) ? (await sb.from(TABLE[type]).select('image_path').eq('id', Number(id)).maybeSingle()).data?.image_path : null;
      const { error: e } = await sb.from(TABLE[type]).delete().eq('id', Number(id));
      if (e) return showError(e);
      if (img) await removePostImage(img);   // 写真も消す
      try { await resolve(Number(rid)); } catch (err) { showError(err); }
      toast('削除しました'); reports(pane);
    });
  });
  pane.querySelectorAll('[data-ban]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const [uid, scope] = b.dataset.ban.split(':');
      if (!confirmBox(scope === 'chat' ? 'この人のランダムチャットを停止しますか？' : 'この人のアカウントを利用停止にしますか？')) return;
      const { error: e } = await sb.rpc('admin_set_ban', { p_user: uid, p_banned: true, p_chat_only: scope === 'chat' });
      if (e) return showError(e);
      toast('停止しました');
    });
  });
}

// ---------------------------------------------------------------------
const USER_COLS = 'id,nickname,faculty_id,department_id,grade,show_department,show_grade,equipped,xp,points,bio,is_admin,is_banned,chat_banned,terms_agreed_at,created_at,login_streak,last_login_day';
const USER_PAGE = 50;
let userFilter = 'all';
const isDone = (u) => !!(u.nickname && u.terms_agreed_at);
const userName = (u) => u.nickname || '（登録途中の人）';
const dateTime = (iso) => (iso ? new Date(iso).toLocaleString('ja-JP', { timeZone: 'Asia/Tokyo', year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : 'まだ');
// いまオンラインか（最後に開いていた時刻が3分以内）
const isOnline = (sec) => typeof sec === 'number' && sec <= 180;
function seenText(sec) {
  if (typeof sec !== 'number') return '記録なし';
  if (isOnline(sec)) return '🟢 オンライン';
  if (sec < 3600) return `${Math.floor(sec / 60)}分前`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}時間前`;
  return `${Math.floor(sec / 86400)}日前`;
}
async function presenceOf(ids) {
  if (ids && !ids.length) return new Map();
  const { data, error } = await sb.rpc('admin_presence', ids ? { p_ids: ids } : {});
  if (error) throw error;
  return new Map((data || []).map((x) => [x.user_id, x.seconds_ago]));
}
let seenTimer = null;
const userTags = (u) => html`${u.is_admin ? html`<span class="tag">管理者</span>` : ''}${isDone(u) ? '' : html`<span class="tag">登録途中</span>`}${u.is_banned ? html`<span class="tag danger-text">利用停止中</span>` : ''}${u.chat_banned ? html`<span class="tag danger-text">チャット停止中</span>` : ''}`;

// 登録した人の一覧（新しい順）。押すとくわしい内容が開く
async function users(pane) {
  if (!state.faculties.length) await loadMasters();
  mount(pane, html`
    <div class="search-box">${icon('search', 18)}<input id="uq" placeholder="ニックネームで検索"></div>
    <div class="tabs-scroll">${[['all', '全員'], ['online', 'オンライン'], ['doing', '登録途中'], ['stopped', '停止中']].map(([k, l]) => html`<button type="button" data-uf="${k}" class="${k === userFilter ? 'on' : ''}">${l}</button>`)}</div>
    <p class="user-online" id="uonline"></p>
    <p class="muted small" id="ucount"></p>
    <div id="ulist" class="list"></div>
    <button class="btn ghost" id="umore" type="button" hidden>もっと見る</button>`);
  const listEl = pane.querySelector('#ulist');
  const more = pane.querySelector('#umore');
  let list = []; let seq = 0; let seen = new Map();
  const paintSeen = () => listEl.querySelectorAll('[data-seen]').forEach((el) => {
    const sec = seen.get(el.dataset.seen);
    el.textContent = seenText(sec); el.classList.toggle('on', isOnline(sec));
  });
  const onlineLine = async () => { const n = (await presenceOf()).size; if (listEl.isConnected) pane.querySelector('#uonline').textContent = `🟢 いまオンライン ${n}人`; };
  const load = async (reset) => {
    const my = ++seq;
    const from = reset ? 0 : list.length;
    const q = pane.querySelector('#uq').value.trim().replace(/[%_,()]/g, '');
    let req = sb.from('profiles').select(USER_COLS, { count: 'exact' }).order('created_at', { ascending: false }).order('id').range(from, from + USER_PAGE - 1);
    if (userFilter === 'online') {
      const ids = [...(await presenceOf()).keys()];
      if (my !== seq || !listEl.isConnected) return;
      req = req.in('id', ids);
    }
    if (userFilter === 'doing') req = req.or('nickname.is.null,terms_agreed_at.is.null');
    if (userFilter === 'stopped') req = req.or('is_banned.eq.true,chat_banned.eq.true');
    if (q) req = req.ilike('nickname', `%${q}%`);
    const { data, error, count } = await req;
    if (my !== seq || !listEl.isConnected) return;   // あとから検索し直したときは、古い結果を使わない
    if (error) { showError(error); return; }
    list = reset ? data : [...list, ...data];
    try { seen = await presenceOf(list.map((u) => u.id)); } catch (e) { console.warn(e); seen = new Map(); }
    if (my !== seq || !listEl.isConnected) return;
    pane.querySelector('#ucount').textContent = `${count ?? list.length}人（新しい順）。押すとくわしく見られます。`;
    mount(listEl, list.length ? list.map((u) => html`
      <button type="button" class="card user-row" data-detail="${u.id}">
        ${userChip({ ...u, nickname: userName(u), faculty_name: facultyName(u.faculty_id), department_name: '', grade: null }, { size: 40, sub: true, link: false })}
        <span class="user-row-side">${userTags(u)}<span class="user-seen" data-seen="${u.id}"></span><span class="muted small">登録 ${timeAgo(u.created_at)}</span></span>
      </button>`) : html`<p class="muted center">あてはまる人はいません。</p>`);
    paintSeen();
    more.hidden = list.length >= (count ?? 0);
    listEl.querySelectorAll('[data-detail]').forEach((b) => { b.onclick = () => userDetail(list.find((u) => u.id === b.dataset.detail), () => load(true), seen.get(b.dataset.detail)); });
  };
  pane.querySelectorAll('[data-uf]').forEach((b) => {
    b.onclick = () => {
      userFilter = b.dataset.uf;
      pane.querySelectorAll('[data-uf]').forEach((x) => x.classList.toggle('on', x === b));
      load(true).catch(showError);
    };
  });
  more.onclick = () => busy(more, () => load(false)).catch(showError);
  let t;
  pane.querySelector('#uq').oninput = () => { clearTimeout(t); t = setTimeout(() => load(true).catch(showError), 300); };
  // 開いているあいだ、30秒ごとにオンラインの表示だけ新しくする
  clearInterval(seenTimer);
  seenTimer = setInterval(async () => {
    if (!listEl.isConnected) { clearInterval(seenTimer); return; }
    if (document.hidden) return;
    try { const s = await presenceOf(list.map((u) => u.id)); seen = s; paintSeen(); await onlineLine(); } catch (e) { console.warn(e); }
  }, 30000);
  await Promise.all([load(true), onlineLine().catch((e) => console.warn(e))]);
}

// 1人分のくわしい内容
// 利用規約に合わせて、メールアドレス・時間割・チャットは出さない。学科と学年は本人が「見せる」を選んだときだけ
function userDetail(u, onChange, sec) {
  const hidden = '非公開（本人の設定）';
  const rows = [
    ['状態', isDone(u) ? '登録ずみ' : '登録途中（ニックネームなどがまだ）'],
    ['オンライン', isOnline(sec) ? '🟢 いまオンライン' : typeof sec === 'number' ? `最後に開いたのは${seenText(sec)}` : '記録なし'],
    ['登録した日時', dateTime(u.created_at)],
    ['規約に同意', dateTime(u.terms_agreed_at)],
    ['最後のログイン', u.last_login_day ? `${u.last_login_day.replaceAll('-', '/')}（${u.login_streak || 0}日連続）` : 'まだ'],
    ['学部', facultyName(u.faculty_id) || '未設定'],
    ['学科', !u.department_id ? '未設定' : u.show_department ? departmentName(u.department_id) : hidden],
    ['学年', !u.grade ? '未設定' : u.show_grade ? `${u.grade}年` : hidden],
    ['レベル', `Lv.${levelFromXp(u.xp)}`],
    ['ポイント', `${u.points}pt`],
  ];
  openSheet(html`
    <div class="user-detail">
      <div class="user-detail-head">${userChip({ ...u, nickname: userName(u) }, { size: 56, link: false })}${userTags(u)}</div>
      ${u.bio ? html`<p class="profile-bio">${u.bio}</p>` : ''}
      <dl class="user-facts">${rows.map(([k, v]) => html`<div><dt>${k}</dt><dd>${v}</dd></div>`)}<div><dt>今ある投稿</dt><dd data-n="threads">…</dd></div><div><dt>今ある返信</dt><dd data-n="replies">…</dd></div><div><dt>通報された回数</dt><dd data-n="reports">…</dd></div></dl>
      <div data-posts></div>
      ${isDone(u) ? html`<a class="btn ghost" href="#/u/${u.id}" data-close>プロフィールを開く</a>` : ''}
      ${u.id === state.me.id ? '' : html`<div class="row wrap">
        <button type="button" class="btn small ghost ${u.chat_banned ? '' : 'danger-text'}" data-scope="chat">${u.chat_banned ? 'チャット停止を解除' : 'チャット停止'}</button>
        <button type="button" class="btn small ghost ${u.is_banned ? '' : 'danger-text'}" data-scope="all">${u.is_banned ? '利用停止を解除' : '利用停止'}</button>
      </div>`}
    </div>`, (body, close) => {
    body.querySelector('[data-close]')?.addEventListener('click', () => close());
    body.querySelectorAll('[data-scope]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const chat = b.dataset.scope === 'chat';
        const to = !(chat ? u.chat_banned : u.is_banned);
        if (!confirmBox(`${userName(u)} さんの${chat ? 'ランダムチャット' : 'アカウント'}を${to ? '停止' : '停止解除'}しますか？`)) return;
        const { error } = await sb.rpc('admin_set_ban', { p_user: u.id, p_banned: to, p_chat_only: chat });
        if (error) { showError(error); return; }
        forgetProfile(u.id); toast('変更しました'); close(); await onChange();
      }).catch(showError);
    });
    const count = async (table, col) => {
      const { count: n, error } = await sb.from(table).select('id', { count: 'exact', head: true }).eq(col, u.id);
      const el = body.querySelector(`[data-n="${table}"]`);
      if (el) el.textContent = error ? '確認できません' : `${n ?? 0}件`;
    };
    const posts = async () => {
      const { data, error } = await sb.from('threads').select('id,title,created_at').eq('author_id', u.id).order('created_at', { ascending: false }).limit(5);
      if (error || !data.length) return;
      mount(body.querySelector('[data-posts]'), html`<b class="small">最近の投稿</b>${data.map((x) => html`<a class="user-post" href="#/t/${x.id}"><span>${x.title}</span><span class="muted small">${timeAgo(x.created_at)}</span></a>`)}`);
      body.querySelectorAll('.user-post').forEach((x) => { x.addEventListener('click', () => close()); });
    };
    Promise.all([count('threads', 'author_id'), count('replies', 'author_id'), count('reports', 'reported_user_id'), posts()]).catch(showError);
  });
}

// ---------------------------------------------------------------------
async function masters(pane) {
  await loadMasters();
  mount(pane, html`
    <form class="card stack" id="addDept">
      <h3>学科を追加</h3>
      <label class="field"><span>学部</span><select name="faculty">${state.faculties.map((f) => html`<option value="${f.id}">${f.name}</option>`)}</select></label>
      <label class="field"><span>学科名</span><input name="name" maxlength="40" required placeholder="例：商業学科"></label>
      <button class="btn" type="submit">追加（学科の掲示板も自動で作られます）</button>
    </form>
    ${state.faculties.map((f) => html`
      <div class="card">
        <b>${f.name}</b>
        <div class="chips">
          ${state.departments.filter((d) => d.faculty_id === f.id).map((d) => html`<span class="chip">${d.name} <button class="chip-x" data-deldept="${d.id}" data-name="${d.name}" title="削除">×</button></span>`)}
        </div>
      </div>`)}
    <form class="card stack" id="addFac">
      <h3>学部を追加</h3>
      <label class="field"><span>学部名</span><input name="name" maxlength="40" required></label>
      <button class="btn ghost" type="submit">追加</button>
    </form>`);
  const ad = pane.querySelector('#addDept');
  ad.onsubmit = async (e) => {
    e.preventDefault();
    await busy(ad.querySelector('button'), async () => {
      const { error } = await sb.from('departments').insert({ faculty_id: Number(ad.elements.faculty.value), name: ad.elements.name.value.trim() });
      if (error) return showError(error);
      toast('追加しました'); masters(pane);
    });
  };
  const af = pane.querySelector('#addFac');
  af.onsubmit = async (e) => {
    e.preventDefault();
    await busy(af.querySelector('button'), async () => {
      const { error } = await sb.from('faculties').insert({ name: af.elements.name.value.trim(), sort: 100 });
      if (error) return showError(error);
      toast('追加しました'); masters(pane);
    });
  };
  pane.querySelectorAll('[data-deldept]').forEach((b) => {
    b.onclick = async () => {
      if (!confirmBox(`「${b.dataset.name}」を削除しますか？\nこの学科の掲示板と投稿もすべて消えます。`)) return;
      const { error } = await sb.from('departments').delete().eq('id', Number(b.dataset.deldept));
      if (error) return showError(error);
      toast('削除しました'); masters(pane);
    };
  });
}

// ---------------------------------------------------------------------
async function boards(pane) {
  const { data, error } = await sb.from('boards').select('id,kind,name,read_scope').in('kind', ['faculty', 'department']).order('kind').order('id');
  if (error) throw error;
  mount(pane, html`
    <p class="muted small">学部の掲示板は所属する学生が読めます。学科の掲示板は、ここで公開範囲を設定できます。</p>
    <div class="list">
      ${data.map((b) => html`
        <div class="friend-row"><span>${b.name}</span>
          ${b.kind === 'faculty' ? html`<span class="muted small">学部の所属者のみ</span>` : html`<select data-scope="${b.id}">
            <option value="everyone" ${b.read_scope === 'everyone' ? 'selected' : ''}>だれでも読める</option>
            <option value="members" ${b.read_scope === 'members' ? 'selected' : ''}>所属者のみ</option>
          </select>`}</div>`)}
    </div>`);
  pane.querySelectorAll('[data-scope]').forEach((s) => {
    s.onchange = async () => {
      const { error: e } = await sb.from('boards').update({ read_scope: s.value }).eq('id', Number(s.dataset.scope));
      if (e) return showError(e);
      toast('変更しました');
    };
  });
}

// ---------------------------------------------------------------------
async function ng(pane) {
  const { data, error } = await sb.from('ng_words').select('word').order('word');
  if (error) throw error;
  mount(pane, html`
    <p class="muted small">掲示板・チャット・ニックネームで使えなくする言葉です。電話番号・メール・SNSのIDはチャットで自動的にブロックされます。</p>
    <form class="row" id="ngf"><input name="word" maxlength="30" required placeholder="追加する言葉"><button class="btn small" type="submit">追加</button></form>
    <div class="chips">${data.map((w) => html`<span class="chip">${w.word} <button class="chip-x" data-word="${w.word}">×</button></span>`)}</div>`);
  const f = pane.querySelector('#ngf');
  f.onsubmit = async (e) => {
    e.preventDefault();
    const { error: e2 } = await sb.from('ng_words').insert({ word: f.elements.word.value.trim() });
    if (e2) return showError(e2);
    ng(pane);
  };
  pane.querySelectorAll('[data-word]').forEach((b) => {
    b.onclick = async () => {
      const { error: e3 } = await sb.from('ng_words').delete().eq('word', b.dataset.word);
      if (e3) return showError(e3);
      ng(pane);
    };
  });
}

// ---------------------------------------------------------------------
// 運営からのお知らせ（書く・固定・消す）
async function notices(pane) {
  const { data, error } = await sb.from('announcements').select('*').order('pinned', { ascending: false }).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  mount(pane, html`
    <form class="card stack" id="nf">
      <b>お知らせを書く</b>
      <label class="field"><span>件名（60文字まで）</span><input name="title" maxlength="60" required placeholder="例：メンテナンスのお知らせ"></label>
      <label class="field"><span>本文（1000文字まで）</span><textarea name="body" rows="5" maxlength="1000" required></textarea></label>
      <label class="field"><span>写真（1枚・なくてもOK）</span><input type="file" name="photo" accept="image/*"></label>
      <div class="notice-photo-preview" id="nf-preview" hidden><img alt="選んだ写真"><button type="button" class="btn small ghost" id="nf-clear">写真をはずす</button></div>
      <p class="muted small">写真は自動で小さくしてから保存します。人の顔や学籍番号など、個人がわかるものは写さないでください。</p>
      <label class="row small"><input type="checkbox" name="pinned"> いちばん上に固定する</label>
      <button class="btn" type="submit">お知らせを出す</button>
      <p class="muted small">出したお知らせは、ログインしている全員に見えます（パソコンは左メニューの下、スマホは上のベル）。</p>
    </form>
    <h3 class="section-title">出したお知らせ</h3>
    <div class="list">
      ${data.length ? data.map((n) => html`
        <div class="card notice-admin">
          <div class="row" style="justify-content:space-between"><b>${n.pinned ? '📌 ' : ''}${n.title}</b><span class="muted small">${timeAgo(n.created_at)}</span></div>
          ${noticeImageUrl(n.image_path) ? html`<img class="notice-photo" src="${noticeImageUrl(n.image_path)}" alt="" loading="lazy">` : ''}
          <div class="small">${multiline(n.body)}</div>
          <div class="row">
            <button class="btn small ghost" data-pin="${n.id}" data-on="${n.pinned ? '1' : ''}">${n.pinned ? '固定をやめる' : '固定する'}</button>
            <button class="btn small ghost" data-del="${n.id}" data-img="${n.image_path || ''}">消す</button>
          </div>
        </div>`) : html`<p class="muted small">まだありません。</p>`}
    </div>`);
  const f = pane.querySelector('#nf');
  const preview = pane.querySelector('#nf-preview');
  let prepared = null;
  f.elements.photo.onchange = async () => {
    const file = f.elements.photo.files[0];
    prepared = null; preview.hidden = true;
    if (!file) return;
    try { prepared = await prepareImage(file); } catch (err) { f.elements.photo.value = ''; return showError(err); }
    preview.querySelector('img').src = URL.createObjectURL(prepared.blob); preview.hidden = false;
  };
  pane.querySelector('#nf-clear').onclick = () => { prepared = null; f.elements.photo.value = ''; preview.hidden = true; };
  f.onsubmit = (e) => {
    e.preventDefault();
    return busy(f.querySelector('[type=submit]'), async () => {
      let image_path = null;
      if (prepared) { try { image_path = await uploadNoticeImage(prepared); } catch (err) { return showError(err); } }
      const { error: e2 } = await sb.from('announcements').insert({ title: f.elements.title.value.trim(), body: f.elements.body.value.trim(), pinned: f.elements.pinned.checked, image_path });
      if (e2) { await removeNoticeImage(image_path); return showError(e2); }
      forgetNotices(); toast('お知らせを出しました'); await notices(pane);
    });
  };
  pane.querySelectorAll('[data-pin]').forEach((b) => { b.onclick = () => busy(b, async () => {
    const { error: e3 } = await sb.from('announcements').update({ pinned: !b.dataset.on }).eq('id', Number(b.dataset.pin));
    if (e3) return showError(e3);
    forgetNotices(); await notices(pane);
  }); });
  pane.querySelectorAll('[data-del]').forEach((b) => { b.onclick = () => busy(b, async () => {
    if (!confirmBox('このお知らせを消しますか？（元に戻せません）')) return;
    const { error: e4 } = await sb.from('announcements').delete().eq('id', Number(b.dataset.del));
    if (e4) return showError(e4);
    await removeNoticeImage(b.dataset.img);
    forgetNotices(); toast('消しました'); await notices(pane);
  }); });
}

// ---------------------------------------------------------------------
// 運営への意見（マイページから届いたもの）
const FB_LABEL = { new: '未読', read: '読んだ', done: '対応ずみ' };
let fbFilter = 'open';
async function feedback(pane) {
  let q = sb.from('feedback').select('*').order('created_at', { ascending: false }).limit(100);
  if (fbFilter === 'open') q = q.neq('status', 'done');
  const { data, error } = await q;
  if (error) throw error;
  const people = await getProfiles((data || []).map((f) => f.user_id));
  mount(pane, html`
    <div class="card">
      <div class="row"><h3>届いた意見</h3>
        <div class="seg small">
          <button class="${fbFilter === 'open' ? 'on' : ''}" data-fbf="open">まだ</button>
          <button class="${fbFilter === 'all' ? 'on' : ''}" data-fbf="all">すべて</button>
        </div>
      </div>
      <p class="muted small">「運営より」に書いた返事は、送った本人のマイページに表示されます。</p>
      ${(data || []).length ? data.map((f) => html`
        <div class="admin-fb" data-id="${f.id}">
          <div class="feedback-meta"><span class="feedback-status s-${f.status}">${FB_LABEL[f.status]}</span>
            <span class="small"><b>${f.category}</b>・${timeAgo(f.created_at)}</span></div>
          <div class="admin-who small">${who(people[f.user_id])}</div>
          <div class="quote">${multiline(f.body)}</div>
          <textarea class="fb-note" rows="2" maxlength="500" placeholder="運営より（返事。空でもOK）">${f.admin_note || ''}</textarea>
          <div class="row">
            <button class="btn small ghost" data-st="read" type="button">読んだ</button>
            <button class="btn small" data-st="done" type="button">対応ずみ</button>
            ${f.status !== 'new' ? html`<button class="btn small ghost" data-st="new" type="button">未読に戻す</button>` : ''}
          </div>
        </div>`) : html`<p class="muted small">${fbFilter === 'open' ? '未対応の意見はありません。' : 'まだ意見は届いていません。'}</p>`}
    </div>`);
  pane.querySelectorAll('[data-fbf]').forEach((b) => { b.onclick = () => { fbFilter = b.dataset.fbf; feedback(pane).catch(showError); }; });
  pane.querySelectorAll('.admin-fb [data-st]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const box = b.closest('.admin-fb');
      const { error } = await sb.rpc('admin_update_feedback', { p_id: Number(box.dataset.id), p_status: b.dataset.st, p_note: box.querySelector('.fb-note').value });
      if (error) throw error;
      toast('更新しました');
      await feedback(pane);
    }).catch(showError);
  });
}

// ---------------------------------------------------------------------
// 自動で消えた投稿の写真を消す（データベースからは直接消せないため、管理者が開いたときに裏で実行）
let trashRunning = false;
async function cleanStorageTrash() {
  if (trashRunning) return;
  trashRunning = true;
  try {
    const { data, error } = await sb.from('storage_trash').select('id,bucket,path').order('id').limit(200);
    if (error || !data?.length) return;
    const byBucket = new Map();
    for (const t of data) { if (!byBucket.has(t.bucket)) byBucket.set(t.bucket, []); byBucket.get(t.bucket).push(t); }
    const done = [];
    for (const [bucket, rows] of byBucket) {
      const { error: e } = await sb.storage.from(bucket).remove(rows.map((r) => r.path));
      if (!e) done.push(...rows.map((r) => r.id));
    }
    if (done.length) await sb.rpc('admin_clear_storage_trash', { p_ids: done });
  } catch (e) { console.warn(e); } finally { trashRunning = false; }
}
