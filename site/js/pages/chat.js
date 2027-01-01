import { sb, state, html, mount, icon, mascotCut, userChip, textClass, getProfiles, forgetProfile, showError, busy, refreshPoints, reportDialog, confirmBox, loadMe, toast, go, timeAgo } from '../lib.js';
import { onlineCount, onOnline } from '../online.js';

let mode = 'any';
let timers = [];
let channel = null;
let waiting = false;
let joiningMatch;
let leavingMatch = Promise.resolve();
let autoStart = false;
let viewVersion = 0;
let lobbyPresence = null;
let lobbyLeaving = Promise.resolve();
let waitingCount;
let waitingUntil = 0;
let presenceExpiry;
let lobbyKey;

function browserPresenceKey() {
  if (lobbyKey) return lobbyKey;
  const storageKey = 'repezen-random-chat-presence';
  try {
    lobbyKey = localStorage.getItem(storageKey);
    if (lobbyKey) return lobbyKey;
    lobbyKey = crypto.randomUUID();
    localStorage.setItem(storageKey, lobbyKey);
  } catch {
    lobbyKey ||= crypto.randomUUID();
  }
  return lobbyKey;
}

function waitingBadge() {
  const known = typeof waitingCount === 'number';
  const online = onlineCount();
  const label = (typeof online === 'number' ? `いまオンライン ${online}人（自分をふくむ）・` : '')
    + (known ? `待機中 ${waitingCount}人（自分を除く）` : waitingCount === null ? '待機人数を取得できません' : '待機人数を確認中');
  return html`<span role="img" aria-label="${label}" title="${label}"><span class="lobby-online">${typeof online === 'number' ? '🟢' : '⚪'} オンライン ${typeof online === 'number' ? `${online}人` : '—'}</span><span class="lobby-sep">・</span><span>待機中 ${known ? `${waitingCount}人` : '—'}</span></span>`;
}
let offOnline = null;

// AIのペゼと話す画面への入口（相手がいないときのため）
// いまは準備中なので出さない。AIの鍵を入れたら true にする（docs/AIチャットの設定.md）
const SHOW_AI = false;
const AI_ENTRY = !SHOW_AI ? '' : html`
  <a class="ai-entry" href="#/ai">
    <img src="img/peze-gacha/peace.webp" alt="" width="44" height="68">
    <span><b>ペゼとおしゃべり <i class="ai-tag">AI</i></b><small>相手がいないときも、すぐ返事がきます</small></span>
  </a>`;

const lobbyCount = () => html`<span class="badge-solved" data-lobby-count role="status">${waitingBadge()}</span>`;

async function publishWaiting(presence = lobbyPresence) {
  if (!presence) return;
  try {
    await presence.track({ waiting_until: waitingUntil });
  } catch (error) {
    console.warn(error);
  }
}

function stopWaiting() {
  waiting = false;
  if (!waitingUntil) return;
  waitingUntil = 0;
  void publishWaiting();
}

function leaveQueue() {
  stopWaiting();
  leavingMatch = Promise.resolve(joiningMatch).catch(() => {})
    .then(() => sb.rpc('leave_match')).catch(console.warn);
  return leavingMatch;
}

function confirmWaiting() {
  const now = Date.now();
  if (waitingUntil - now > 20_000) return;
  // The server stops considering a queue entry after 30 seconds.
  waitingUntil = now + 30_000;
  void publishWaiting();
}

async function startLobbyPresence(app, version) {
  await lobbyLeaving;
  if (version !== viewVersion || lobbyPresence) return;
  const key = browserPresenceKey();
  const presence = sb.channel('random-chat-lobby:' + location.hostname, { config: { presence: { key } } });
  lobbyPresence = presence;
  const update = (count) => {
    if (lobbyPresence !== presence || version !== viewVersion || waitingCount === count) return;
    waitingCount = count;
    const status = app.querySelector('[data-lobby-count]');
    if (status) mount(status, waitingBadge());
  };
  const syncWaitingCount = () => {
    if (lobbyPresence !== presence || version !== viewVersion) return;
    clearTimeout(presenceExpiry);
    const browsers = presence.presenceState();
    const now = Date.now();
    let count = 0;
    let nextExpiry = Infinity;
    for (const [browserKey, sessions] of Object.entries(browsers)) {
      if (browserKey === key) continue;
      const until = Math.max(0, ...sessions.map((session) => Number(session.waiting_until) || 0));
      if (!Number.isFinite(until) || until <= now) continue;
      count++;
      nextExpiry = Math.min(nextExpiry, until, now + 30_000);
    }
    update(count);
    if (Number.isFinite(nextExpiry)) {
      presenceExpiry = setTimeout(syncWaitingCount, nextExpiry - now + 1);
    }
  };
  presence.on('presence', { event: 'sync' }, syncWaitingCount).subscribe((status) => {
    if (lobbyPresence !== presence) return;
    if (status === 'SUBSCRIBED') {
      void publishWaiting(presence);
    } else if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(status)) {
      clearTimeout(presenceExpiry);
      update(null);
    }
  });
}

