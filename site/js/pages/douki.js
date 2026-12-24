// つながる：同期ルーム（同じ学科×入学年度）・自己紹介カード
import { sb, state, html, mount, icon, showError, busy, openSheet, toast, go, avatarSVG, loadMe, confirmBox } from '../lib.js';

export const PREFS = ['北海道', '青森県', '岩手県', '宮城県', '秋田県', '山形県', '福島県', '茨城県', '栃木県', '群馬県', '埼玉県', '千葉県',
  '東京都', '神奈川県', '新潟県', '富山県', '石川県', '福井県', '山梨県', '長野県', '岐阜県', '静岡県', '愛知県', '三重県', '滋賀県',
  '京都府', '大阪府', '兵庫県', '奈良県', '和歌山県', '鳥取県', '島根県', '岡山県', '広島県', '山口県', '徳島県', '香川県', '愛媛県',
  '高知県', '福岡県', '佐賀県', '長崎県', '熊本県', '大分県', '宮崎県', '鹿児島県', '沖縄県', '海外'];
const HOBBY_IDEAS = ['音楽', 'ゲーム', 'アニメ', '映画', 'カフェ巡り', '旅行', 'サッカー', '野球', 'バスケ', 'ダンス', 'カメラ', '読書', '料理', 'ファッション', '筋トレ', 'お笑い'];

// 今の年度（4月はじまり）
export function thisYear() { const d = new Date(); return d.getMonth() >= 3 ? d.getFullYear() : d.getFullYear() - 1; }

export async function myRooms() {
  const { data, error } = await sb.rpc('my_talk_rooms');
  if (error) throw error;
  return data || [];
}

async function joinDouki() {
  const { data, error } = await sb.rpc('join_douki');
  if (error) throw error;
  return data;
}

// ---------- 自己紹介カードを書くシート ----------
export function introSheet(onDone) {
  const me = state.me;
  const y = thisYear();
  const years = [y + 1, y, y - 1, y - 2, y - 3, y - 4, y - 5];
  const picked = new Set(me.hobbies || []);
  openSheet(html`
    <h3>自己紹介カード</h3>
    <p class="muted small">同期とつながるためのカードです。書いたことは、あなたが入った同期ルームのメンバーに見えます。本名・連絡先・SNSのIDは書かないでね。</p>
    <form class="stack" id="intro">
      <label class="field"><span>入学年度 <b class="req">必須</b></span>
        <select name="entry_year" required>
          <option value="">えらぶ</option>
          ${years.map((v) => html`<option value="${v}" ${me.entry_year === v ? 'selected' : ''}>${v}年度入学${v === y ? '（今年の1年生）' : v === y + 1 ? '（来年度の新入生）' : ''}</option>`)}
        </select></label>
      ${!me.department_id ? html`<p class="notice small">学科が未登録です。<a href="#/settings/profile">プロフィールで学科を登録</a>すると、同期ルームに入れます。</p>` : ''}
      <label class="field"><span>出身（任意）</span>
        <select name="hometown"><option value="">ひみつ</option>${PREFS.map((p) => html`<option ${me.hometown === p ? 'selected' : ''}>${p}</option>`)}</select></label>
      <div class="field"><span>好きなこと（8つまで）</span>
        <div class="chips hobby-chips">${[...new Set([...HOBBY_IDEAS, ...picked])].map((h) => html`<button type="button" class="chip ${picked.has(h) ? 'on' : ''}" data-h="${h}">${h}</button>`)}</div>
        <div class="search-row"><input name="hobby_free" maxlength="16" placeholder="ほかの好きなことを追加"><button type="button" class="btn small ghost" id="addh">追加</button></div>
      </div>
      <label class="field"><span>入りたいサークル・部活（任意）</span><input name="club" maxlength="40" value="${me.club_interest || ''}" placeholder="例：フットサル、軽音、まだ迷い中"></label>
      <label class="field"><span>ひとこと（任意）</span><textarea name="bio" maxlength="120" rows="2" placeholder="例：静岡から上京してきました！ご飯行ける友だちほしいです">${me.bio || ''}</textarea></label>
      <button class="btn" type="submit">保存する</button>
    </form>`, (body, close) => {
    const form = body.querySelector('#intro');
    const chips = body.querySelector('.hobby-chips');
    const toggle = (b) => {
      const h = b.dataset.h;
      if (picked.has(h)) { picked.delete(h); b.classList.remove('on'); }
      else if (picked.size >= 8) toast('好きなことは8つまでです');
      else { picked.add(h); b.classList.add('on'); }
    };
    chips.onclick = (e) => { const b = e.target.closest('[data-h]'); if (b) toggle(b); };
    body.querySelector('#addh').onclick = () => {
      const v = form.elements.hobby_free.value.trim();
      if (!v) return;
      if (picked.size >= 8) { toast('好きなことは8つまでです'); return; }
      picked.add(v);
      const b = document.createElement('button');
      b.type = 'button'; b.className = 'chip on'; b.dataset.h = v; b.textContent = v;
      chips.appendChild(b); form.elements.hobby_free.value = '';
    };
    form.onsubmit = (e) => {
      e.preventDefault();
      busy(form.querySelector('[type=submit]'), async () => {
        const { error } = await sb.rpc('update_my_intro', {
          p_entry_year: Number(form.elements.entry_year.value) || null, p_hometown: form.elements.hometown.value || null,
          p_hobbies: [...picked], p_club: form.elements.club.value.trim() || null, p_bio: form.elements.bio.value.trim() || null,
        });
        if (error) return showError(error);
        await loadMe();
        close();
        toast('自己紹介カードを保存しました');
        onDone?.();
      });
    };
  });
}

