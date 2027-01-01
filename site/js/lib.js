// 共通で使う道具（データベース接続・安全な表示・アバターなど）
import { createClient } from '@supabase/supabase-js';
import { SUPABASE_URL, SUPABASE_KEY } from './config.js';
import { AVATAR_SKINS as BASE_SKINS } from './avatar-skins.js';
import { EXTRA_SKINS } from './avatar-extra.js';
const AVATAR_SKINS = { ...BASE_SKINS, ...EXTRA_SKINS };
const CHARACTER_SKINS = new Set([
  'character_calico', 'character_shiba', 'character_sparrow', 'character_onigiri',
  'character_red-panda', 'character_capybara', 'character_king-penguin', 'character_pudding',
  'character_shoebill', 'character_fennec', 'character_axolotl', 'character_dumbo-octopus',
  'character_pangolin', 'character_leafy-seadragon', 'character_saiga', 'character_aye-aye',
  'character_hamster', 'character_chick', 'character_tree-frog', 'character_hedgehog',
  'character_owl', 'character_seal', 'character_clione', 'character_sunfish',
  'character_chameleon', 'character_whale-shark', 'character_platypus', 'character_morpho',
  'character_peze-panda', 'character_peze-caramel', 'character_peze-clownfish',
  'character_peze-knight', 'character_peze-wizard', 'character_peze-centaur',
  'character_peze-ninetail', 'character_peze-dragon', 'character_peze-phoenix',
  'character_peze-momotaro', 'character_peze-redhood', 'character_peze-santa', 'character_peze-ninja',
  'character_peze-pirate', 'character_peze-vampire', 'character_peze-astronaut', 'character_peze-kappa',
  'character_peze-mermaid', 'character_peze-kaguya', 'character_peze-tengu', 'character_peze-pharaoh',
  'character_peze-unicorn', 'character_peze-haniwa', 'character_peze-amabie', 'character_peze-isopod',
  'character_taiyaki', 'character_cream-soda', 'character_java-sparrow',
  'character_tanuki', 'character_otter', 'character_long-tailed-tit',
  'character_tamandua', 'character_garden-eel', 'character_flying-squirrel',
  'character_okapi', 'character_dugong', 'character_aardvark',
]);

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
export const state = { session: null, me: null, faculties: [], departments: [], achievements: [], achMap: {}, myCircleIds: new Set(), achCount: null };