function clearAll() {
  timers.forEach((t) => clearTimeout(t));
  timers = [];
  if (channel) { sb.removeChannel(channel); channel = null; }
}

export function destroy() {
  viewVersion++;
  offOnline?.(); offOnline = null;
  clearTimeout(presenceExpiry);
  if (lobbyPresence) {
    const presence = lobbyPresence;
    lobbyPresence = null;
    lobbyLeaving = Promise.resolve().then(() => sb.removeChannel(presence)).catch(console.warn);
  }
  waitingCount = undefined;
  clearAll();
  if (waiting) void leaveQueue();
}

export async function render(app, sessionId) {
  offOnline?.();
  offOnline = onOnline(() => app.querySelectorAll('[data-lobby-count]').forEach((el) => mount(el, waitingBadge())));
  clearAll();
  const version = ++viewVersion;
  if (sessionId) return showSession(app, Number(sessionId));
  const me = state.me;
  const { data: active } = await sb.from('chat_sessions').select('id').eq('kind', 'random').eq('status', 'active')
    .or(`user_a.eq.${me.id},user_b.eq.${me.id}`).limit(1);
  if (version !== viewVersion || state.me?.id !== me.id) return;
  if (active?.length) return go('/chat/' + active[0].id);
  if (!me.chat_banned) startLobbyPresence(app, version).catch(console.warn);
  if (autoStart && state.me.chat_terms_agreed_at && !state.me.chat_banned) { autoStart = false; return waitForMatch(app); }
  return lobby(app);
}

// ---------------------------------------------------------------------
// 入口
// ---------------------------------------------------------------------
async function lobby(app) {
  const version = viewVersion;
  const me = state.me;
  if (me.chat_banned) {
    mount(app, html`<div class="card center"><h2>ランダムチャットは利用停止中です</h2><p class="muted">通報が一定数あったため、チャット機能が停止されています。心当たりがない場合は運営に問い合わせてください。</p></div>`);
    return;
  }
  if (!me.chat_terms_agreed_at) {
    mount(app, html`
      ${AI_ENTRY}
      <div class="card">
        <div class="page-head"><h2>ランダムチャットのルール</h2> ${lobbyCount()}</div>
        <ul class="rules">
          <li><b>個人情報は送らない</b>：本名・学籍番号・電話番号・LINEやSNSのIDは送れません（自動でブロックされます）</li>
          <li><b>いやなことをしない</b>：悪口・しつこい誘い・性的な話は禁止です</li>
          <li><b>困ったらすぐ通報・ブロック</b>：通報が3人から集まると、その人はチャットを使えなくなります</li>
          <li><b>会話は30日で自動削除</b>：通報されたチャットだけ、運営が内容を確認することがあります</li>
          <li><b>学外で会う約束は慎重に</b>：相手が誰か分からないことを忘れずに</li>
        </ul>
        <button class="btn big" id="agree">ルールを守って使う</button>
      </div>`);
    app.querySelector('#agree').onclick = async () => {
      const { error } = await sb.rpc('agree_terms', { p_chat: true });
      if (error) return showError(error);
      await loadMe();
      if (version === viewVersion) lobby(app);
    };
    return;
  }

  if (version !== viewVersion || state.me?.id !== me.id) return;

  mount(app, html`
    <div class="connect-page">
      ${AI_ENTRY}
      <section class="connect-random" aria-labelledby="connect-random-title">
        <div class="connect-random-heading">
          <h2 id="connect-random-title">ランダムチャット</h2>
          ${lobbyCount()}
        </div>
        <div class="connect-random-art" aria-hidden="true">${mascotCut('connect')}</div>
        <div class="connect-random-main">
          <p>日大生と1対1で話せます。ちょっとした相談ごとや、新しい友だち作りのきっかけにも。話すとポイントももらえます。</p>
          <div class="field"><span>話したい相手</span>
            <div class="seg wide">
              ${[['same', '同じ学部'], ['other', 'ほかの学部'], ['any', 'だれでも']].map(([v, l]) => html`<button data-mode="${v}" class="${mode === v ? 'on' : ''}" aria-pressed="${mode === v ? 'true' : 'false'}">${l}</button>`)}
            </div>
          </div>
          <button class="btn big connect-random-cta" id="start">${icon('chat', 22)}マッチング開始</button>
        </div>
      </section>
    </div>`);

  const modeButtons = app.querySelectorAll('[data-mode]');
  modeButtons.forEach((button) => {
    button.onclick = () => {
      mode = button.dataset.mode;
      modeButtons.forEach((choice) => {
        const selected = choice === button;
        choice.classList.toggle('on', selected);
        choice.setAttribute('aria-pressed', String(selected));
      });
    };
  });
  app.querySelector('#start').onclick = () => waitForMatch(app);
}

