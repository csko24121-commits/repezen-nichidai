import {
  sb, state, html, mount, icon, showError, busy, loadMe, loadMasters, toast, confirmBox,
  getProfiles, forgetProfile, userChip, timeAgo, multiline,
} from '../lib.js';
import { profileForm, wireProfileForm, saveProfileForm } from './onboarding.js';

const sections = [
  { path: 'profile', label: 'プロフィール', detail: 'ニックネーム・学部・学科・学年', glyph: 'user', render: renderProfile },
  { path: 'privacy', label: 'プライバシーと安全', detail: '足あと・ブロックしたアカウント', glyph: 'shield', render: renderPrivacy },
  { path: 'feedback', label: '運営に意見を届ける', detail: '要望・不具合・感想', glyph: 'chat', render: renderFeedback },
  { path: 'account', label: 'アカウント管理', detail: 'ログアウト・退会', glyph: 'note', render: renderAccount },
];

function settingLink(href, label, glyph, detail = '', current = false) {
  return html`
    <a class="settings-link ${current ? 'settings-link-current' : ''}" href="${href}"
      ${current ? html`aria-current="page"` : ''}>
      <span class="settings-link-icon">${icon(glyph, 19)}</span>
      <span class="settings-link-copy"><strong>${label}</strong>
        ${detail ? html`<span>${detail}</span>` : ''}
      </span>
    </a>`;
}

export async function render(app, panel) {
  const me = state.me;
  const active = sections.find((section) => section.path === panel);
  mount(app, html`
    <div class="settings-layout ${active ? 'settings-layout-detail' : ''}">
      <nav class="settings-rail" aria-label="設定メニュー">
        <div class="settings-rail-heading">
          <h2>設定</h2>
        </div>
        <div class="settings-group">
          ${sections.map(({ path, label, glyph, detail }) =>
            settingLink('#/settings/' + path, label, glyph, detail, path === panel))}
        </div>
        <div class="settings-group">
          ${settingLink('#/terms', '利用規約・プライバシーポリシー', 'note')}
          ${me.is_admin ? settingLink('#/admin', '管理画面', 'shield') : ''}
        </div>
      </nav>
      ${active ? html`
        <section class="settings-panel" aria-labelledby="settings-panel-title">
          <header class="settings-panel-heading">
            <a class="settings-back settings-panel-back" href="#/settings">${icon('back', 16)} 設定一覧</a>
            <h2 id="settings-panel-title" tabindex="-1">${active.label}</h2>
          </header>
          <div class="settings-panel-content"></div>
        </section>` : ''}
    </div>`);
  if (!active) return;
  app.querySelector('#settings-panel-title').focus({ preventScroll: true });
  const content = app.querySelector('.settings-panel-content');
  await active.render(content, me);
}

async function renderProfile(content, me) {
  if (!state.faculties.length) {
    mount(content, html`<p role="status">学部と学科を読み込み中…</p>`);
    try {
      await loadMasters();
    } catch (error) {
      if (!content.isConnected) return;
      showError(error);
      mount(content, html`<p role="status">学部と学科を読み込めませんでした。</p>
        <button type="button" class="btn ghost" id="settings-retry-profile">再読み込み</button>`);
      content.querySelector('#settings-retry-profile').onclick = () => renderProfile(content, me);
      return;
    }
  }
  if (!content.isConnected) return;
  mount(content, html`<form class="stack" id="settings-profile">
    ${profileForm(me)}
    <label class="field"><span>ひとこと（60文字まで・プロフィールに表示されます）</span>
      <input name="bio" maxlength="60" value="${me.bio || ''}" placeholder="例：建築学科2年。カフェめぐりが好き" autocomplete="off"></label>
    <button class="btn" type="submit">保存</button>
  </form>`);
  const form = content.querySelector('#settings-profile');
  wireProfileForm(form, me);
  form.onsubmit = (event) => {
    event.preventDefault();
    return busy(form.querySelector('[type=submit]'), async () => {
      try {
        await saveProfileForm(form);
        const bio = form.elements.bio.value.trim();
        if (bio !== (me.bio || '')) {
          const { error } = await sb.rpc('update_my_bio', { p_bio: bio });
          if (error) throw error;
        }
        forgetProfile(me.id);
        await loadMe();
        toast('プロフィールを保存しました');
      } catch (error) {
        showError(error);
      }
    });
  };
}

async function renderPrivacy(content, me) {
  mount(content, html`
    <section class="settings-block">
      <h3>足あと</h3>
      <label class="settings-switch">
        <span>人のプロフィールを見たときに足あとを残す</span>
        <input type="checkbox" role="switch" id="settings-footprint" ${me.leave_footprints !== false ? 'checked' : ''}>
      </label>
    </section>
    <section class="settings-block">
      <h3>ブロックしたアカウント</h3>
      <div id="settings-blocked"></div>
    </section>`);
  const toggle = content.querySelector('#settings-footprint');
  toggle.onchange = () => busy(toggle, async () => {
    const leave = toggle.checked;
    try {
      const { error } = await sb.rpc('set_footprint_pref', { p_leave: leave });
      if (error) throw error;
      if (state.me?.id === me.id) state.me.leave_footprints = leave;
      toast(leave ? '足あとを残す設定にしました' : '足あとを残さない設定にしました');
    } catch (error) {
      toggle.checked = !leave;
      showError(error);
    }
  });
  await loadBlocked(content.querySelector('#settings-blocked'), me.id);
}

