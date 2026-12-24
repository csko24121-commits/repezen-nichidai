// 同期ルーム・少人数グループのトーク画面（LINEのグループのような画面）
import { sb, state, html, mount, icon, showError, busy, openSheet, toast, go, avatarSVG, reportDialog, confirmBox, refreshPoints } from '../lib.js';
import { peopleSheet } from './douki.js';

let channel = null;

export function destroy() {
  if (channel) { sb.removeChannel(channel); channel = null; }
}

export async function render(app, idStr) {
  destroy();
  const roomId = Number(idStr);
  const me = state.me;
  const [{ data: room, error }, { data: people }] = await Promise.all([
    sb.from('talk_rooms').select('*').eq('id', roomId).maybeSingle(),
    sb.rpc('talk_room_people', { p_room: roomId }),
  ]);
  if (error) throw error;
  if (!room) {
    mount(app, html`<div class="page-head"><a class="back" href="#/connect">${icon('back')}</a><h2>ルーム</h2></div>
      <div class="card notice">このルームは見られません。参加しているルームだけ開けます。</div>`);
    return;
  }
  const byId = Object.fromEntries((people || []).map((p) => [p.user_id, p]));
  const { data: blocks } = await sb.from('blocks').select('blocked_id');
  const blocked = new Set((blocks || []).map((b) => b.blocked_id));
  const title = room.kind === 'group' ? `${room.name}（少人数グループ）` : '同期ルーム';

  mount(app, html`
    <div class="chat talkroom">
      <div class="chat-head">
        <a class="back" href="#/connect">${icon('back')}</a>
        <div class="talkroom-title"><b>${title}</b><span class="muted small">${room.kind === 'group' ? room.name + '・' : ''}${room.member_count}人${room.kind === 'cohort' ? '・' + room.name : ''}</span></div>
        <div class="chat-tools">
          <button class="icon-btn" id="members" title="メンバー">${icon('users', 20)}</button>
          <button class="icon-btn" id="leave" title="退出">${icon('trash', 18)}</button>
        </div>
      </div>
      <div class="chat-notice">個人情報（本名・連絡先・SNS）は送らないでね。いやなメッセージは長押し（パソコンは右クリック）で通報できます。</div>
      <div class="chat-log" id="log"></div>
      <form class="chat-input" id="send">
        <textarea name="body" rows="1" maxlength="500" placeholder="メッセージ" required></textarea>
        <button class="btn" type="submit">送信</button>
      </form>
    </div>`);

  const log = app.querySelector('#log');
  const seen = new Set();
  let lastDay = '';
  const markRead = () => sb.from('talk_room_members').update({ last_read_at: new Date().toISOString() })
    .eq('room_id', roomId).eq('user_id', me.id).then(() => {}, () => {});

  const add = (rows, { scroll = true } = {}) => {
    let added = false;
    for (const m of rows) {
      if (seen.has(m.id) || blocked.has(m.sender_id)) continue;
      seen.add(m.id); added = true;
      const day = new Date(m.created_at).toLocaleDateString('ja-JP', { month: 'long', day: 'numeric', weekday: 'short' });
      if (day !== lastDay) {
        lastDay = day;
        const d = document.createElement('div'); d.className = 'day-sep'; d.textContent = day; log.appendChild(d);
      }
      const mine = m.sender_id === me.id;
      const p = byId[m.sender_id] || { nickname: '退出したメンバー', equipped: {} };
      const div = document.createElement('div');
      div.className = 'bubble-row ' + (mine ? 'mine' : 'theirs');
      div.dataset.id = m.id; div.dataset.sender = m.sender_id;
      mount(div, html`${mine ? '' : html`<span class="bubble-av">${avatarSVG(p.equipped, 30)}</span>`}
        <div class="bubble-col">${mine ? '' : html`<span class="bubble-name">${p.nickname}</span>`}
          <div class="bubble">${m.body}</div></div>
        <span class="bubble-time">${new Date(m.created_at).toLocaleTimeString('ja-JP', { hour: '2-digit', minute: '2-digit' })}</span>`);
      log.appendChild(div);
    }
    if (added && scroll) log.scrollTop = log.scrollHeight;
    if (added) markRead();
  };

  const { data: msgs, error: e2 } = await sb.from('talk_messages').select('*').eq('room_id', roomId).order('id', { ascending: false }).limit(100);
  if (e2) throw e2;
  if (!msgs.length) {
    mount(log, html`<div class="talk-empty">
      <p><b>${room.kind === 'group' ? 'ここは最大6人の少人数グループです' : '同じ学科・同じ学年の同期が集まる部屋です'}</b></p>
      <p class="muted small">まずはあいさつしてみよう。例：「はじめまして！${me.hometown ? me.hometown + '出身の' : ''}${me.nickname}です。よろしく！」</p>
      <button class="btn small ghost" id="hello">あいさつを入れる</button></div>`);
    log.querySelector('#hello').onclick = () => {
      const ta = app.querySelector('#send textarea');
      ta.value = `はじめまして！${me.hometown ? me.hometown + '出身の' : ''}${me.nickname}です。${(me.hobbies || []).length ? me.hobbies.slice(0, 2).join('と') + 'が好きです。' : ''}よろしくお願いします！`;
      ta.focus();
    };
  } else {
    add(msgs.reverse());
  }

  // 新しいメッセージをリアルタイムで受け取る
  channel = sb.channel('talk-' + roomId)
    .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'talk_messages', filter: `room_id=eq.${roomId}` }, (pl) => {
      if (log.querySelector('.talk-empty')) log.innerHTML = '';
      if (!byId[pl.new.sender_id]) sb.rpc('talk_room_people', { p_room: roomId }).then(({ data }) => { (data || []).forEach((p) => { byId[p.user_id] = p; }); });
      add([pl.new]);
    })
    .subscribe();

  const form = app.querySelector('#send');
  const ta = form.elements.body;
  ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); form.requestSubmit(); } };
  form.onsubmit = async (e) => {
    e.preventDefault();
    const body = ta.value.trim();
    if (!body) return;
    await busy(form.querySelector('button'), async () => {
      const { data, error: e3 } = await sb.from('talk_messages').insert({ room_id: roomId, body }).select('*').single();
      if (e3) return showError(e3);
      ta.value = '';
      if (log.querySelector('.talk-empty')) log.innerHTML = '';
      add([data]);
      refreshPoints().catch(() => {});
    });
  };

  // メッセージを長押し・右クリック → 通報 / 自分のは削除
  const menu = (row) => {
    const id = Number(row.dataset.id);
    const mine = row.dataset.sender === me.id;
    openSheet(html`<h3>メッセージ</h3><div class="stack">
      ${mine ? html`<button class="btn ghost" id="del">${icon('trash', 16)} 削除する</button>`
        : html`<button class="btn danger" id="rep">${icon('flag', 16)} 通報する</button>`}</div>`, (body, close) => {
      const del = body.querySelector('#del');
      if (del) del.onclick = () => busy(del, async () => {
        const { error: e4 } = await sb.from('talk_messages').delete().eq('id', id);
        if (e4) return showError(e4);
        row.remove(); close(); toast('削除しました');
      });
      const rep = body.querySelector('#rep');
      if (rep) rep.onclick = () => { close(); reportDialog('talk', id); };
    });
  };
  let pressTimer = null;
  log.addEventListener('contextmenu', (e) => { const r = e.target.closest('.bubble-row'); if (r) { e.preventDefault(); menu(r); } });
  log.addEventListener('pointerdown', (e) => {
    const r = e.target.closest('.bubble-row'); if (!r) return;
    pressTimer = setTimeout(() => menu(r), 550);
  });
  ['pointerup', 'pointerleave', 'pointercancel', 'scroll'].forEach((ev) => log.addEventListener(ev, () => clearTimeout(pressTimer)));

  app.querySelector('#members').onclick = () => peopleSheet(roomId, `${title}のメンバー`);
  app.querySelector('#leave').onclick = (e) => {
    const msg = room.kind === 'cohort' ? '同期ルームから退出しますか？（中の少人数グループからも抜けます。あとでまた参加できます）'
      : 'このグループから退出しますか？（同期ルームには残ります）';
    if (!confirmBox(msg)) return;
    busy(e.currentTarget, async () => {
      const { error: e5 } = await sb.rpc('leave_talk_room', { p_room: roomId });
      if (e5) return showError(e5);
      toast('退出しました'); go('/connect');
    });
  };
  markRead();
}