export async function loadMe() {
  const uid = state.session?.user?.id;
  if (!uid) { state.me = null; return null; }
  const { data, error } = await sb.from('profiles').select('*').eq('id', uid).maybeSingle();
  if (error) throw error;
  state.me = data;
  if (data) {
    // 入っているサークル（サークルの掲示板に書き込めるかの判定に使う）
    const { data: cm } = await sb.from('circle_members').select('circle_id').eq('user_id', uid);
    state.myCircleIds = new Set((cm || []).map((x) => x.circle_id));
  }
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

// ---------------------------------------------------------------------
// レベルと称号（データベースの level_for と同じ計算）
// ---------------------------------------------------------------------
export const levelFromXp = (xp) => Math.min(99, Math.floor(Math.sqrt(Math.max(xp || 0, 0) / 20)) + 1);
export const xpForLevel = (lv) => 20 * (lv - 1) * (lv - 1);
const TITLES = [[1, '新入生'], [3, '日大デビュー'], [5, 'キャンパスの住人'], [8, '常連さん'], [12, '学科の顔'],
  [16, '学部の有名人'], [20, '日大の主'], [30, 'キャンパスの伝説'], [50, '生ける伝説']];
export function titleFor(level) {
  let t = TITLES[0][1];
  TITLES.forEach(([lv, name]) => { if (level >= lv) t = name; });
  return t;
}
export function levelOf(p) { return p?.level ?? (p?.xp !== undefined ? levelFromXp(p.xp) : null); }

// 経験値バー（いまのレベルの中で何％進んだか）
export function xpBar(xp) {
  const lv = levelFromXp(xp);
  const from = xpForLevel(lv);
  const to = xpForLevel(lv + 1);
  const pct = lv >= 99 ? 100 : Math.round(((xp - from) / (to - from)) * 100);
  return html`<div class="xp"><div class="xp-top"><b>Lv.${lv}</b><span class="title-chip">${titleFor(lv)}</span>
    <span class="muted small">${lv >= 99 ? 'MAX' : `次まで ${to - xp}xp`}</span></div>
    <div class="xp-bar"><div class="xp-fill" style="width:${pct}%"></div></div></div>`;
}

// 実績バッジのアイコン（名前の横に飾ったもの）
export function badgeIcon(p) {
  const a = state.achMap[p?.equipped?.badge];
  return a ? html`<span class="badge-icon" title="${a.name}">${a.icon}</span>` : '';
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
  const beforeLv = levelFromXp(state.me?.xp ?? 0);
  await loadMe();
  const diff = (state.me?.points ?? 0) - before;
  if (diff > 0) toast(`+${diff}pt ゲット！`, 'point');
  const lv = levelFromXp(state.me?.xp ?? 0);
  if (lv > beforeLv) toast(`レベルアップ！ Lv.${lv}「${titleFor(lv)}」`, 'level');
  document.dispatchEvent(new CustomEvent('me-changed'));
}

// 新しく解除された実績があればお知らせ
export async function checkNewAchievements() {
  const uid = state.me?.id;
  if (!uid) return;
  const { data } = await sb.from('user_achievements').select('code, unlocked_at').eq('user_id', uid);
  const codes = (data || []).map((x) => x.code);
  if (state.achCount !== null && codes.length > state.achCount) {
    const latest = (data || []).slice().sort((a, b) => (a.unlocked_at < b.unlocked_at ? 1 : -1))[0];
    const a = state.achMap[latest?.code];
    toast(a ? `${a.icon} 実績「${a.name}」を解除！` : '実績を解除しました！', 'level');
  }
  state.achCount = codes.length;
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
const BASE_COLORS = ['#FFB238', '#FF8A00'];
const own = (obj, key) => typeof key === 'string' && Object.hasOwn(obj, key);
let svgSeq = 0;

// レアなキャラのアイコンはキラッと光る（ガチャのレア度と合わせる。変えたらここも直す）
const SSR_SKINS = new Set(['character_peze-ninetail', 'character_peze-dragon', 'character_peze-phoenix', 'character_peze-unicorn']);
const SR_SKINS = new Set(['character_shoebill', 'character_dumbo-octopus', 'character_pangolin', 'character_leafy-seadragon',
  'character_saiga', 'character_aye-aye', 'character_peze-centaur', 'character_peze-mermaid', 'character_peze-amabie',
  'character_peze-isopod', 'character_clione', 'character_whale-shark', 'character_platypus', 'character_morpho',
  'character_tamandua', 'character_okapi', 'character_dugong', 'character_aardvark']);
const STAR = 'M0-10C1-2 2-1 10 0C2 1 1 2 0 10C-1 2-2 1-10 0C-2-1-1-2 0-10Z';
const sparkle = (x, y, r, begin, dur = 2.4) => html`<g transform="translate(${x} ${y}) scale(${r / 10})"><path d="${STAR}" fill="#FFF7C2" stroke="#FFB800" stroke-width="1.5" opacity="0">
  <animate attributeName="opacity" values="0;1;0;0" keyTimes="0;.15;.35;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/>
  <animateTransform attributeName="transform" type="scale" values="0.2;1.2;0.2;0.2" keyTimes="0;.15;.35;1" dur="${dur}s" begin="${begin}s" repeatCount="indefinite"/></path></g>`;

export function avatarSVG(eq = {}, size = 40) {
  if (CHARACTER_SKINS.has(eq?.avatar_skin)) {
    const code = eq.avatar_skin;
    const ssr = SSR_SKINS.has(code), sr = !ssr && SR_SKINS.has(code);
    const href = `img/gacha-characters/${code}.png`;
    if (!ssr && !sr) {
      return html`<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
        <image href="${href}" width="100" height="100"/>
      </svg>`;
    }
    const id = 'avr' + (++svgSeq);
    return html`<svg class="avatar ${ssr ? 'av-ssr' : 'av-sr'}" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <mask id="${id}m" style="mask-type:alpha"><image href="${href}" width="100" height="100"/></mask>
        <linearGradient id="${id}g" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity=".85"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>
      </defs>
      <image href="${href}" width="100" height="100"/>
      <g class="av-fx">
        <g mask="url(#${id}m)"><rect y="-10" width="${ssr ? 34 : 24}" height="120" fill="url(#${id}g)" transform="skewX(-20)">
          <animate attributeName="x" values="-60;150;150" keyTimes="0;.3;1" dur="${ssr ? 2.6 : 4}s" repeatCount="indefinite"/></rect></g>
        ${ssr ? html`${sparkle(84, 16, 11, 0.2)}${sparkle(13, 34, 8, 1.1)}${sparkle(86, 80, 9, 1.8)}` : sparkle(84, 16, 8, 0.6, 3.2)}
      </g>
    </svg>`;
  }
  const id = 'av' + (++svgSeq);
  const skin = Object.hasOwn(AVATAR_SKINS, eq.avatar_skin) ? AVATAR_SKINS[eq.avatar_skin] : null;
  if (skin?.shape) return raw(`<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${skin.shape}</svg>`);
  const [c1, c2] = skin?.colors || BASE_COLORS;
  let bg = `<rect width="100" height="100" rx="50" fill="#FFF3DC"/>`;
  const body = `<defs><radialGradient id="${id}g" cx=".38" cy=".32" r=".75"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></radialGradient></defs>
    <circle cx="50" cy="56" r="30" fill="url(#${id}g)"/>
    <ellipse cx="39" cy="44" rx="7" ry="4" fill="#fff" opacity=".35"/>
    <circle cx="40" cy="56" r="3.6" fill="#2B2118"/><circle cx="60" cy="56" r="3.6" fill="#2B2118"/>
    <circle cx="41.2" cy="54.8" r="1.1" fill="#fff"/><circle cx="61.2" cy="54.8" r="1.1" fill="#fff"/>
    <ellipse cx="33" cy="64" rx="4.5" ry="2.6" fill="#FF6B6B" opacity=".35"/><ellipse cx="67" cy="64" rx="4.5" ry="2.6" fill="#FF6B6B" opacity=".35"/>
    <path d="M45 64 Q50 69 55 64" stroke="#2B2118" stroke-width="2.4" fill="none" stroke-linecap="round"/>`;
  if (skin) bg = `<circle cx="50" cy="50" r="50" fill="${skin.background}"/>${skin.scenery}`;
  const outfit = skin?.outfit || '';
  const frame = skin ? `<circle cx="50" cy="50" r="47" fill="none" stroke="${skin.frame}" stroke-width="4"/>` : '';
  return raw(`<svg class="avatar" width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true">${bg}${body}${outfit}${frame}</svg>`);
}

// ---------------------------------------------------------------------
// マイルームの家具（SVG）。ここにある家具だけ表示する
// ---------------------------------------------------------------------
const FURN = {
  fur_desk: '<rect x="6" y="26" width="48" height="6" rx="2" fill="#B07A4B"/><rect x="9" y="32" width="4" height="20" fill="#8A5A33"/><rect x="47" y="32" width="4" height="20" fill="#8A5A33"/><rect x="30" y="32" width="17" height="10" rx="1" fill="#C68C5A"/><circle cx="38.5" cy="37" r="1.3" fill="#6B4423"/><rect x="12" y="18" width="12" height="8" rx="1" fill="#7CC4FF"/>',
  fur_chair: '<rect x="18" y="10" width="24" height="22" rx="4" fill="#E07A5F"/><rect x="16" y="32" width="28" height="6" rx="2" fill="#C2603F"/><rect x="19" y="38" width="3" height="16" fill="#7A4A2E"/><rect x="38" y="38" width="3" height="16" fill="#7A4A2E"/>',
  fur_plant: '<path d="M22 40h16l-2 14H24z" fill="#D9825B"/><path d="M30 40C30 28 20 24 16 16c8 2 14 8 14 18 0-12 6-20 14-22-4 8-10 14-14 28z" fill="#3CB371"/>',
  fur_bed: '<rect x="4" y="28" width="52" height="16" rx="3" fill="#F3E9DC"/><rect x="4" y="20" width="10" height="30" rx="3" fill="#A0704A"/><rect x="16" y="24" width="14" height="8" rx="4" fill="#fff" stroke="#E5D8C8"/><rect x="24" y="30" width="32" height="14" rx="3" fill="#7CC4FF"/><rect x="50" y="44" width="4" height="8" fill="#A0704A"/>',
  fur_shelf: '<rect x="12" y="6" width="36" height="50" rx="2" fill="#A0704A"/><rect x="15" y="9" width="30" height="13" fill="#F6E7D3"/><rect x="15" y="25" width="30" height="13" fill="#F6E7D3"/><rect x="15" y="41" width="30" height="12" fill="#F6E7D3"/><rect x="17" y="11" width="4" height="11" fill="#E5484D"/><rect x="22" y="12" width="4" height="10" fill="#3D8BFD"/><rect x="27" y="10" width="3" height="12" fill="#3CB371"/><rect x="18" y="27" width="5" height="11" fill="#FFB238"/><rect x="24" y="28" width="4" height="10" fill="#9B7BEA"/><rect x="34" y="43" width="8" height="10" rx="1" fill="#FF7EA8"/>',
  fur_lamp: '<path d="M20 8h20l6 16H14z" fill="#FFE07A"/><rect x="28" y="24" width="4" height="26" fill="#8C7B6B"/><rect x="20" y="50" width="20" height="4" rx="2" fill="#6B5B4B"/>',
  fur_sofa: '<rect x="6" y="22" width="48" height="16" rx="6" fill="#3D8BFD"/><rect x="4" y="30" width="10" height="18" rx="4" fill="#2F6FD0"/><rect x="46" y="30" width="10" height="18" rx="4" fill="#2F6FD0"/><rect x="12" y="34" width="36" height="12" rx="3" fill="#5A9EFF"/><rect x="8" y="48" width="4" height="5" fill="#2B2118"/><rect x="48" y="48" width="4" height="5" fill="#2B2118"/>',
  fur_tv: '<rect x="8" y="12" width="44" height="28" rx="3" fill="#2B2118"/><rect x="11" y="15" width="38" height="22" rx="1" fill="#7CC4FF"/><path d="M14 33l8-8 6 6 5-4 13 6v4H14z" fill="#3CB371" opacity=".8"/><rect x="18" y="42" width="24" height="10" rx="2" fill="#A0704A"/>',
  fur_clock: '<rect x="20" y="4" width="20" height="52" rx="4" fill="#8A5A33"/><circle cx="30" cy="16" r="8" fill="#FFF8E7" stroke="#6B4423" stroke-width="1.5"/><path d="M30 16V11M30 16l4 2" stroke="#2B2118" stroke-width="1.5" stroke-linecap="round"/><rect x="26" y="28" width="8" height="22" rx="2" fill="#6B4423"/><circle cx="30" cy="44" r="3" fill="#FFC233"/>',
  fur_cushion: '<rect x="12" y="30" width="36" height="22" rx="10" fill="#FFC2D6"/><circle cx="24" cy="41" r="1.8" fill="#2B2118"/><circle cx="36" cy="41" r="1.8" fill="#2B2118"/><path d="M27 45q3 3 6 0" stroke="#2B2118" stroke-width="1.5" fill="none"/>',
  fur_mug: '<rect x="20" y="28" width="18" height="22" rx="3" fill="#fff" stroke="#3D8BFD" stroke-width="2"/><path d="M38 33h4a5 5 0 0 1 0 10h-4" fill="none" stroke="#3D8BFD" stroke-width="2"/><path d="M25 22c0-3 3-3 3-6M31 22c0-3 3-3 3-6" stroke="#C9BBA9" stroke-width="1.5" fill="none"/>',
  fur_books: '<rect x="14" y="44" width="34" height="8" rx="1" fill="#E5484D"/><rect x="17" y="36" width="30" height="8" rx="1" fill="#3D8BFD"/><rect x="12" y="28" width="32" height="8" rx="1" fill="#3CB371"/><rect x="16" y="20" width="28" height="8" rx="1" fill="#FFB238"/><path d="M19 24h20" stroke="#fff" stroke-width="1"/>',
  fur_kotatsu: '<circle cx="24" cy="16" r="4" fill="#FF8A00"/><circle cx="33" cy="16" r="4" fill="#FF8A00"/><rect x="6" y="20" width="48" height="6" rx="2" fill="#B07A4B"/><path d="M8 26h44l4 24H4z" fill="#E5484D"/><path d="M10 32h40M8 40h44" stroke="#FFC2D6" stroke-width="2"/>',
  fur_guitar: '<path d="M30 4l4 4-6 18" stroke="#6B4423" stroke-width="4" stroke-linecap="round" fill="none"/><circle cx="24" cy="44" r="12" fill="#E09B4A"/><circle cx="27" cy="32" r="8" fill="#E09B4A"/><circle cx="25" cy="40" r="3.5" fill="#6B4423"/>',
  fur_cat: '<ellipse cx="30" cy="44" rx="16" ry="10" fill="#FFB238"/><circle cx="22" cy="34" r="10" fill="#FFB238"/><path d="M14 28l2-9 6 6zM24 25l6-6 1 9z" fill="#FFB238"/><circle cx="19" cy="34" r="1.5" fill="#2B2118"/><circle cx="25" cy="34" r="1.5" fill="#2B2118"/><path d="M46 44q8-2 6-12" stroke="#FFB238" stroke-width="4" fill="none" stroke-linecap="round"/>',
  fur_trophy: '<path d="M20 8h20v12a10 10 0 0 1-20 0z" fill="#FFC233"/><path d="M20 12h-6a6 6 0 0 0 6 8M40 12h6a6 6 0 0 1-6 8" stroke="#E0A800" stroke-width="2.5" fill="none"/><rect x="27" y="30" width="6" height="10" fill="#E0A800"/><rect x="20" y="40" width="20" height="8" rx="2" fill="#8A5A33"/>',
  fur_piano: '<rect x="6" y="14" width="48" height="30" rx="3" fill="#2B2118"/><rect x="8" y="30" width="44" height="8" fill="#fff"/><path d="M14 30v5M20 30v5M30 30v5M36 30v5M42 30v5" stroke="#2B2118" stroke-width="3"/><rect x="10" y="44" width="4" height="10" fill="#2B2118"/><rect x="46" y="44" width="4" height="10" fill="#2B2118"/>',
  fur_aquarium: '<rect x="6" y="14" width="48" height="32" rx="3" fill="#9ED8FF" stroke="#5A7A99" stroke-width="2"/><path d="M14 30l6-4v8zM20 30q6-6 12 0q-6 6-12 0" fill="#FF8A00"/><path d="M36 22l5-3v6zM41 22q5-5 10 0q-5 5-10 0" fill="#FF5C8A"/><path d="M10 46c2-8 4-8 4-14M46 46c-2-6 2-8 0-14" stroke="#3CB371" stroke-width="2" fill="none"/><rect x="10" y="46" width="40" height="8" fill="#6B5B4B"/>',
  fur_sakura: '<rect x="27" y="30" width="6" height="24" fill="#8A5A33"/><circle cx="30" cy="20" r="14" fill="#FFC2D6"/><circle cx="18" cy="26" r="9" fill="#FFB0C8"/><circle cx="42" cy="26" r="9" fill="#FFB0C8"/><circle cx="24" cy="14" r="3" fill="#fff" opacity=".7"/>',
  fur_arcade: '<path d="M14 4h32v50H14z" fill="#9B7BEA"/><rect x="18" y="10" width="24" height="18" rx="2" fill="#232A4D"/><path d="M22 22l4-6 4 4 4-6 4 8" stroke="#4CD07D" stroke-width="2" fill="none"/><rect x="14" y="30" width="32" height="8" fill="#7B5BD8"/><circle cx="22" cy="34" r="2.5" fill="#E5484D"/><circle cx="32" cy="34" r="2" fill="#FFC233"/><circle cx="38" cy="34" r="2" fill="#3D8BFD"/>',
  fur_robot: '<rect x="18" y="20" width="24" height="22" rx="4" fill="#B8C1CC"/><rect x="21" y="6" width="18" height="14" rx="4" fill="#D6DDE5"/><circle cx="26" cy="13" r="2.5" fill="#3D8BFD"/><circle cx="34" cy="13" r="2.5" fill="#3D8BFD"/><path d="M30 6V2" stroke="#8C99A6" stroke-width="2"/><circle cx="30" cy="2.5" r="2" fill="#E5484D"/><rect x="12" y="24" width="6" height="14" rx="3" fill="#8C99A6"/><rect x="42" y="24" width="6" height="14" rx="3" fill="#8C99A6"/><rect x="21" y="42" width="6" height="12" rx="2" fill="#8C99A6"/><rect x="33" y="42" width="6" height="12" rx="2" fill="#8C99A6"/><circle cx="30" cy="31" r="4" fill="#FFC233"/>',
};
export const WALLS = ['wall_cream', 'wall_mint', 'wall_brick', 'wall_night', 'wall_sakura'];
export const FLOORS = ['floor_wood', 'floor_tatami', 'floor_check', 'floor_carpet', 'floor_marble'];
const RARITIES = ['N', 'R', 'SR', 'SSR'];

export function furnitureSVG(code, size = 48) {
  return raw(`<svg class="furn" width="${size}" height="${size}" viewBox="0 0 60 60" aria-hidden="true">${FURN[code] || ''}</svg>`);
}

// 部屋の表示（横5マス×縦4マス）。editable のときはマスがボタンになる
export function roomView(room = {}, opts = {}) {
  const wall = WALLS.includes(room?.wall) ? room.wall : 'wall_cream';
  const floor = FLOORS.includes(room?.floor) ? room.floor : 'floor_wood';
  const items = Array.isArray(room?.items) ? room.items : [];
  const cells = [];
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 5; x++) {
      const it = items.find((i) => i.x === x && i.y === y && FURN[i.code]);
      const content = it ? furnitureSVG(it.code, 100) : '';
      const sel = opts.selected && it && opts.selected === it.code ? 'sel' : '';
      cells.push(opts.editable
        ? html`<button type="button" class="room-cell edit ${sel}" data-x="${x}" data-y="${y}" aria-label="${x + 1}列目 ${y + 1}行目">${content}</button>`
        : html`<div class="room-cell">${content}</div>`);
    }
  }
  return html`<div class="room"><div class="room-wall ${wall}"><span class="room-window"></span></div><div class="room-floor ${floor}"><div class="room-grid">${cells}</div></div></div>`;
}

