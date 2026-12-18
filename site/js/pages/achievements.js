// 実績バッジ（集めて、ひとつを名前の横に飾れる）
import { sb, state, html, mount, icon, showError, busy, loadMe, toast, checkNewAchievements, forgetProfile } from '../lib.js';

export async function render(app) {
  await sb.rpc('refresh_my_achievements');   // 取りこぼしがあれば解除
  await loadMe();
  await checkNewAchievements();

  const draw = async () => {
    const { data, error } = await sb.from('user_achievements').select('code, unlocked_at').eq('user_id', state.me.id);
    if (error) throw error;
    const mine = new Map((data || []).map((x) => [x.code, x.unlocked_at]));
    const badge = state.me.equipped?.badge;

    mount(app, html`
      <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>実績バッジ</h2></div>
      <p class="muted small">${mine.size}/${state.achievements.length} 解除。解除したバッジは、ひとつ名前の横に飾れます。</p>
      <div class="ach-grid">
        ${state.achievements.map((a) => {
          const has = mine.has(a.code);
          return html`
            <div class="ach ${has ? 'has' : 'locked'} ${badge === a.code ? 'on' : ''}">
              <div class="ach-icon">${has ? a.icon : '？'}</div>
              <b>${a.name}</b>
              <span class="muted small">${a.description}</span>
              <span class="small">ごほうび ${a.reward}pt</span>
              ${has ? (badge === a.code
                ? html`<button class="btn small ghost" data-badge="">飾るのをやめる</button>`
                : html`<button class="btn small" data-badge="${a.code}">名前の横に飾る</button>`) : ''}
            </div>`;
        })}
      </div>`);

    app.querySelectorAll('[data-badge]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        const { error: e } = await sb.rpc('equip_badge', { p_code: b.dataset.badge || null });
        if (e) return showError(e);
        await loadMe();
        forgetProfile(state.me.id);
        document.dispatchEvent(new CustomEvent('me-changed'));
        toast(b.dataset.badge ? 'バッジを飾りました' : 'バッジを外しました');
        await draw();
      });
    });
  };
  await draw();
}