// ---------------------------------------------------------------------
// マッチング待ち
// ---------------------------------------------------------------------
function waitForMatch(app) {
  const version = viewVersion;
  clearAll();
  waiting = true;
  const started = Date.now();
  mount(app, html`
    <div class="card center waiting">
      <div class="spinner"></div>
      <h2>相手をさがしています…</h2>
      ${lobbyCount()}
      <p class="muted" id="elapsed">0秒</p>
      <button class="btn ghost" id="cancel">やめる</button>
    </div>`);
  app.querySelector('#cancel').onclick = async () => {
    clearAll();
    await leaveQueue();
    if (version === viewVersion) lobby(app);
  };
  const tick = async () => {
    await leavingMatch;
    if (!waiting || version !== viewVersion) return;
    const sec = Math.floor((Date.now() - started) / 1000);
    const el = app.querySelector('#elapsed');
    if (el) el.textContent = `${sec}秒`;
    if (sec > 120) {
      await leaveQueue();
      if (version !== viewVersion) return;
      mount(app, html`<div class="card center"><h2>見つかりませんでした</h2>${lobbyCount()}<p class="muted">いまは人が少ないみたい。時間をおいてまた試してね。</p><button class="btn" id="retry">もう一度さがす</button></div>`);
      app.querySelector('#retry').onclick = () => waitForMatch(app);
      return;
    }
    const request = Promise.resolve(sb.rpc('join_match', { p_mode: mode }));
    joiningMatch = request;
    const { data, error } = await request.catch((error) => ({ error }));
    if (joiningMatch === request) joiningMatch = null;
    if (!waiting || version !== viewVersion) return;
    if (error) { void leaveQueue(); showError(error); return lobby(app); }
    if (data?.status === 'matched') {
      stopWaiting();
      if (navigator.vibrate) navigator.vibrate(80);
      toast('マッチしました！');
      go('/chat/' + data.session_id);
      return;
    }
    if (data?.status === 'waiting') confirmWaiting();
    timers.push(setTimeout(tick, 2000 + Math.random() * 1500));
  };
  tick();
}