// データベースの種類を、つける場所の種類にそろえる（キャラ→スキン、書体→投稿の文字）
const SLOT = { character_skin: 'avatar_skin', text_font: 'text_style', name_deco: 'name_style' };
export const toSlot = (item) => (Object.hasOwn(SLOT, item.category) ? { ...item, category: SLOT[item.category] } : item);

export function rarityTag(r) { return RARITIES.includes(r) ? html`<span class="rar rar-${r}">${r}</span>` : ''; }

// アイテムの見た目（ショップ・ガチャ・持ち物で使う）
export function itemPreview(item, eq = {}, size = 64) {
  if (!item) return '';
  if (item.category === 'character_skin') return avatarSVG({ ...eq, avatar_skin: item.code }, size);
  if (item.category === 'text_style') {
    return html`<span class="preview-text ${textClass({ equipped: { text_style: item.code } })}">こんにちは！</span>`;
  }
  if (item.category === 'name_style') {
    return html`<span class="preview-name nick ${nameClass({ equipped: { name_style: item.code } })}">なまえ</span>`;
  }
  if (item.category?.startsWith('avatar_')) return avatarSVG({ ...eq, avatar_skin: null, [item.category]: item.code }, size);
  if (item.category === 'furniture') return furnitureSVG(item.code, size);
  if (item.category === 'wall' && WALLS.includes(item.code)) return html`<span class="swatch ${item.code}"></span>`;
  if (item.category === 'floor' && FLOORS.includes(item.code)) return html`<span class="swatch ${item.code}"></span>`;
  return '';
}