async function loadBlocked(container, userId) {
  mount(container, html`<p class="settings-muted" role="status">読み込み中…</p>`);
  try {
    const { data, error } = await sb.from('blocks').select('blocked_id').eq('blocker_id', userId);
    if (error) throw error;
    const blocked = data || [];
    const profiles = await getProfiles(blocked.map(({ blocked_id }) => blocked_id));
    if (!container.isConnected) return;
    mount(container, blocked.length ? html`
      <ul class="settings-blocked-list">
        ${blocked.map(({ blocked_id }) => html`<li class="settings-blocked-row">
          ${userChip(profiles[blocked_id], { link: false })}
          <button type="button" class="btn small ghost" data-unblock="${blocked_id}"
            aria-label="${profiles[blocked_id]?.nickname || 'アカウント'}のブロックを解除">解除</button>
        </li>`)}
      </ul>` : html`<p class="settings-muted" role="status">ブロックしたアカウントはいません。</p>`);
    container.querySelectorAll('[data-unblock]').forEach((button) => {
      button.onclick = () => busy(button, async () => {
        const { error: unblockError } = await sb.from('blocks').delete()
          .eq('blocked_id', button.dataset.unblock).eq('blocker_id', userId);
        if (unblockError) return showError(unblockError);
        toast('ブロックを解除しました');
        if (container.isConnected) await loadBlocked(container, userId);
      });
    });
  } catch (error) {
    if (!container.isConnected) return;
    showError(error);
    mount(container, html`<p role="status">ブロックしたアカウントを読み込めませんでした。</p>
      <button type="button" class="btn ghost" id="settings-retry-blocked">再読み込み</button>`);
    container.querySelector('#settings-retry-blocked').onclick = () => loadBlocked(container, userId);
  }
}

function renderAccount(content) {
  mount(content, html`
    <section class="settings-block">
      <h3>ログアウト</h3>
      <button type="button" class="btn ghost" id="settings-logout">ログアウト</button>
    </section>
    <section class="settings-block">
      <h3>退会</h3>
      <p class="settings-muted">投稿・時間割・ポイント・アイテムなどが削除されます。削除したデータは復元できません。</p>
      <button type="button" class="btn ghost danger-text" id="settings-delete">退会する</button>
    </section>`);
  const logout = content.querySelector('#settings-logout');
  logout.onclick = () => busy(logout, async () => {
    const { error } = await sb.auth.signOut();
    if (error) showError(error);
  });
  const remove = content.querySelector('#settings-delete');
  remove.onclick = () => busy(remove, async () => {
    if (!confirmBox('本当に退会しますか？\n投稿・時間割・ポイント・アイテムなど、すべてのデータが消えて元に戻せません。')) return;
    if (!confirmBox('最終確認です。退会してすべてのデータを削除します。')) return;
    const { error } = await sb.rpc('delete_my_account');
    if (error) return showError(error);
    await sb.auth.signOut({ scope: 'local' });
    toast('退会しました。ご利用ありがとうございました');
  });
}

// 運営に意見を届ける（マイページから移した）
const FB_CATS = ['要望', '不具合', '感想', 'その他'];
const FB_STATUS = { new: '送信ずみ', read: '運営が読みました', done: '対応しました' };

async function renderFeedback(content, me) {
  const { data: mine } = await sb.from('feedback').select('id, category, body, status, admin_note, created_at')
    .eq('user_id', me.id).order('created_at', { ascending: false }).limit(10);
  mount(content, html`
    <section class="feedback-card">
      <p class="small muted">「こんな機能がほしい」「ここが使いにくい」「バグを見つけた」など、なんでも送ってください。運営の2人が全部読んでいます。ほかの人には見えません。</p>
      <form class="feedback-form">
        <div class="feedback-cats" role="radiogroup" aria-label="意見の種類">
          ${FB_CATS.map((c, i) => html`<label><input type="radio" name="category" value="${c}" ${i === 0 ? 'checked' : ''}><span>${c}</span></label>`)}
        </div>
        <textarea name="body" rows="4" maxlength="1000" required placeholder="ここに書いてください"></textarea>
        <div class="feedback-foot"><span class="muted small feedback-count">0 / 1000</span><button class="btn" type="submit">送る</button></div>
      </form>
      ${(mine || []).length ? html`
        <details class="feedback-mine">
          <summary>送った意見（${mine.length}件）</summary>
          <ul>${mine.map((f) => html`
            <li>
              <div class="feedback-meta"><span class="feedback-status s-${f.status}">${FB_STATUS[f.status] || ''}</span><span class="muted small">${f.category}・${timeAgo(f.created_at)}</span></div>
              <div class="small">${multiline(f.body)}</div>
              ${f.admin_note ? html`<div class="feedback-reply small"><b>運営より：</b>${multiline(f.admin_note)}</div>` : ''}
            </li>`)}</ul>
        </details>` : ''}
    </section>`);
  const form = content.querySelector('.feedback-form');
  const counter = content.querySelector('.feedback-count');
  form.elements.body.oninput = () => { counter.textContent = `${form.elements.body.value.length} / 1000`; };
  form.onsubmit = (e) => {
    e.preventDefault();
    busy(form.querySelector('button[type=submit]'), async () => {
      const { error } = await sb.rpc('send_feedback', { p_category: form.elements.category.value, p_body: form.elements.body.value });
      if (error) throw error;
      toast('送りました！ありがとうございます');
      await renderFeedback(content, me);
    }).catch(showError);
  };
}
