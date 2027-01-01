// ペゼとおしゃべり：AIのペゼと話す画面。会話はサーバーに保存しない（ページを閉じると消える）
import { sb, state, html, mount, icon, busy, confirmBox } from '../lib.js';

const MAX = 500;
const STARTERS = ['なにか雑談しよう', '勉強のやる気が出ない', 'わからない所を教えて', 'テスト前の計画を立てたい'];
const MESSAGES = {
  not_ready: 'ペゼは、まだ準備中です。もう少し待ってね。',
  limit: 'きょうの分はここまで。また明日話そうね！',
  quota: 'きょうは、みんながたくさん話してくれて、ペゼはお休みに入りました。また明日ね！',
  login: 'ログインの有効期限が切れたみたい。もう一度ログインしてね。',
  error: 'うまく返事ができませんでした。少し待ってから、もう一度送ってみてね。',
};

let talk = [];        // { role, content }。このタブの中にだけある
let owner = null;     // だれの会話か（別のアカウントに変わったら消す）
let version = 0;
let sending = false;

export function destroy() { version++; }

async function call(body) {
  const { data, error } = await sb.functions.invoke('peze-chat', { body });
  if (error) {
    if (error.context?.status === 401) return { status: 'login' };
    return { status: 'error' };
  }
  return data || { status: 'error' };
}

const okKey = () => 'repezen-ai-ok:' + state.me.id;
const agreed = () => { try { return localStorage.getItem(okKey()) === '1'; } catch { return false; } };
const face = html`<img class="ai-face" src="img/peze-gacha/peace.webp" alt="" width="36" height="36">`;

export async function render(app) {
  const mine = ++version;
  if (owner !== state.me.id) { owner = state.me.id; talk = []; sending = false; }
  if (!agreed()) return intro(app);
  const s = await call({ check: true });
  if (mine !== version) return;
  room(app, s, mine);
}

function intro(app) {
  mount(app, html`
    <div class="card ai-intro">
      <img src="img/peze-gacha/peace.webp" alt="" width="96" height="150">
      <h2>ペゼとおしゃべり</h2>
      <p>AIのペゼと、雑談や勉強の話ができます。無料で、1日20回まで。</p>
      <ul class="rules">
        <li><b>ペゼはAIです</b>：まちがえることがあります。大事なことは自分でも確かめてね</li>
        <li><b>書いた内容は、AIの会社（Cloudflare）に送られます</b>：返事を作るためです。本名・学籍番号・連絡先は書かないでね</li>
        <li><b>会話は保存しません</b>：運営も見られません。ページを閉じると消えます</li>
        <li><b>授業やテストのことは掲示板へ</b>：ペゼは日大の中のことを知りません</li>
      </ul>
      <button class="btn big" id="ok">わかった、話してみる</button>
      <a class="linklike small" href="#/terms">利用規約・プライバシーポリシー</a>
    </div>`);
  app.querySelector('#ok').onclick = () => {
    try { localStorage.setItem(okKey(), '1'); } catch { /* 覚えられなくても、今回は使える */ }
    const mine = ++version;
    call({ check: true }).then((s) => { if (mine === version) room(app, s, mine); });
  };
}

function room(app, s, mine) {
  const ready = s.status === 'ready';
  let left = s.left;
  mount(app, html`
    <div class="chat ai-chat">
      <div class="chat-head">
        <a class="back" href="#/connect" aria-label="戻る">${icon('back')}</a>
        ${face}<b class="ai-title">ペゼ <span class="ai-tag">AI</span></b>
        <span class="muted small" data-left role="status"></span>
        <button class="linklike small" type="button" id="reset">会話を消す</button>
      </div>
      <div class="chat-notice">AIなので、まちがえることがあります。本名や連絡先は書かないでね。</div>
      <div class="chat-log" id="log" aria-live="polite"></div>
      <form class="chat-input" id="f">
        <textarea name="body" rows="1" maxlength="${MAX}" placeholder="ペゼに話しかける" aria-label="ペゼへのメッセージ" ${ready ? '' : 'disabled'}></textarea>
        <button class="btn" type="submit" ${ready ? '' : 'disabled'}>送信</button>
      </form>
    </div>`);
  const log = app.querySelector('#log');
  const form = app.querySelector('#f');
  const box = form.elements.body;
  const btn = form.querySelector('[type=submit]');
  const alive = () => mine === version && log.isConnected;

  const draw = (note = '') => {
    mount(app.querySelector('[data-left]'), typeof left === 'number' ? `あと${left}回` : '');
    mount(log, html`
      <div class="bubble-row theirs">${face}<div class="bubble">やっほー、ペゼだよ！ きょうはどうしたの？</div></div>
      ${!talk.length && ready ? html`<div class="chips ai-starters">${STARTERS.map((t) => html`<button type="button" class="chip" data-start="${t}">${t}</button>`)}</div>` : ''}
      ${talk.map((m) => html`<div class="bubble-row ${m.role === 'user' ? 'mine' : 'theirs'}">${m.role === 'user' ? '' : face}<div class="bubble">${m.content}</div></div>`)}
      ${sending ? html`<div class="bubble-row theirs">${face}<div class="bubble"><span class="dots" aria-label="考え中">・・・</span></div></div>` : ''}
      ${note ? html`<p class="ai-note">${note}</p>` : ''}`);
    log.querySelectorAll('[data-start]').forEach((b) => { b.onclick = () => send(b.dataset.start); });
    log.scrollTop = log.scrollHeight;
  };

  const send = (text) => {
    text = text.trim();
    if (!text || sending) return;
    return busy(btn, async () => {
      sending = true;
      talk.push({ role: 'user', content: text });
      box.value = '';
      draw();
      const r = await call({ messages: talk.slice(-9) });
      sending = false;
      if (owner !== state.me?.id) return;
      if (typeof r.left === 'number') left = r.left;
      let note = '';
      if (r.status === 'ok') talk.push({ role: 'assistant', content: r.reply });
      else {
        talk.pop();   // 返事がもらえなかった分は、入力らんに戻す
        note = MESSAGES[r.status] || MESSAGES.error;
      }
      if (!alive()) return;
      if (r.status !== 'ok' && !box.value) box.value = text;
      draw(note);
      box.focus();
    });
  };

  form.onsubmit = (e) => { e.preventDefault(); send(box.value); };
  // パソコンは Enter で送信、Shift+Enter で改行（変換中の Enter は送らない）
  box.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer: fine)').matches) { e.preventDefault(); form.requestSubmit(); }
  };
  app.querySelector('#reset').onclick = () => {
    if (sending || !talk.length || !confirmBox('この会話を消しますか？')) return;
    talk = []; draw();
  };
  draw(ready ? '' : MESSAGES[s.status] || MESSAGES.error);
}
