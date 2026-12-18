// 共通で使う道具（データベース接続・安全な表示・アバターなど）
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_KEY, {
  auth: { flowType: 'pkce', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
});

// ---------------------------------------------------------------------
// 安全なHTML作成：${} に入れた値は自動でエスケープされる（XSS対策）
// どうしてもHTMLをそのまま入れたいときだけ raw() を使う
// ---------------------------------------------------------------------
class Raw { constructor(s) { this.s = s; } toString() { return this.s; } }
export const raw = (s) => new Raw(s);

export function esc(s) {
  return String(s)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function renderVal(v) {
  if (v === null || v === undefined || v === false) return '';
  if (v instanceof Raw) return v.s;
  if (Array.isArray(v)) return v.map(renderVal).join('');
  return esc(v);
}

export function html(strings, ...vals) {
  let out = '';
  strings.forEach((s, i) => { out += s; if (i < vals.length) out += renderVal(vals[i]); });
  return new Raw(out);
}

export function mount(el, content) { el.innerHTML = renderVal(content); }

// 改行を<br>にして表示（エスケープ済み）
export function multiline(text) { return raw(esc(text || '').replace(/\n/g, '<br>')); }

// ---------------------------------------------------------------------
// 状態
// ---------------------------------------------------------------------
export const state = { session: null, me: null, faculties: [], departments: [] };

export async function loadMe() {
  const uid = state.session?.user?.id;
  if (!uid) { state.me = null; return null; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw error;
  state.me = data;
  return data;
}

export async function loadMasters() {
  const [f, d] = await Promise.all([
    sb.from('faculties').select('*').order('sort').order('id'),
    sb.from('departments').select('*').order('sort').order('id'),
  ]);
  if (f.error) throw f.error;
  if (d.error) throw d.error;
  state.faculties = f.data; state.departments = d.data;
}

export const facultyName = (id) => state.faculties.find((f) => f.id === id)?.name || '';
export const departmentName = (id) => state.departments.find((d) => d.id === id)?.name || '';

// 他のユーザーの公開プロフィール（キャッシュ付き）
const profileCache = new Map();
export async function getProfiles(ids) {
  const need = [...new Set(ids.filter((id) => id && !profileCache.has(id)))];
  if (need.length) {
    const { data, error } = await sb.from('public_profiles').select('*').in('id', need);
    if (error) throw error;
    data.forEach((p) => profileCache.set(p.id, p));
    need.forEach((id) => { if (!profileCache.has(id)) profileCache.set(id, { id, nickname: '退会したユーザー', equipped: {} }); });
  }
  return Object.fromEntries(ids.filter(Boolean).map((id) => [id, profileCache.get(id)]));
}
export function forgetProfile(id) { profileCache.delete(id); }

// ポイントを読み直して、増えていたらお知らせ
export async function refreshPoints() {
  const before = state.me?.points ?? 0;
  await loadMe();
  const diff = (state.me?.points ?? 0) - before;
  if (diff > 0) toast(`+${diff}pt ゲット！`, 'point');
  document.dispatchEvent(new CustomEvent('me-changed'));
}

// ---------------------------------------------------------------------
// 画面の小物
// ---------------------------------------------------------------------
export function toast(msg, kind = '') {
  const el = document.getElementById('toast');
  const item = document.createElement('div');
  item.className = 'toast-item ' + kind;
  item.textContent = msg;
  el.appendChild(item);
  setTimeout(() => item.classList.add('hide'), 2600);
  setTimeout(() => item.remove(), 3100);
}

// データベースのエラーを分かりやすい日本語に
export function errMsg(e) {
  const m = e?.message || String(e || '');
  if (/duplicate key/.test(m)) return 'すでに登録されています';
  if (/row-level security/.test(m)) return 'この操作はできません（権限がありません）';
  if (/permission denied/.test(m)) return 'この操作はできません';
  if (/Failed to fetch|NetworkError/.test(m)) return '通信できませんでした。電波を確認してください';
  if (/JWT|token/.test(m)) return 'ログインの有効期限が切れました。もう一度ログインしてください';
  return m;
}

export function showError(e) { console.error(e); toast(errMsg(e), 'error'); }

export function timeAgo(iso) {
  const t = new Date(iso).getTime();
  const s = Math.floor((Date.now() - t) / 1000);
  if (s < 60) return 'たった今';
  if (s < 3600) return `${Math.floor(s / 60)}分前`;
  if (s < 86400) return `${Math.floor(s / 3600)}時間前`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}日前`;
  const d = new Date(iso);
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`;
}

export function go(path) { location.hash = '#' + path; }

export function confirmBox(message) { return window.confirm(message); }

// フォームの送信ボタンを処理中は押せなくする
export async function busy(btn, fn) {
  if (btn.disabled) return;
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// モーダル（下から出てくるシート）
export function openSheet(content, onMount) {
  const wrap = document.createElement('div');
  wrap.className = 'sheet-wrap';
  wrap.innerHTML = `<div class="sheet" role="dialog" aria-modal="true"><button class="sheet-close" aria-label="閉じる">×</button><div class="sheet-body"></div></div>`;
  mount(wrap.querySelector('.sheet-body'), content);
  document.body.appendChild(wrap);
  const close = () => wrap.remove();
  wrap.addEventListener('click', (e) => { if (e.target === wrap) close(); });
  wrap.querySelector('.sheet-close').onclick = close;
  onMount?.(wrap.querySelector('.sheet-body'), close);
  return close;
}

// ---------------------------------------------------------------------
// アバター（レペゼン日大の「たま」キャラ）
// ---------------------------------------------------------------------
const COLORS = {
  col_sun: ['#FFB238', '#FF8A00'], col_sky: ['#7CC4FF', '#3D8BFD'], col_leaf: ['#9BDB7A', '#4CAF50'],
  col_sakura: ['#FFC2D6', '#FF7EA8'], col_lavender: ['#D3BFFF', '#9B7BEA'], col_mint: ['#A8F0DC', '#3CC9A0'],
  col_gold: ['#FFE07A', '#E0A800'],
};
let svgSeq = 0;

export function avatarSVG(eq = {}, size = 40) {
  const id = 'av' + (++svgSeq);
  const [c1, c2] = COLORS[eq.avatar_color] || COLORS.col_sun;
  let bg = `<rect width="100" height="100" rx="50" fill="#FFF3DC"/>`;
  switch (eq.avatar_bg) {
    case 'bg_sky': bg = `<defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#9ED8FF"/><stop offset="1" stop-color="#E6F5FF"/></linearGradient></defs><rect width="100" height="100" rx="50" fill="url(#${id}b)"/><ellipse cx="24" cy="26" rx="12" ry="5" fill="#fff" opacity=".9"/><ellipse cx="78" cy="20" rx="9" ry="4" fill="#fff" opacity=".9"/>`; break;
    case 'bg_sunset': bg = `<defs><linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#FF9A8B"/><stop offset=".6" stop-color="#FFC371"/><stop offset="1" stop-color="#FFE29F"/></linearGradient></defs><rect width="100" height="100" rx="50" fill="url(#${id}b)"/>`; break;
    case 'bg_night': bg = `<rect width="100" height="100" rx="50" fill="#232A4D"/><g fill="#FFF7C2"><circle cx="18" cy="24" r="1.6"/><circle cx="82" cy="18" r="1.3"/><circle cx="74" cy="34" r="1"/><circle cx="28" cy="80" r="1.2"/><circle cx="86" cy="70" r="1.5"/><circle cx="12" cy="56" r="1"/></g>`; break;
    case 'bg_sakura': bg = `<rect width="100" height="100" rx="50" fill="#FFE6EE"/><g fill="#FF9FBF" opacity=".85"><ellipse cx="18" cy="22" rx="4" ry="2.4" transform="rotate(-30 18 22)"/><ellipse cx="84" cy="28" rx="4" ry="2.4" transform="rotate(20 84 28)"/><ellipse cx="14" cy="72" rx="3.4" ry="2" transform="rotate(40 14 72)"/><ellipse cx="86" cy="78" rx="4" ry="2.4" transform="rotate(-15 86 78)"/></g>`; break;
  }
  const body = `<defs><radialGradient id="${id}g" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
    <circle cx="50" cy="56" r="30" fill="url(#${id}g)"/>
    <ellipse cx="39" cy="44" rx="7" ry="4" fill="#fff" opacity=".35"/>
    <circle cx="40" cy="56" r="3.6" fill="#2B2118"/><circle cx="60" cy="56" r="3.6" fill="#2B2118"/>
    <circle cx="41.2" cy="54.8" r="1.1" fill="#fff"/><circle cx="61.2" cy="54.8" r="1.1" fill="#fff"/>
    <ellipse cx="33" cy="64" rx="4.5" ry="2.6" fill="#FF6B6B" opacity=".35"/><ellipse cx="67" cy="64" rx="4.5" ry="2.6" fill="#FF6B6B" opacity=".35"/>
    <path d="M45 64 Q50 69 55 64" stroke="#2B2118" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  let outfit = '';
  switch (eq.avatar_outfit) {
    case 'out_ribbon': outfit = `<g transform="translate(64 30)"><path d="M0 0 L-12 -8 L-12 8 Z M0 0 L12 -8 L12 8 Z" fill="#FF5C8A"/><circle r="3.6" fill="#E63E6D"/></g>`; break;
    case 'out_glasses': outfit = `<g fill="none" stroke="#2B2118" stroke-width="2"><circle cx="40" cy="56" r="7.5"/><circle cx="60" cy="56" r="7.5"/><path d="M47.5 56 H52.5"/></g>`; break;
    case 'out_headphones': outfit = `<path d="M22 58 Q22 22 50 22 Q78 22 78 58" fill="none" stroke="#3A3F58" stroke-width="5" stroke-linecap="round"/><rect x="15" y="52" width="11" height="17" rx="5" fill="#3D8BFD"/><rect x="74" y="52" width="11" height="17" rx="5" fill="#3D8BFD"/>`; break;
    case 'out_gradcap': outfit = `<g><path d="M50 14 L82 26 L50 38 L18 26 Z" fill="#2B2118"/><rect x="36" y="29" width="28" height="9" rx="2" fill="#2B2118"/><path d="M78 27 L78 42" stroke="#FFC233" stroke-width="2"/><circle cx="78" cy="43" r="2.6" fill="#FFC233"/></g>`; break;
    case 'out_crown': outfit = `<g><path d="M32 34 L35 16 L44 27 L50 12 L56 27 L65 16 L68 34 Z" fill="#FFC233" stroke="#E09B00" stroke-width="1.5" stroke-linejoin="round"/><circle cx="50" cy="26" r="2.4" fill="#FF5C8A"/></g>`; break;
  }
  let frame = '';
  switch (eq.avatar_frame) {
    case 'fr_silver': frame = `<circle cx="50" cy="50" r="47" fill="none" stroke="#B8C1CC" stroke-width="5"/>`; break;
    case 'fr_gold': frame = `<defs><linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FFE58A"/><stop offset=".5" stop-color="#E0A800"/><stop offset="1" stop-color="#FFF0B3"/></linearGradient></defs><circle cx="50" cy="50" r="47" fill="none" stroke="url(#${id}f)" stroke-width="5.5"/>`; break;
    case 'fr_rainbow': frame = `<defs><linearGradient id="${id}f" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF5C8A"/><stop offset=".25" stop-color="#FFC233"/><stop offset=".5" stop-color="#4CD07D"/><stop offset=".75" stop-color="#3D8BFD"/><stop offset="1" stop-color="#9B7BEA"/></linearGradient></defs><circle cx="50" cy="50" r="47" fill="none" stroke="url(#${id}f)" stroke-width="6"/>`; break;
  }
  return raw(`<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${bg}${body}${outfit}${frame}</svg>`);
}

// 装飾の種類はここに書いたものだけ許可（データベースの値をそのままclassに使わない）
const NAME_STYLES = ['ns_glow_pink', 'ns_glow_blue', 'ns_gold', 'ns_rainbow'];
const TEXT_STYLES = ['ts_color', 'ts_big', 'ts_glow', 'ts_big_glow'];

export function nameClass(p) { const s = p?.equipped?.name_style; return NAME_STYLES.includes(s) ? s : ''; }
export function textClass(p) { const s = p?.equipped?.text_style; return TEXT_STYLES.includes(s) ? s : ''; }

export function userChip(p, opts = {}) {
  const sub = [p?.faculty_name, p?.department_name, p?.grade ? `${p.grade}年` : ''].filter(Boolean).join(' ');
  return html`<span class="user-chip">${avatarSVG(p?.equipped, opts.size || 32)}<span class="user-chip-text"><span class="nick ${nameClass(p)}">${p?.nickname || '…'}</span>${opts.sub && sub ? html`<span class="user-sub">${sub}</span>` : ''}</span></span>`;
}

// ---------------------------------------------------------------------
// アイコン（SVG）
// ---------------------------------------------------------------------
const ICONS = {
  home: '<path d="M3 11 12 4l9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  table: '<rect x="3" y="4" width="18" height="17" rx="2"/><path d="M3 9h18M9 4v17M15 4v17"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/>',
  shop: '<path d="M4 8h16l-1 12H5zM8 8V6a4 4 0 0 1 8 0v2"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1-4 4-6 8-6s7 2 8 6"/>',
  heart: '<path d="M12 20s-7-4.5-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.5-7 10-7 10z"/>',
  reply: '<path d="M4 5h16v11H9l-5 4z"/>',
  flag: '<path d="M5 21V4h11l-1.5 4L16 12H5"/>',
  trash: '<path d="M5 7h14M10 7V4h4v3M7 7l1 13h8l1-13"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  back: '<path d="M15 5l-7 7 7 7"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1L3.2 9.5l6.1-.9z"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
};
export function icon(name, size = 20) {
  return raw(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);
}

export function sunLogo(size = 28) {
  return raw(`<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><g stroke="#FFB238" stroke-width="7" stroke-linecap="round"><path d="M50 4v10M50 86v10M4 50h10M86 50h10M17 17l7 7M76 76l7 7M17 83l7-7M76 24l7-7"/></g><circle cx="50" cy="50" r="28" fill="#FF8A00"/><circle cx="41" cy="49" r="3.6" fill="#2B2118"/><circle cx="59" cy="49" r="3.6" fill="#2B2118"/><path d="M44 58 Q50 63 56 58" stroke="#2B2118" stroke-width="3" fill="none" stroke-linecap="round"/></svg>`);
}

// 通報ダイアログ（掲示板・チャット共通）
export function reportDialog(targetType, targetId) {
  openSheet(html`
    <h3>通報する</h3>
    <p class="muted small">運営（管理者）だけが内容を確認します。相手に通報したことは伝わりません。</p>
    <form class="stack">
      <label class="field"><span>理由</span>
        <select name="reason">
          <option>悪口・いやがらせ</option><option>個人情報を聞かれた・書かれている</option>
          <option>性的な内容</option><option>宣伝・スパム</option><option>その他</option>
        </select></label>
      <label class="field"><span>くわしく（任意）</span><textarea name="detail" maxlength="400" rows="3"></textarea></label>
      <button class="btn danger" type="submit">通報する</button>
    </form>`, (body, close) => {
    body.querySelector('form').onsubmit = async (e) => {
      e.preventDefault();
      const f = e.target;
      const reason = (f.reason.value + (f.detail.value.trim() ? '：' + f.detail.value.trim() : '')).slice(0, 500);
      await busy(f.querySelector('button'), async () => {
        const { error } = await sb.from('reports').insert({ target_type: targetType, target_id: targetId, reason });
        if (error) return showError(error);
        toast('通報しました。ご協力ありがとうございます');
        close();
      });
    };
  });
}

// ---------------------------------------------------------------------
// 困りごと相談（カテゴリ・状態・一覧の行・相談フォーム）
// ---------------------------------------------------------------------
export const CATEGORIES = [
  ['class', '履修・授業'], ['exam', '課題・テスト'], ['campus', 'キャンパス・生活'], ['club', 'サークル・バイト'],
  ['job', '就活・キャリア'], ['procedure', '手続き・制度'], ['chat', '雑談'], ['other', 'その他'],
];
export const catLabel = (c) => (CATEGORIES.find((x) => x[0] === c) || CATEGORIES[CATEGORIES.length - 1])[1];

export function statusBadge(t) {
  if (t.solved_at) return html`<span class="badge-solved">解決済み</span>`;
  if (!t.reply_count) return html`<span class="badge-wait">回答待ち</span>`;
  return html`<span class="badge-open">受付中</span>`;
}

export const THREAD_COLS = 'id,title,body,board_id,author_id,reply_count,like_count,created_at,last_activity_at,category,solved_at,boards(name,kind)';

export function threadRow(t, author, opts = {}) {
  return html`
    <a class="thread-row ${t.solved_at ? 'is-solved' : ''}" href="#/t/${t.id}">
      ${avatarSVG(author?.equipped, 36)}
      <div class="thread-main">
        <div class="thread-tags">${statusBadge(t)}<span class="tag cat-${t.category || 'other'}">${catLabel(t.category)}</span>${opts.board && t.boards?.name ? html`<span class="muted small">${t.boards.name}</span>` : ''}</div>
        <div class="thread-title">${t.title}</div>
        ${opts.snippet ? html`<div class="thread-snippet">${t.body.slice(0, 80)}</div>` : ''}
        <div class="thread-meta"><span class="nick ${nameClass(author)}">${author?.nickname}</span> · ${timeAgo(t.created_at)}　${icon('reply', 13)} ${t.reply_count}　${icon('heart', 13)} ${t.like_count}</div>
      </div>
    </a>`;
}

// 相談するフォーム。boards: [{id, name}]（書き込める掲示板だけ）
export function askSheet(boards, selectedId, onDone) {
  openSheet(html`
    <h3>困りごとを相談する</h3>
    <p class="muted small">日大生のだれかが答えてくれます。いい回答には「ベストアンサー」を選んでね。</p>
    <form class="stack">
      <label class="field"><span>どこで聞く？</span>
        <select name="board">${boards.map((b) => html`<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${b.name}</option>`)}</select></label>
      <label class="field"><span>カテゴリ</span>
        <select name="category">${CATEGORIES.map(([v, l]) => html`<option value="${v}">${l}</option>`)}</select></label>
      <label class="field"><span>タイトル（質問をひとことで）</span><input name="title" maxlength="80" required placeholder="例：〇〇先生のテストって持ち込みOK？"></label>
      <label class="field"><span>くわしく</span><textarea name="body" rows="5" maxlength="4000" required placeholder="困っていること、知りたいことを書いてね"></textarea></label>
      <p class="muted small">本名・学籍番号・連絡先など、個人が特定できる情報は書かないでください。</p>
      <button class="btn big" type="submit">相談を投稿する</button>
    </form>`, (body, close) => {
    const f = body.querySelector('form');
    f.onsubmit = async (e) => {
      e.preventDefault();
      await busy(f.querySelector('button'), async () => {
        const { data, error } = await sb.from('threads').insert({
          board_id: Number(f.elements.board.value), category: f.elements.category.value,
          title: f.elements.title.value, body: f.elements.body.value,
        }).select('id').single();
        if (error) return showError(error);
        close();
        await refreshPoints();
        onDone ? onDone(data.id) : go('/t/' + data.id);
      });
    };
  });
}

// 自分が書き込める掲示板（相談フォームの選択肢）
export async function myPostableBoards() {
  const me = state.me;
  const filters = ['kind.eq.all', `faculty_id.eq.${me.faculty_id}`];
  if (me.department_id) filters.push(`department_id.eq.${me.department_id}`);
  const { data, error } = await sb.from('boards').select('id,kind,name').or(filters.join(','));
  if (error) throw error;
  const order = { all: 0, faculty: 1, department: 2 };
  const list = data.sort((a, b) => order[a.kind] - order[b.kind]).map((b) => ({ id: b.id, name: b.kind === 'all' ? '全体（日大生みんな）' : b.name }));
  return list;
}