// 装飾の種類はここに書いたものだけ許可（データベースの値をそのままclassに使わない）
const NAME_STYLES = ['ns_glow_pink', 'ns_glow_blue', 'ns_gold', 'ns_rainbow',
  'ns_hl', 'ns_wave', 'ns_leaf', 'ns_ocean', 'ns_grape',
  'ns_sunset', 'ns_silver', 'ns_shift', 'ns_star', 'ns_sakura',
  'ns_outline', 'ns_hanko', 'ns_label', 'ns_board',
];
const TEXT_STYLES = ['ts_color', 'ts_big', 'ts_glow', 'ts_big_glow',
  'ts_wide', 'ts_whisper', 'ts_hl_yellow', 'ts_hl_pink', 'ts_hl_mint',
  'ts_note', 'ts_wave', 'ts_dots', 'ts_shift', 'ts_outline',
];
const REWARD_FONTS = {
  ts_arcade: 'DotGothic16',
  ts_manga: 'Reggae One',
  ts_neon: 'DotGothic16',
  ts_gold_leaf: 'Dela Gothic One',
  // ショップで買える書体
  ts_round: 'M PLUS Rounded 1c',
  ts_pen: 'Klee One',
  ts_marker: 'Yusei Magic',
  ts_pop: 'Mochiy Pop One',
  ts_novel: 'Shippori Mincho',
  ts_fude: 'Yuji Boku',
  ts_cafe: 'Kaisei Decol',
  ts_diary: 'Hachi Maru Pop',
  ts_shout: 'Potta One',
  ts_antique: 'Zen Antique',
  ts_wabi: 'New Tegomin',
  ts_stick: 'Stick',
  ts_rail: 'Train One',
  ts_solid: 'Rampart One',
  ts_milk: 'Zen Maru Gothic',
  ts_kiwi: 'Kiwi Maru',
  ts_yomogi: 'Yomogi',
  ts_letter: 'Zen Kurenaido',
  ts_doll: 'Hina Mincho',
  ts_haru: 'Kaisei HarunoUmi',
  ts_tokumin: 'Kaisei Tokumin',
  ts_rock: 'RocknRoll One',
  ts_film: 'WDXL Lubrifont JP N',
  ts_mai: 'Yuji Mai',
  ts_ink: 'Shippori Antique B1',
};
const requestedRewardFonts = new Set();

