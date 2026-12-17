// サークル一覧・作成
import { sb, state, html, mount, icon, showError, busy, go, levelFromXp, toast, refreshPoints } from '../lib.js';

export async function render(app) {
  const canCreate = levelFromXp(state.me.xp) >= 3;
  mount(app, html`
    <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>サークル</h2></div>
    <div class="search-box">${icon('search', 18)}<input id="q" placeholder="サークルをさがす" autocomplete="off"></div>
    <div id="mine"></div>
    <h3 class="section-title">人気のサークル</h3>
    <div id="list" class="list"></div>
    <details class="card create-course">
      <summary>${icon('plus', 16)} サークルを作る</summary>
      ${canCreate ? html`
        <form class="stack" id="cf">
          <label class="field"><span>サークル名（2〜30文字）</span><input name="name" maxlength="30" required></label>
          <label class="field"><span>説明（任意・300文字まで）</span><textarea name="desc" rows="3" maxlength="300"></textarea></label>
          <p class="muted small">1人3つまで作れます。サークル専用の掲示板が自動でできます。</p>
          <button class="btn" type="submit">作る</button>
        </form>` : html`<p class="muted small">サークルは <b>Lv.3</b> から作れます（いまは Lv.${levelFromXp(state.me.xp)}）。投稿やミッションでレベルを上げよう！</p>`}
    </details>`);

  const card = (c) => html`
    <a class="thread-row circle-row" href="#/c/${c.id}">
      <div class="circle-icon">${icon('users', 22)}</div>
      <div class="thread-main">
        <div class="thread-title">${c.name}</div>
        <div class="thread-snippet">${c.description || '（説明なし）'}</div>
        <div class="thread-stats">${icon('users', 14)} ${c.member_count}人</div>
      </div>
    </a>`;

  const mineIds = [...state.myCircleIds];
  if (mineIds.length) {
    const { data } = await sb.from('circles').select('*').in('id', mineIds).order('name');
    mount(app.querySelector('#mine'), html`<h3 class="section-title">入っているサークル</h3><div class="list">${(data || []).map(card)}</div>`);
  }

  const show = async () => {
    const q = app.querySelector('#q').value.trim().replace(/[%_,()]/g, '');
    let req = sb.from('circles').select('*').order('member_count', { ascending: false }).order('id').limit(50);
    if (q) req = req.ilike('name', `%${q}%`);
    const { data, error } = await req;
    if (error) return showError(error);
    mount(app.querySelector('#list'), data.length ? data.map(card) : html`<p class="muted center">まだサークルがありません</p>`);
  };
  let t;
  app.querySelector('#q').oninput = () => { clearTimeout(t); t = setTimeout(show, 300); };
  await show();

  const cf = app.querySelector('#cf');
  if (cf) cf.onsubmit = async (e) => {
    e.preventDefault();
    await busy(cf.querySelector('button'), async () => {
      const { data, error } = await sb.rpc('create_circle', { p_name: cf.elements.name.value, p_description: cf.elements.desc.value });
      if (error) return showError(error);
      state.myCircleIds.add(data);
      toast('サークルを作りました！');
      await refreshPoints();
      go('/c/' + data);
    });
  };
}