// ---------- 自己紹介カード（表示） ----------
export function introCard(p, { compact = false } = {}) {
  const common = [p.same_hometown ? `同じ${p.hometown}出身` : '', ...(p.common_hobbies || []).map((h) => `${h}好き`), p.same_club ? `${p.club_interest}に興味` : '']
    .filter(Boolean);
  return html`
    <div class="intro-card ${compact ? 'compact' : ''} ${p.is_me ? 'me' : ''}">
      <div class="intro-head">${avatarSVG(p.equipped, compact ? 40 : 48)}<div><b>${p.nickname}${p.is_me ? '（あなた）' : ''}</b>
        ${p.hometown ? html`<div class="muted small">${p.hometown}出身</div>` : ''}</div></div>
      ${!p.is_me && common.length ? html`<div class="intro-common">${icon('star', 12)} 共通点：${common.slice(0, 3).join('・')}</div>` : ''}
      ${!compact && p.bio ? html`<p class="intro-bio">${p.bio}</p>` : ''}
      ${!compact && (p.hobbies || []).length ? html`<div class="chips small">${p.hobbies.map((h) => html`<span class="chip ${(p.common_hobbies || []).includes(h) && !p.is_me ? 'on' : ''}">${h}</span>`)}</div>` : ''}
      ${!compact && p.club_interest ? html`<div class="muted small">気になるサークル：${p.club_interest}</div>` : ''}
    </div>`;
}

export function peopleSheet(roomId, title) {
  openSheet(html`<h3>${title}</h3><div id="people" class="people-list"><p class="muted small">読み込み中…</p></div>`, async (body) => {
    const { data, error } = await sb.rpc('talk_room_people', { p_room: roomId });
    if (error) return showError(error);
    mount(body.querySelector('#people'), html`${data.map((p) => introCard(p))}`);
  });
}

// ---------- ホームの上に出す「同期」の欄 ----------
export async function doukiStrip(box) {
  const me = state.me;
  const ready = me.department_id && me.entry_year;
  let rooms = [];
  try { rooms = ready ? await myRooms() : []; } catch (e) { console.warn(e); }
  if (!box.isConnected) return;
  const cohort = rooms.find((r) => r.kind === 'cohort');
  if (!cohort) {
    mount(box, html`
      <section class="douki-hero">
        <div class="douki-hero-text">
          <b>同じ学科の同期とつながろう</b>
          <p>入学年度と自己紹介カードを登録すると、同じ学科・同じ学年の「同期ルーム」に入れます。気になる人がいたら、カードの共通点から話しかけてみよう。</p>
        </div>
        <button class="btn" id="dk-start">${ready ? '同期ルームに参加する' : '自己紹介カードを書く'}</button>
      </section>`);
    box.querySelector('#dk-start').onclick = (e) => startFlow(e.currentTarget, () => doukiStrip(box));
    return;
  }
  mount(box, html`
    <section class="douki-home">
      <div class="douki-home-head"><b>${icon('chat', 16)} 同期</b><a class="small" href="#/connect">もっと見る</a></div>
      <div class="douki-rooms">${roomTile(cohort)}</div>
    </section>`);
}

function roomTile(r) {
  return html`
    <a class="douki-room ${r.kind}" href="#/douki/${r.id}">
      <span class="douki-room-icon">🏫</span>
      <span class="douki-room-main">
        <b>同期ルーム${r.unread ? html`<span class="unread">${r.unread}</span>` : ''}</b>
        <span class="muted small">${r.last_body ? `${r.last_sender}：${r.last_body}` : r.name}</span>
      </span>
      <span class="douki-room-count">${r.member_count}人</span>
    </a>`;
}

