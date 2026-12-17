import { sb, state, html, mount, loadMe, loadMasters, showError, busy, toast } from '../lib.js';
import { APP_NAME } from '../config.js';

// プロフィール入力フォーム（初回登録とマイページで共通）
export function profileForm(p = {}) {
  return html`
    <label class="field"><span>ニックネーム（2〜16文字・ほかの人に表示されます）</span>
      <input name="nickname" maxlength="16" required value="${p.nickname || ''}" placeholder="例：にちたろう" autocomplete="off"></label>
    <label class="field"><span>学部</span>
      <select name="faculty" required>
        <option value="">選んでください</option>
        ${state.faculties.map((f) => html`<option value="${f.id}" ${f.id === p.faculty_id ? 'selected' : ''}>${f.name}</option>`)}
      </select></label>
    <label class="field"><span>学科</span>
      <select name="department"></select>
      <small class="muted">一覧にない場合は「未設定」のままでOK（管理者があとで追加します）</small></label>
    <label class="field"><span>学年</span>
      <select name="grade">
        <option value="">ひみつ</option>
        ${[1, 2, 3, 4, 5, 6].map((g) => html`<option value="${g}" ${g === p.grade ? 'selected' : ''}>${g}年</option>`)}
      </select></label>
    <fieldset class="field"><legend>ほかの人に見せる情報（学部はいつも表示されます）</legend>
      <label class="check"><input type="checkbox" name="show_department" ${p.show_department ? 'checked' : ''}> 学科を見せる</label>
      <label class="check"><input type="checkbox" name="show_grade" ${p.show_grade ? 'checked' : ''}> 学年を見せる</label>
    </fieldset>`;
}

export function wireProfileForm(form, p = {}) {
  const fillDepts = () => {
    const fid = Number(form.faculty.value);
    const list = state.departments.filter((d) => d.faculty_id === fid);
    mount(form.department, html`<option value="">未設定</option>${list.map((d) => html`<option value="${d.id}" ${d.id === p.department_id ? 'selected' : ''}>${d.name}</option>`)}`);
  };
  form.faculty.onchange = fillDepts;
  fillDepts();
}

export async function saveProfileForm(form) {
  const { error } = await sb.rpc('update_my_profile', {
    p_nickname: form.nickname.value.trim(),
    p_faculty_id: Number(form.faculty.value) || null,
    p_department_id: Number(form.department.value) || null,
    p_grade: Number(form.grade.value) || null,
    p_show_department: form.show_department.checked,
    p_show_grade: form.show_grade.checked,
  });
  if (error) throw error;
}

export async function render(app) {
  if (!state.faculties.length) await loadMasters();
  const p = state.me || {};
  mount(app, html`
    <div class="card">
      <h2>ようこそ ${APP_NAME} へ！</h2>
      <p class="muted">はじめにプロフィールを登録してください。本名や学籍番号は入れないでください。</p>
      <form class="stack" id="f">
        ${profileForm(p)}
        <label class="check terms"><input type="checkbox" name="agree" required>
          <span><a href="#/terms" target="_blank">利用規約・プライバシーポリシー</a>を読んで同意します</span></label>
        <button class="btn big" type="submit">はじめる</button>
      </form>
      <button class="btn ghost small" id="logout">別のアカウントでログインする</button>
    </div>`);
  const form = app.querySelector('#f');
  wireProfileForm(form, p);
  form.onsubmit = async (e) => {
    e.preventDefault();
    await busy(form.querySelector('[type=submit]'), async () => {
      try {
        await saveProfileForm(form);
        const { error } = await sb.rpc('agree_terms', { p_chat: false });
        if (error) throw error;
        await loadMe();
        toast('登録しました！');
        if (location.hash === '#/' || location.hash === '') window.dispatchEvent(new HashChangeEvent('hashchange'));
        else location.hash = '#/';
      } catch (err) { showError(err); }
    });
  };
  app.querySelector('#logout').onclick = () => sb.auth.signOut();
}