export function nameClass(p) { const s = p?.equipped?.name_style; return NAME_STYLES.includes(s) ? s : ''; }
export function textClass(p) {
  const code = p?.equipped?.text_style;
  if (TEXT_STYLES.includes(code)) return code;
  if (!Object.hasOwn(REWARD_FONTS, code)) return '';
  const family = REWARD_FONTS[code];
  if (!requestedRewardFonts.has(family)) {
    requestedRewardFonts.add(family);
    const url = new URL('https://fonts.googleapis.com/css2');
    url.searchParams.set('family', family);
    url.searchParams.set('display', 'swap');
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url.href;
    link.referrerPolicy = 'no-referrer';
    document.head.append(link);
  }
  return code;
}

export function userChip(p, opts = {}) {
  const sub = [p?.faculty_name, p?.department_name, p?.grade ? `${p.grade}年` : ''].filter(Boolean).join(' ');
  const lv = levelOf(p);
  const inner = html`${avatarSVG(p?.equipped, opts.size || 32)}<span class="user-chip-text"><span class="nick-line"><span class="nick ${nameClass(p)}">${p?.nickname || '…'}</span>${lv ? html`<span class="lv">Lv${lv}</span>` : ''}</span>${opts.sub && sub ? html`<span class="user-sub">${sub}</span>` : ''}</span>`;
  // 名前を押すとその人のプロフィールへ（opts.link: false で無効）
  if (p?.id && opts.link !== false) return html`<a class="user-chip" href="#/u/${p.id}">${inner}</a>`;
  return html`<span class="user-chip">${inner}</span>`;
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
  game: '<rect x="2" y="7" width="20" height="11" rx="5"/><path d="M7 11v3M5.5 12.5h3M15.5 12h.01M18 14h.01"/>',
  gift: '<rect x="3" y="9" width="18" height="12" rx="1"/><path d="M12 9v12M3 13h18M12 9c-2-4-6-4-6-1.5S10 9 12 9c2 0 6 1 6-1.5S14 5 12 9"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0zM7 6H4a3 3 0 0 0 3 4M17 6h3a3 3 0 0 1-3 4"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.5 3.3-5.5 6.5-5.5s5.7 2 6.5 5.5"/><circle cx="17" cy="9" r="2.5"/><path d="M17 14c2.4 0 4 1.6 4.5 4.5"/>',
  room: '<path d="M3 10 12 3l9 7v11H3z"/><path d="M7 21v-6h4v6M14 13h4v4h-4z"/>',
  foot: '<ellipse cx="8" cy="15" rx="3" ry="4.5"/><ellipse cx="16" cy="8" rx="3" ry="4.5"/>',
  gacha: '<circle cx="12" cy="10" r="7"/><path d="M5 10h14M9 21h6M12 17v4"/>',
  note: '<path d="M5 4h14v12l-4 4H5z"/><path d="M15 20v-4h4M8 9h8M8 13h5"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  medal: '<circle cx="12" cy="15" r="6"/><path d="M8 3l3 6M16 3l-3 6M12 12.5l.9 1.8 2 .3-1.4 1.4.3 2-1.8-.9-1.8.9.3-2-1.4-1.4 2-.3z"/>',
};
export function icon(name, size = 20) {
  return raw(`<svg class="icon" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name] || ''}</svg>`);
}

