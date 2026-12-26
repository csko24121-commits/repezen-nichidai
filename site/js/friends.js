// フレンド：プロフィールからの依頼とマイページからの一覧・依頼・検索
// フレンドになるには、依頼を送って相手が承認する（お互いの認証）。メッセージはフレンド同士だけ
import { sb, state, html, mount, avatarSVG, nameClass, levelOf, titleFor, getProfiles, forgetProfile,
  userChip, openSheet, showError, busy, toast, go, confirmBox, timeAgo } from './lib.js';

// 相手との関係：'me' / 'friend' / 'sent'（依頼中） / 'received'（依頼が届いている） / 'none'
export async function friendStatus(uid) {
  const me = state.me?.id;
  if (!me || !uid) return 'none';
  if (uid === me) return 'me';
  const [fr, rq] = await Promise.all([
    sb.from('friendships').select('user_low').eq('user_low', me < uid ? me : uid).eq('user_high', me < uid ? uid : me).limit(1),
    sb.from('friend_requests').select('from_id,to_id').or(`and(from_id.eq.${me},to_id.eq.${uid}),and(from_id.eq.${uid},to_id.eq.${me})`),
  ]);
  if (fr.error) throw fr.error;
  if (rq.error) throw rq.error;
  if (fr.data.length) return 'friend';
  if (rq.data.some((r) => r.to_id === me)) return 'received';
  if (rq.data.some((r) => r.from_id === me)) return 'sent';
  return 'none';
}

// 関係に合わせたボタン
function actionButtons(status) {
  switch (status) {
    case 'friend': return html`<button class="btn" data-fa="chat">メッセージを送る</button><button class="btn ghost small" data-fa="remove">フレンドをやめる</button>`;
    case 'sent': return html`<button class="btn ghost" data-fa="cancel">依頼中（取り消す）</button>`;
    case 'received': return html`<button class="btn" data-fa="accept">承認する</button><button class="btn ghost" data-fa="decline">断る</button>`;
    case 'none': return html`<button class="btn" data-fa="send">フレンド依頼を送る</button>`;
    default: return '';
  }
}

// ボタンが押されたときの処理。終わったら新しい関係を返す（メッセージは画面を移動）
async function runAction(kind, uid) {
  const rpc = async (name, args) => { const { data, error } = await sb.rpc(name, args); if (error) throw error; return data; };
  if (kind === 'send') {
    const r = await rpc('send_friend_request', { p_to: uid });
    toast(r === 'friends' ? 'フレンドになりました！' : 'フレンド依頼を送りました');
    return r === 'friends' ? 'friend' : 'sent';
  }
  if (kind === 'cancel') { await rpc('cancel_friend_request', { p_to: uid }); toast('依頼を取り消しました'); return 'none'; }
  if (kind === 'accept') { await rpc('accept_friend_request', { p_from: uid }); toast('フレンドになりました！'); return 'friend'; }
  if (kind === 'decline') { await rpc('decline_friend_request', { p_from: uid }); toast('依頼を断りました'); return 'none'; }
  if (kind === 'remove') {
    if (!confirmBox('フレンドをやめますか？（相手には通知されません）')) return null;
    await rpc('remove_friend', { p_friend: uid }); toast('フレンドをやめました'); return 'none';
  }
  if (kind === 'chat') { const sid = await rpc('start_friend_chat', { p_friend: uid }); go('/chat/' + sid); return 'leave'; }
  return null;
}

// 関係のボタンを box に表示して、押せるようにする（onChange は関係が変わったとき）
export async function mountFriendActions(box, uid, onChange) {
  let status;
  try { status = await friendStatus(uid); } catch (e) { showError(e); return; }
  const draw = () => {
    mount(box, html`${status === 'received' ? html`<p class="muted small friend-note">この人からフレンド依頼が届いています</p>` : ''}
      ${status === 'friend' ? html`<p class="muted small friend-note">🤝 フレンドです</p>` : ''}
      <div class="friend-actions">${actionButtons(status)}</div>`);
  };
  draw();
  box.onclick = (e) => {
    const b = e.target.closest('[data-fa]');
    if (!b) return;
    busy(b, async () => {
      try {
        const next = await runAction(b.dataset.fa, uid);
        if (next === 'leave') { onChange?.('leave'); return; }
        if (next) { status = next; draw(); onChange?.(next); }
      } catch (err) { showError(err); }
    });
  };
}

// アイコンや名前を押したときに出るプロフィール
export async function openProfileCard(uid) {
  if (!uid) return;
  if (uid === state.me?.id) { go('/u/' + uid); return; }
  forgetProfile(uid);
  let p;
  try { p = (await getProfiles([uid]))[uid]; } catch (e) { showError(e); return; }
  if (!p || p.nickname === '退会したユーザー') { toast('このユーザーは見つかりません'); return; }
  const lv = levelOf(p);
  const sub = [p.faculty_name, p.department_name, p.grade ? p.grade + '年' : ''].filter(Boolean).join(' ');
  openSheet(html`
    <div class="profile-card">
      ${avatarSVG(p.equipped, 80)}
      <div class="profile-card-name"><span class="nick ${nameClass(p)}">${p.nickname}</span></div>
      ${sub ? html`<div class="muted small">${sub}</div>` : ''}
      ${p.bio ? html`<p class="profile-bio">${p.bio}</p>` : ''}
      ${lv ? html`<div class="small"><b>Lv.${lv}</b> <span class="title-chip">${titleFor(lv)}</span></div>` : ''}
      <div class="profile-card-actions" data-friend-box><p class="muted small">読みこみ中…</p></div>
      <a class="linklike small" href="#/u/${p.id}" data-close>プロフィールをくわしく見る</a>
    </div>`, (body, close) => {
    body.querySelector('[data-close]').addEventListener('click', () => close());
    mountFriendActions(body.querySelector('[data-friend-box]'), uid, (s) => { if (s === 'leave') close(); });
  });
}

