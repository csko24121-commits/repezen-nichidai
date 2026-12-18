// ひとこと（みんなの短いつぶやき）
import { sb, state, html, mount, icon, userChip, getProfiles, timeAgo, showError, busy, refreshPoints, reportDialog, confirmBox, toast, multiline } from '../lib.js';

// ひとことの一覧を表示する（プロフィールでも使う）
export async function diaryList(container, opts = {}) {
  let q = sb.from('diaries').select('*').order('created_at', { ascending: false }).limit(opts.limit || 50);
  if (opts.author) q = q.eq('author_id', opts.author);
  const { data: list, error } = await q;
  if (error) throw error;
  const people = await getProfiles(list.map((d) => d.author_id));
  let liked = new Set();
  if (list.length) {
    const { data } = await sb.from('diary_likes').select('diary_id').in('diary_id', list.map((d) => d.id));
    liked = new Set((data || []).map((x) => x.diary_id));
  }
  const me = state.me;
  mount(container, list.length ? list.map((d) => html`
    <div class="card diary">
      <div class="post-head">${userChip(people[d.author_id])}<span class="muted small">${timeAgo(d.created_at)}</span></div>
      <div class="post-body">${multiline(d.body)}</div>
      <div class="post-actions">
        <button class="like ${liked.has(d.id) ? 'on' : ''}" data-like="${d.id}" ${d.author_id === me.id ? 'disabled' : ''}>${icon('heart', 16)} ${d.like_count}</button>
        ${d.author_id !== me.id ? html`<button class="icon-btn" data-report="${d.id}" title="通報">${icon('flag', 16)}</button>` : ''}
        ${d.author_id === me.id || me.is_admin ? html`<button class="icon-btn" data-del="${d.id}" title="削除">${icon('trash', 16)}</button>` : ''}
      </div>
    </div>`) : html`<p class="muted center small">まだひとことがありません。</p>`);

  const redraw = () => diaryList(container, opts);
  container.querySelectorAll('[data-like]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      const did = Number(b.dataset.like);
      const { error: e } = b.classList.contains('on')
        ? await sb.from('diary_likes').delete().eq('diary_id', did).eq('user_id', me.id)
        : await sb.from('diary_likes').insert({ diary_id: did });
      if (e) return showError(e);
      await redraw();
    });
  });
  container.querySelectorAll('[data-report]').forEach((b) => { b.onclick = () => reportDialog('diary', Number(b.dataset.report)); });
  container.querySelectorAll('[data-del]').forEach((b) => {
    b.onclick = () => busy(b, async () => {
      if (!confirmBox('このひとことを削除しますか？')) return;
      const { error: e } = await sb.from('diaries').delete().eq('id', Number(b.dataset.del));
      if (e) return showError(e);
      toast('削除しました');
      await redraw();
    });
  });
}

export async function render(app) {
  mount(app, html`
    <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ひとこと</h2></div>
    <form class="card reply-form" id="df">
      <textarea name="body" rows="2" maxlength="200" required placeholder="いまなにしてる？（200文字まで・連絡先やURLは書けません）"></textarea>
      <button class="btn" type="submit">つぶやく</button>
    </form>
    <div id="list"></div>`);
  const list = app.querySelector('#list');
  await diaryList(list);
  const f = app.querySelector('#df');
  f.onsubmit = async (e) => {
    e.preventDefault();
    await busy(f.querySelector('button'), async () => {
      const { error } = await sb.from('diaries').insert({ body: f.elements.body.value });
      if (error) return showError(error);
      f.elements.body.value = '';
      await refreshPoints();
      await diaryList(list);
    });
  };
}