// ---------------------------------------------------------------------
// チャット画面
// ---------------------------------------------------------------------
async function showSession(app, sid) {
  const me = state.me;
  const { data: s0, error } = await sb.from('chat_sessions').select('*').eq('id', sid).maybeSingle();
  if (error) throw error;
  if (!s0) { mount(app, html`<div class="card center"><p>このチャットは見つかりません。</p><a class="btn" href="#/connect">戻る</a></div>`); return; }
  let session = s0;
  const returnTo = session.kind === 'random' ? '/connect' : '/me/friends';
  const partnerId = session.user_a === me.id ? session.user_b : session.user_a;
  forgetProfile(partnerId);
  const partner = (await getProfiles([partnerId]))[partnerId];
  const messages = new Map();
  let lastId = 0;

  mount(app, html`
    <div class="chat">
      <div class="chat-head">
        <a class="back" href="#${returnTo}" aria-label="戻る">${icon('back')}</a>
        ${userChip(partner, { sub: true, size: 36 })}
        <div class="chat-tools">
          <button class="icon-btn" id="report" title="通報">${icon('flag', 18)}</button>
          <button class="icon-btn" id="block" title="ブロック">${icon('shield', 18)}</button>
        </div>
      </div>
      <div class="chat-notice">個人情報（本名・連絡先・SNS）は送らないでね。いやなことがあったら通報・ブロック。</div>
      <div class="chat-log" id="log"></div>
      <div id="bottom"></div>
    </div>`);
  const log = app.querySelector('#log');
  const bottom = app.querySelector('#bottom');

  const addMessages = (rows) => {
    let added = false;
    rows.forEach((m) => {
      if (messages.has(m.id)) return;
      messages.set(m.id, m); lastId = Math.max(lastId, m.id); added = true;
      const mine = m.sender_id === me.id;
      const div = document.createElement('div');
      div.className = 'bubble-row ' + (mine ? 'mine' : 'theirs');
      mount(div, html`<div class="bubble ${textClass(mine ? me : partner)}">${m.body}</div><span class="bubble-time">${timeAgo(m.created_at)}</span>`);
      log.appendChild(div);
    });
    if (added) log.scrollTop = log.scrollHeight;
  };

  const drawBottom = () => {
    const draft = bottom.querySelector('textarea')?.value || '';
    const iAmA = session.user_a === me.id;
    const myFriend = iAmA ? session.a_friend : session.b_friend;
    const theirFriend = iAmA ? session.b_friend : session.a_friend;
    if (session.status !== 'active') {
      mount(bottom, html`<div class="chat-ended"><p>チャットは終了しました</p>
        ${session.kind === 'random' ? html`<button class="btn" id="next">次の人をさがす</button>` : ''}
        <a class="btn ghost" href="#${returnTo}">戻る</a></div>`);
      const next = bottom.querySelector('#next');
      if (next) next.onclick = () => { autoStart = true; go('/connect'); };
      return;
    }
    mount(bottom, html`
      ${session.kind === 'random' ? html`
        <div class="friend-bar">
          ${myFriend && theirFriend ? html`<span>🎉 フレンドになりました！</span>`
            : myFriend ? html`<span class="muted small">「つながる」を押しました。相手の返事を待っています</span>`
            : html`<button class="btn small ghost" id="friend">${theirFriend ? 'つながる（相手も希望中！）' : 'つながる'}</button>`}
          <button class="btn small ghost" id="end">終了</button>
        </div>` : html`<div class="friend-bar"><span class="muted small">フレンドとのチャット</span><button class="btn small ghost" id="end">閉じる</button></div>`}
      <form class="chat-input" id="send">
        <textarea name="body" rows="1" maxlength="500" placeholder="メッセージ" required></textarea>
        <button class="btn" type="submit">送信</button>
      </form>`);
    const form = bottom.querySelector('#send');
    const ta = form.elements.body;
    ta.value = draft;
    ta.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); }
    };
    form.onsubmit = async (e) => {
      e.preventDefault();
      const body = ta.value.trim();
      if (!body) return;
      await busy(form.querySelector('button'), async () => {
        const { data, error: e2 } = await sb.from('chat_messages').insert({ session_id: sid, body }).select('*').single();
        if (e2) return showError(e2);
        ta.value = '';
        addMessages([data]);
        if (body.length >= 5) refreshPoints();
      });
    };
    const fb = bottom.querySelector('#friend');
    if (fb) fb.onclick = () => busy(fb, async () => {
      const { data, error: e3 } = await sb.rpc('want_friend', { p_session: sid });
      if (e3) return showError(e3);
      if (data) toast('フレンドになりました！');
      await refreshSession();
    });
    bottom.querySelector('#end').onclick = async () => {
      if (session.kind === 'friend') return go(returnTo);
      if (!confirmBox('チャットを終了しますか？')) return;
      const { error: e4 } = await sb.rpc('end_chat', { p_session: sid });
      if (e4) return showError(e4);
      await refreshSession();
    };
  };

  const refreshSession = async () => {
    const { data } = await sb.from('chat_sessions').select('*').eq('id', sid).maybeSingle();
    if (data) {
      const changed = JSON.stringify(data) !== JSON.stringify(session);
      session = data;
      if (changed) drawBottom();
    }
  };

  const fetchNew = async () => {
    const { data } = await sb.from('chat_messages').select('*').eq('session_id', sid).gt('id', lastId).order('id').limit(200);
    if (data?.length) addMessages(data);
  };

  app.querySelector('#report').onclick = () => reportDialog('chat', sid);
  app.querySelector('#block').onclick = async () => {
    if (!confirmBox('この人をブロックしますか？\nチャットは終了し、今後マッチしなくなります。')) return;
    const { error: e5 } = await sb.rpc('block_partner', { p_session: sid });
    if (e5) return showError(e5);
    toast('ブロックしました');
    go(returnTo);
  };

  const { data: first } = await sb.from('chat_messages').select('*').eq('session_id', sid).order('id', { ascending: false }).limit(200);
  addMessages((first || []).reverse());
  drawBottom();

  // 新着をリアルタイムで受け取る（つながらない環境のために定期チェックも併用）
  channel = sb.channel('chat-' + sid)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'chat_messages', filter: `session_id=eq.${sid}` }, (p) => addMessages([p.new]))
    .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'chat_sessions', filter: `id=eq.${sid}` }, (p) => {
      session = { ...session, ...p.new }; drawBottom();
    })
    .subscribe();
  const poll = async () => {
    try { await fetchNew(); await refreshSession(); } catch (e) { console.warn(e); }
    timers.push(setTimeout(poll, 5000));
  };
  timers.push(setTimeout(poll, 5000));
}