// ---------------------------------------------------------------------
// フレンド管理（一覧・依頼・検索）
// ---------------------------------------------------------------------
let panelTab = 'list';
let searchTimer = null;

export function destroyFriendPanel() { clearTimeout(searchTimer); searchTimer = null; }

export async function renderFriendPanel(box) {
  const me = state.me;
  const { data: inc } = await sb.from('friend_requests').select('from_id').eq('to_id', me.id);
  if (!box.isConnected || state.me?.id !== me.id) return;
  const count = inc?.length || 0;
  mount(box, html`
    <div class="friend-panel">
      <div class="friend-tabs" role="tablist">
        ${[['list', '一覧'], ['requests', '依頼'], ['search', '検索']].map(([k, l]) => html`
          <button type="button" role="tab" class="friend-tab ${panelTab === k ? 'on' : ''}" aria-selected="${panelTab === k ? 'true' : 'false'}" data-ftab="${k}">${l}${k === 'requests' && count ? html`<span class="friend-count">${count}</span>` : ''}</button>`)}
      </div>
      <div class="friend-body" data-fbody></div>
    </div>`);
  box.onclick = (e) => {
    const t = e.target.closest('[data-ftab]');
    if (t) { panelTab = t.dataset.ftab; renderFriendPanel(box); return; }
    const a = e.target.closest('[data-row-act]');
    if (a) {
      busy(a, async () => {
        try {
          const next = await runAction(a.dataset.rowAct, a.dataset.uid);
          if (next && next !== 'leave') renderFriendPanel(box);
        } catch (err) { showError(err); }
      });
    }
  };
  const body = box.querySelector('[data-fbody]');
  try {
    if (panelTab === 'list') await drawList(body);
    else if (panelTab === 'requests') await drawRequests(body);
    else drawSearch(body);
  } catch (e) { showError(e); }
}

const row = (p, buttons, note = '') => html`
  <div class="friend-row">${userChip(p, { sub: true })}${note ? html`<span class="muted small">${note}</span>` : ''}<span class="friend-row-btns">${buttons}</span></div>`;

async function drawList(body) {
  const me = state.me.id;
  const { data, error } = await sb.from('friendships').select('*').order('created_at', { ascending: false });
  if (error) throw error;
  const ids = data.map((f) => (f.user_low === me ? f.user_high : f.user_low));
  const people = await getProfiles(ids);
  mount(body, ids.length
    ? html`<div class="list">${ids.map((id) => row(people[id], html`<button class="btn small" data-row-act="chat" data-uid="${id}">話す</button>`))}</div>`
    : html`<p class="muted small">まだフレンドがいません。投稿の名前やアイコンを押すか、「検索」から依頼を送れます。</p>`);
}

async function drawRequests(body) {
  const me = state.me.id;
  const { data, error } = await sb.from('friend_requests').select('*').or(`from_id.eq.${me},to_id.eq.${me}`)
    .order('created_at', { ascending: false });
  if (error) throw error;
  const incoming = data.filter((r) => r.to_id === me);
  const outgoing = data.filter((r) => r.from_id === me);
  const people = await getProfiles(data.map((r) => (r.to_id === me ? r.from_id : r.to_id)));
  mount(body, html`
    <h4 class="friend-h">届いた依頼</h4>
    ${incoming.length ? html`<div class="list">${incoming.map((r) => row(people[r.from_id], html`
      <button class="btn small" data-row-act="accept" data-uid="${r.from_id}">承認</button>
      <button class="btn small ghost" data-row-act="decline" data-uid="${r.from_id}">断る</button>`, timeAgo(r.created_at)))}</div>`
      : html`<p class="muted small">届いている依頼はありません</p>`}
    <h4 class="friend-h">送った依頼</h4>
    ${outgoing.length ? html`<div class="list">${outgoing.map((r) => row(people[r.to_id], html`
      <button class="btn small ghost" data-row-act="cancel" data-uid="${r.to_id}">取り消す</button>`, timeAgo(r.created_at)))}</div>`
      : html`<p class="muted small">送った依頼はありません</p>`}
    <p class="muted small">相手が承認すると、はじめてフレンドになってメッセージを送れます。</p>`);
}

function drawSearch(body) {
  mount(body, html`
    <input class="friend-q" type="search" maxlength="20" placeholder="ニックネームでさがす" aria-label="ニックネームでさがす" data-fq>
    <div data-fres><p class="muted small">ニックネームの一部を入れてください</p></div>`);
  const input = body.querySelector('[data-fq]');
  const out = body.querySelector('[data-fres]');
  input.addEventListener('input', () => {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => searchPeople(input, out), 300);
  });
  input.focus();
}

async function searchPeople(input, out) {
  const text = input.value.trim();
  if (!text) { mount(out, html`<p class="muted small">ニックネームの一部を入れてください</p>`); return; }
  const like = '%' + text.replace(/[\\%_]/g, (c) => '\\' + c) + '%';
  const { data, error } = await sb.from('public_profiles').select('*').ilike('nickname', like).neq('id', state.me.id).limit(20);
  if (!out.isConnected || input.value.trim() !== text) return;
  if (error) { showError(error); return; }
  mount(out, data.length
    ? html`<div class="list">${data.map((p) => row(p, html`<button class="btn small ghost" data-open-profile="${p.id}">プロフィール</button>`))}</div>`
    : html`<p class="muted small">見つかりませんでした</p>`);
  out.querySelectorAll('[data-open-profile]').forEach((b) => { b.onclick = () => openProfileCard(b.dataset.openProfile); });
}
