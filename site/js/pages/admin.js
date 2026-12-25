import { removePostImage, postImageUrl } from '../post-images.js';
import { forgetNotices, prepareImage, uploadNoticeImage, removeNoticeImage, noticeImageUrl } from '../notices.js';
import { sb, state, html, mount, icon, showError, busy, toast, confirmBox, getProfiles, forgetProfile, timeAgo, loadMasters, multiline } from '../lib.js';

const TABS = [['reports', '通報'], ['tips', '裏技'], ['notices', 'お知らせ'], ['users', 'ユーザー'], ['masters', '学部・学科'], ['boards', '掲示板'], ['ng', 'NGワード']];
let tab = 'reports';

export async function render(app) {
  if (!state.me.is_admin) { mount(app, html`<div class="card center"><p>管理者だけが見られるページです。</p></div>`); return; }
  mount(app, html`
    <div class="page-head"><a class="back" href="#/me">${icon('back')}</a><h2>管理画面</h2></div>
    <div class="tabs-scroll">${TABS.map(([k, l]) => html`<button data-tab="${k}" class="${k === tab ? 'on' : ''}">${l}</button>`)}</div>
    <div id="pane"></div>`);
  app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; render(app); }; });
  const pane = app.querySelector('#pane');
  await ({ reports, tips, notices, users, masters, boards, ng })[tab](pane);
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
      <div class="small">通報された人：<b>${people[r.reported_user_id]?.nickname || '不明'}</b>　理由：${r.reason || 'なし'}</div>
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
async function users(pane) {
  mount(pane, html`
    <div class="search-box">${icon('search', 18)}<input id="uq" placeholder="ニックネームで検索"></div>
    <div id="ulist" class="list"></div>`);
  const draw = async () => {
    const q = pane.querySelector('#uq').value.trim().replace(/[%_,()]/g, '');
    let req = sb.from('profiles').select('id,nickname,is_banned,chat_banned,is_admin,created_at').not('nickname', 'is', null).order('created_at', { ascending: false }).limit(50);
    req = q ? req.ilike('nickname', `%${q}%`) : req.or('is_banned.eq.true,chat_banned.eq.true');
    const { data, error } = await req;
    if (error) return showError(error);
    mount(pane.querySelector('#ulist'), html`
      ${!q ? html`<p class="muted small">停止中のユーザーを表示しています。検索するとすべてのユーザーから探せます。</p>` : ''}
      ${data.map((u) => html`
        <div class="card user-admin">
          <b>${u.nickname}</b> ${u.is_admin ? html`<span class="tag">管理者</span>` : ''}
          <span class="muted small">登録：${timeAgo(u.created_at)}</span>
          <div class="row wrap">
            <button class="btn small ${u.chat_banned ? '' : 'ghost'}" data-u="${u.id}" data-scope="chat" data-to="${!u.chat_banned}">${u.chat_banned ? 'チャット停止を解除' : 'チャット停止'}</button>
            <button class="btn small ${u.is_banned ? '' : 'ghost danger-text'}" data-u="${u.id}" data-scope="all" data-to="${!u.is_banned}">${u.is_banned ? '利用停止を解除' : '利用停止'}</button>
          </div>
        </div>`)}`);
    pane.querySelectorAll('[data-u]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const { error: e } = await sb.rpc('admin_set_ban', { p_user: b.dataset.u, p_banned: b.dataset.to === 'true', p_chat_only: b.dataset.scope === 'chat' });
        if (e) return showError(e);
        forgetProfile(b.dataset.u); toast('変更しました'); draw();
      });
    });
  };
  let t;
  pane.querySelector('#uq').oninput = () => { clearTimeout(t); t = setTimeout(draw, 300); };
  await draw();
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
    <p class="muted small">「所属者のみ」にすると、その学部・学科の人以外はスレッドを読めなくなります。書き込みはいつも所属者だけです。</p>
    <div class="list">
      ${data.map((b) => html`
        <div class="friend-row"><span>${b.name}</span>
          <select data-scope="${b.id}">
            <option value="everyone" ${b.read_scope === 'everyone' ? 'selected' : ''}>だれでも読める</option>
            <option value="members" ${b.read_scope === 'members' ? 'selected' : ''}>所属者のみ</option>
          </select></div>`)}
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
// 大学裏技：投稿の審査・「古いかも」報告・運営が直接追加
const TIP_CATS = ['勉強', 'お金・おトク', 'ごはん', 'キャンパス', '就活・バイト', '生活', 'その他'];
async function tips(pane) {
  const [pendRes, flagRes, countRes] = await Promise.all([
    sb.from('tips').select('*').eq('status', 'pending').order('created_at').limit(100),
    sb.from('tip_flags').select('tip_id, tips(id, title, body, rarity, status)').limit(500),
    sb.from('tips').select('rarity').eq('status', 'approved'),
  ]);
  for (const r of [pendRes, flagRes, countRes]) if (r.error) throw r.error;
  const pend = pendRes.data || [];
  const people = await getProfiles(pend.map((t) => t.author_id));
  const flagMap = new Map();
  for (const f of flagRes.data || []) {
    if (!f.tips || f.tips.status !== 'approved') continue;
    const e = flagMap.get(f.tip_id) || { tip: f.tips, n: 0 };
    e.n++; flagMap.set(f.tip_id, e);
  }
  const flags = [...flagMap.values()].sort((a, b) => b.n - a.n);
  const counts = { N: 0, R: 0, SR: 0, SSR: 0 };
  for (const t of countRes.data || []) counts[t.rarity] = (counts[t.rarity] || 0) + 1;
  const catSelect = (val) => html`<select name="category">${TIP_CATS.map((c) => html`<option value="${c}" ${c === val ? 'selected' : ''}>${c}</option>`)}</select>`;
  const rarSelect = (val) => html`<select name="rarity">${['N', 'R', 'SR', 'SSR'].map((r) => html`<option value="${r}" ${r === val ? 'selected' : ''}>${r}</option>`)}</select>`;
  mount(pane, html`
    <div class="card">
      <h3>ガチャに入っている裏技</h3>
      <p class="small">N ${counts.N}・R ${counts.R}・SR ${counts.SR}・SSR ${counts.SSR}（合計 ${counts.N + counts.R + counts.SR + counts.SSR}枚）</p>
    </div>
    <div class="card">
      <h3>確認待ちの投稿（${pend.length}件）</h3>
      <p class="muted small">ルール違反・人の名前や悪口・まちがった情報は「見送り」に。文は直してから採用してOK。採用すると投稿者に30pt。</p>
      ${pend.length ? pend.map((t) => html`
        <form class="admin-tip" data-id="${t.id}">
          <p class="muted small">${people[t.author_id]?.nickname || '退会したユーザー'}・${timeAgo(t.created_at)}</p>
          <label>タイトル<input name="title" value="${t.title}" maxlength="40"></label>
          <label>内容<textarea name="body" rows="5" maxlength="400">${t.body}</textarea></label>
          <div class="row">${catSelect(t.category)} ${rarSelect('N')}</div>
          <div class="row"><button class="btn small" data-act="ok" type="button">採用</button><button class="btn small ghost" data-act="ng" type="button">見送り</button></div>
        </form>`) : html`<p class="muted small">ありません。</p>`}
    </div>
    <div class="card">
      <h3>「情報が古いかも」報告</h3>
      ${flags.length ? flags.map((f) => html`
        <div class="admin-tip-flag">
          <p><b>${f.tip.title}</b> <span class="muted small">報告 ${f.n}人</span></p>
          <div class="quote small">${multiline(f.tip.body)}</div>
          <button class="btn small ghost" data-hide="${f.tip.id}">ガチャから外す</button>
        </div>`) : html`<p class="muted small">ありません。</p>`}
    </div>
    <div class="card">
      <h3>運営が裏技を追加</h3>
      <form class="admin-tip" id="tip-add">
        <label>タイトル<input name="title" maxlength="40" required></label>
        <label>内容<textarea name="body" rows="5" maxlength="400" required></textarea></label>
        <div class="row">${catSelect('勉強')} ${rarSelect('N')}</div>
        <button class="btn small" type="submit">追加する</button>
      </form>
    </div>`);
  pane.querySelectorAll('form.admin-tip[data-id] [data-act]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const f = b.closest('form');
      const ok = b.dataset.act === 'ok';
      if (!ok && !confirmBox('この投稿を見送りにしますか？')) return;
      const { error } = await sb.rpc('review_tip', {
        p_id: Number(f.dataset.id), p_approve: ok, p_rarity: f.elements.rarity.value,
        p_title: f.elements.title.value, p_body: f.elements.body.value, p_category: f.elements.category.value,
      });
      if (error) throw error;
      toast(ok ? '採用しました' : '見送りにしました');
      await tips(pane);
    }).catch(showError);
  });
  pane.querySelectorAll('[data-hide]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      if (!confirmBox('この裏技をガチャから外しますか？（持っている人の図鑑からも見えなくなります）')) return;
      const { error } = await sb.rpc('review_tip', { p_id: Number(b.dataset.hide), p_approve: false, p_rarity: null });
      if (error) throw error;
      toast('外しました');
      await tips(pane);
    }).catch(showError);
  });
  const add = pane.querySelector('#tip-add');
  add.onsubmit = (e) => {
    e.preventDefault();
    busy(add.querySelector('button'), async () => {
      const { error } = await sb.rpc('admin_add_tip', {
        p_title: add.elements.title.value, p_body: add.elements.body.value,
        p_category: add.elements.category.value, p_rarity: add.elements.rarity.value,
      });
      if (error) throw error;
      toast('追加しました');
      await tips(pane);
    }).catch(showError);
  };
}