// マスコットのうさぎ（画像は img/ にある固定のファイル。ユーザーの文字は入らない）
export function mascotCut(pose, cls = '') {
  return html`<img class="mascot-cut ${cls}" src="img/peze-${pose}.png" alt="" decoding="async">`;
}

export function mascot(height = 32, cls = '') {
  const src = height > 80 ? 'img/usagi.webp' : 'img/usagi-small.png';
  return raw(`<img class="mascot ${cls}" src="${src}" alt="" height="${height}" style="height:${height}px;width:auto" decoding="async">`);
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
// トーク（カテゴリ・状態・一覧の行・投稿フォーム）
// ---------------------------------------------------------------------
export const CATEGORIES = [
  ['chat', '雑談'], ['class', '授業'], ['exam', '課題・テスト'], ['campus', 'キャンパス'],
  ['club', 'サークル・バイト'], ['job', '就活'], ['procedure', '手続き'], ['other', 'その他'],
];
export const catLabel = (c) => (CATEGORIES.find((x) => x[0] === c) || CATEGORIES[CATEGORIES.length - 1])[1];

export function statusBadge(t) {
  if (t.solved_at) return html`<span class="badge-solved">解決済み</span>`;
  if (!t.reply_count) return html`<span class="badge-wait">返信まだ</span>`;
  return '';
}

export const THREAD_COLS = 'id,title,body,board_id,author_id,boosted_until,image_path,reply_count,like_count,created_at,last_activity_at,alive_until,category,solved_at,boards(name,kind)';

// 掲示板のルール：1週間返信もいいねもない投稿は自動で消える（alive_until を過ぎたら）
export function expiryInfo(t) {
  if (!t?.alive_until) return null;
  if (t.boosted_until && new Date(t.boosted_until) > new Date()) return null;
  const ms = new Date(t.alive_until) - Date.now();
  const d = new Date(t.alive_until);
  const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  const left = ms <= 0 ? 'まもなく' : ms < 3600e3 ? `あと${Math.max(1, Math.round(ms / 60e3))}分` : ms < 86400e3 ? `あと${Math.round(ms / 3600e3)}時間` : `あと${Math.floor(ms / 86400e3)}日`;
  return { ms, when, left, soon: ms < 2 * 86400e3 };
}
// タイムライン用：残り2日を切ったら小さく出す
export function expiryBadge(t) {
  const e = expiryInfo(t);
  return e?.soon ? html`<span class="expiry-badge" title="返信やいいねがないと ${e.when} に自動で消えます">⏳ ${e.left}で消えます</span>` : '';
}

export function threadRow(t, author, opts = {}) {
  return html`
    <a class="thread-row ${t.solved_at ? 'is-solved' : ''} ${t.boosted_until && new Date(t.boosted_until) > new Date() ? 'is-boosted' : ''}" href="#/t/${t.id}">
      ${avatarSVG(author?.equipped, 36)}
      <div class="thread-main">
        <div class="thread-tags">${t.boosted_until && new Date(t.boosted_until) > new Date() ? html`<span class="boost-badge">📣 注目</span>` : ''}${statusBadge(t)}<span class="tag cat-${t.category || 'other'}">${catLabel(t.category)}</span>${opts.board && t.boards?.name ? html`<span class="muted small">${t.boards.name}</span>` : ''}</div>
        <div class="thread-text">${t.image_path ? '📷 ' : ''}${t.body ? t.body.slice(0, opts.snippet ? 140 : 90) : '写真'}</div>
        <div class="thread-meta"><span class="nick ${nameClass(author)}">${author?.nickname}</span> · ${timeAgo(t.created_at)}　${icon('reply', 13)} ${t.reply_count}　${icon('heart', 13)} ${t.like_count}</div>
      </div>
    </a>`;
}

// 投稿フォーム。boards: [{id, name}]（書き込める掲示板だけ）
export function askSheet(boards, selectedId, onDone, { chooseCategory = true, draft = {} } = {}) {
  return openSheet(html`
    <h3>投稿する</h3>
    ${chooseCategory ? html`<p class="muted small">雑談でも質問でもOK。質問なら、いちばん助かった返信に「ベスト返信」を選べます。</p>` : ''}
    <form class="stack">
      ${boards.length === 1
        ? html`<input type="hidden" name="board" value="${boards[0].id}">`
        : html`<label class="field"><span>どこに書く？</span>
        <select name="board">${boards.map((b) => html`<option value="${b.id}" ${b.id === selectedId ? 'selected' : ''}>${b.name}</option>`)}</select></label>`}
      ${chooseCategory ? html`<label class="field"><span>カテゴリ</span>
        <select name="category">${CATEGORIES.map(([v, l]) => html`<option value="${v}" ${v === 'chat' ? 'selected' : ''}>${l}</option>`)}</select></label>` : ''}
      <label class="field"><span>本文</span><textarea name="body" rows="6" maxlength="4000" placeholder="例：3限のあとヒマな人いる？／〇〇のテスト持ち込みOK？">${[draft.title, draft.body].filter(Boolean).join('\n')}</textarea></label>
      <label class="field photo-field"><span>写真</span><input type="file" name="photo" accept="image/*"></label>
      <div class="photo-preview" hidden><img alt="選んだ写真"><button type="button" class="btn small ghost" data-photo-clear>写真をはずす</button></div>
      <p class="muted small">本名・学籍番号・連絡先など、個人が特定できる情報は書かないでください。人の顔が写った写真は、その人の許可をとってから。</p>
      <p class="muted small">⏳ 1週間、返信もいいねもつかなかった投稿は自動で消えます。最初に【テスト情報】【ゆずります】【さがしてます】と書いた投稿は消えません。</p>
      <button class="btn big" type="submit">投稿する</button>
    </form>`, (body, close) => {
    const f = body.querySelector('form');
    const preview = body.querySelector('.photo-preview');
    let prepared = null;
    f.elements.photo.onchange = async () => {
      const file = f.elements.photo.files[0];
      prepared = null; preview.hidden = true;
      if (!file) return;
      try { prepared = await (await import('./post-images.js')).prepareImage(file); } catch (err) { f.elements.photo.value = ''; return showError(err); }
      preview.querySelector('img').src = URL.createObjectURL(prepared.blob); preview.hidden = false;
    };
    body.querySelector('[data-photo-clear]').onclick = () => { prepared = null; f.elements.photo.value = ''; preview.hidden = true; };
    f.onsubmit = async (e) => {
      e.preventDefault();
      await busy(f.querySelector('button[type=submit]'), async () => {
        if (!f.elements.body.value.trim() && !prepared) return showError(new Error('本文か写真を入れてください'));
        const pics = prepared ? await import('./post-images.js') : null;
        let image_path = null;
        if (prepared) { try { image_path = await pics.uploadPostImage(prepared); } catch (err) { return showError(err); } }
        const { data, error } = await sb.from('threads').insert({
          board_id: Number(f.elements.board.value), category: f.elements.category?.value || 'chat',
          body: f.elements.body.value, ...(image_path ? { image_path } : {}),
        }).select('id').single();
        if (error) { if (image_path) await pics.removePostImage(image_path); return showError(error); }
        close();
        await refreshPoints();
        onDone ? onDone(data.id) : go('/t/' + data.id);
      });
    };
  });
}

// 自分が書き込める掲示板（投稿フォームの選択肢）
export async function myPostableBoards() {
  const me = state.me;
  const filters = ['kind.eq.all', `faculty_id.eq.${me.faculty_id}`];
  if (me.department_id) filters.push(`department_id.eq.${me.department_id}`);
  const { data, error } = await sb.from('boards').select('id,kind,name').or(filters.join(','));
  if (error) throw error;
  const order = { all: 0, faculty: 1, department: 2 };
  const list = data.sort((a, b) => order[a.kind] - order[b.kind]).map((b) => ({ id: b.id, kind: b.kind, name: b.kind === 'all' ? '全体（日大生みんな）' : b.name }));
  return list;
}

// 「全体」の掲示板（ホームのタイムラインそのもの）
let allBoardCache = null;
export async function allBoard() {
  if (allBoardCache) return allBoardCache;
  const { data, error } = await sb.from('boards').select('id').eq('kind', 'all').limit(1).maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('全体の掲示板が見つかりません');
  allBoardCache = { id: data.id, name: '全体' };
  return allBoardCache;
}

// 最近開いた掲示板（このブラウザだけに保存。ホームの「最近見た掲示板」に使う）
const recentKey = () => 'recentBoards:' + (state.me?.id || '');
export function recentBoards() {
  try { const list = JSON.parse(localStorage.getItem(recentKey()) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}
// ピン止めした掲示板（履歴のいちばん上に出る。最大5つ、このブラウザに保存）
const pinKey = () => 'pinnedBoards:' + (state.me?.id || '');
export function pinnedBoards() {
  try { const list = JSON.parse(localStorage.getItem(pinKey()) || '[]'); return Array.isArray(list) ? list : []; } catch { return []; }
}
// ピン止め⇔解除を切りかえる。ピン止めできたら true、上限で止めたら null、解除したら false
export function togglePin(board) {
  if (!board?.id || !board.name) return false;
  const id = Number(board.id);
  const list = pinnedBoards();
  try {
    if (list.some((b) => b.id === id)) {
      localStorage.setItem(pinKey(), JSON.stringify(list.filter((b) => b.id !== id)));
      return false;
    }
    if (list.length >= 5) return null;
    localStorage.setItem(pinKey(), JSON.stringify([...list, { id, name: String(board.name) }]));
    return true;
  } catch { return false; }
}
export function rememberBoard(board) {
  if (!board?.id || !board.name) return;
  try {
    const list = [{ id: Number(board.id), name: String(board.name) }, ...recentBoards().filter((b) => b.id !== Number(board.id))].slice(0, 5);
    localStorage.setItem(recentKey(), JSON.stringify(list));
  } catch { /* 保存できない環境では何もしない */ }
}