// 参加の流れ：カード未登録ならカード → 確認 → 参加
async function startFlow(btn, after) {
  const me = state.me;
  if (!me.department_id || !me.entry_year) { introSheet(() => startFlow(btn, after)); return; }
  if (!confirmBox('同期ルームに参加しますか？\n同じ学科・同じ入学年度のメンバーに、あなたのニックネームと自己紹介カードが見えるようになります。')) return;
  await busy(btn, async () => {
    try {
      const r = await joinDouki();
      toast('同期ルームに参加しました！');
      go(`/douki/${r.cohort_id}`);
    } catch (e) { showError(e); after?.(); }
  });
}

// ---------- 「つながる」タブ ----------
export async function render(app) {
  const me = state.me;
  const path = location.hash;
  mount(app, html`
    <div class="connect-page">
      <div class="page-head"><h2>つながる</h2></div>
      <section class="connect-random" aria-labelledby="connect-random-title">
        <div class="connect-random-art" aria-hidden="true">
          ${avatarSVG({ avatar_skin: 'skin_animal_rabbit' }, 60)}
          <span>${icon('chat', 24)}</span>
          ${avatarSVG({ avatar_skin: 'skin_animal_fox' }, 60)}
        </div>
        <div class="connect-random-main">
          <h3 id="connect-random-title">ランダムチャット</h3>
          <p>同じ学部や、ほかの学部の日大生と1対1で話せます。</p>
          <a class="btn connect-random-cta" href="#/chat">${icon('chat', 18)} ランダムチャットへ</a>
        </div>
      </section>
      <section class="connect-cohort" aria-labelledby="connect-cohort-title">
        <div class="connect-cohort-head">
          <h3 id="connect-cohort-title">同期とつながる</h3>
          <button class="btn small ghost" type="button" id="edit-intro">${icon('edit', 14)} 自己紹介カード</button>
        </div>
        <div id="connect-cohort-body"><p class="muted small" role="status">同期ルームを読み込み中…</p></div>
      </section>
      <p class="muted small">困ったことがあったら、メッセージを長押し（パソコンは右クリック）で通報できます。本名・連絡先・SNSは送らないでね。</p>
    </div>`);
  app.querySelector('#edit-intro').onclick = () => introSheet(() => render(app));
  const body = app.querySelector('#connect-cohort-body');
  const isCurrent = () => body.isConnected && location.hash === path && state.me?.id === me.id;
  try {
    await renderCohort(body, me, isCurrent, () => render(app));
  } catch (error) {
    if (!isCurrent()) return;
    console.warn(error);
    mount(body, html`<p class="muted small" role="status">同期ルームを読み込めませんでした。</p>`);
  }
}

async function renderCohort(body, me, isCurrent, redraw) {
  const rooms = me.department_id && me.entry_year ? await myRooms() : [];
  if (!isCurrent()) return;
  const cohort = rooms.find((r) => r.kind === 'cohort');
  let people = [];
  if (cohort) {
    const { data, error } = await sb.rpc('talk_room_people', { p_room: cohort.id });
    if (error) throw error;
    people = (data || []).filter((p) => !p.is_me);
  }
  if (!isCurrent()) return;
  const withCommon = people.filter((p) => p.same_hometown || (p.common_hobbies || []).length || p.same_club);
  mount(body, html`
    ${cohort ? html`
      <div class="douki-rooms big">${roomTile(cohort)}</div>
      <h3 class="section-title">共通点がある同期 <span class="muted small">${withCommon.length}人</span></h3>
      ${withCommon.length ? html`<div class="intro-grid">${withCommon.slice(0, 12).map((p) => introCard(p, { compact: true }))}</div>`
        : html`<p class="muted small">まだ見つかりません。自己紹介カードの「好きなこと」を増やすと見つかりやすくなります。</p>`}
      <button class="linklike small" id="all-people">同期 ${cohort.member_count}人を全員見る</button>`
    : html`
      <section class="douki-hero">
        <div class="douki-hero-text"><b>同じ学科の同期とつながろう</b>
          <p>入学したばかりで知り合いがいなくても大丈夫。同じ学科・同じ学年の「同期ルーム」に入れます。</p></div>
        <button class="btn" id="dk-start">${me.department_id && me.entry_year ? '同期ルームに参加する' : '自己紹介カードを書いて参加'}</button>
      </section>`}`);
  const start = body.querySelector('#dk-start');
  if (start) start.onclick = (e) => startFlow(e.currentTarget, redraw);
  const all = body.querySelector('#all-people');
  if (all) all.onclick = () => peopleSheet(cohort.id, cohort.name);
}

