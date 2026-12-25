// 大学裏技ガチャ（ふつうのガチャとは別の枠。引くと「裏技カード」が手に入り、図鑑で読める）
import { sb, state, html, mount, icon, showError, refreshPoints, openSheet, confirmBox, rarityTag, multiline, busy, toast } from '../lib.js';
import { playGachaFx, unlockGachaAudio, preloadGachaPoses } from '../gacha-fx.js';

const COST = { 1: 20, 10: 180 };
const ORDER = ['SSR', 'SR', 'R', 'N'];
const CATEGORIES = ['勉強', 'お金・おトク', 'ごはん', 'キャンパス', '就活・バイト', '生活', 'その他'];
const CAT_ICON = { 勉強: '📚', 'お金・おトク': '💰', ごはん: '🍙', キャンパス: '🏫', '就活・バイト': '💼', 生活: '🏠', その他: '✨' };
const STATUS_LABEL = { pending: '確認待ち', approved: '採用', rejected: '見送り' };

let renderVersion = 0;
let pending = null;
let dismissResult = null;
let filter = 'all';

export function destroy() {
  renderVersion++;
  dismissResult?.();
  dismissResult = null;
}

export async function render(app) {
  preloadGachaPoses();
  const version = ++renderVersion;
  const isCurrent = () => version === renderVersion;

  const draw = async () => {
    const me = state.me;
    const [catRes, ownRes, mineRes, flagRes] = await Promise.all([
      sb.rpc('tip_catalog'),
      sb.from('user_tips').select('tip_id, created_at, tips(id, title, body, category, rarity, status)').order('created_at', { ascending: false }),
      sb.from('tips').select('id, title, status, rarity, created_at').eq('author_id', me.id).order('created_at', { ascending: false }).limit(20),
      sb.from('tip_flags').select('tip_id').eq('user_id', me.id),
    ]);
    if (!isCurrent()) return;
    for (const r of [catRes, ownRes, mineRes, flagRes]) if (r.error) throw r.error;
    const cat = Object.fromEntries((catRes.data || []).map((r) => [r.rarity, r]));
    const total = ORDER.reduce((s, r) => s + (cat[r]?.total || 0), 0);
    const got = ORDER.reduce((s, r) => s + (cat[r]?.owned || 0), 0);
    const owned = (ownRes.data || []).map((x) => x.tips).filter((t) => t && t.status === 'approved');
    const flagged = new Set((flagRes.data || []).map((x) => x.tip_id));
    const shown = owned
      .filter((t) => filter === 'all' || t.category === filter)
      .sort((a, b) => ORDER.indexOf(a.rarity) - ORDER.indexOf(b.rarity));
    const short1 = Math.max(0, COST[1] - me.points);
    const short10 = Math.max(0, COST[10] - me.points);
    const ready = total > 0;

    mount(app, html`
      <div class="gacha-page tips-page">
        <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>大学裏技</h2></div>
        <section class="card gacha-hero tips-hero">
          <div class="gacha-hero-top">
            <div class="gacha-mascot" aria-hidden="true"><img class="gacha-pose" src="img/peze-gacha/peace.webp" alt="" decoding="async"></div>
            <div>
              <b>大学裏技ガチャ</b>
              <p class="small">引くと、日大生の役に立つ「裏技カード」が出ます。手に入れたカードは下の図鑑でいつでも読めます。かぶりは5pt返却。</p>
            </div>
          </div>
          <div class="gacha-wallet">持っているポイント <b>${icon('star', 18)} ${me.points}pt</b></div>
          <div class="gacha-pulls">
            <button class="gacha-pull" data-pull="1" ${short1 || !ready ? 'disabled' : ''}>
              <span class="gacha-pull-name">1回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${COST[1]}pt</span>
              ${short1 ? html`<span class="gacha-pull-note">あと${short1}pt</span>` : ''}
            </button>
            <button class="gacha-pull ten" data-pull="10" ${short10 || !ready ? 'disabled' : ''}>
              <span class="gacha-pull-badge">${COST[1] * 10 - COST[10]}ptおトク</span>
              <span class="gacha-pull-name">10回引く</span>
              <span class="gacha-pull-cost">${icon('star', 14)} ${COST[10]}pt</span>
              <span class="gacha-pull-note">${short10 ? `あと${short10}pt` : 'R以上が1つ以上確定'}</span>
            </button>
          </div>
          ${ready ? '' : html`<p class="small center">裏技を準備中です。</p>`}
        </section>

        <section class="card tips-submit-card">
          <div class="play-section-heading"><h3>裏技を投稿する</h3><span class="tips-reward">採用で ${icon('star', 13)} 30pt</span></div>
          <p class="small">知っている裏技を教えてください。運営が確認して、採用されるとガチャに入ります（投稿した人は最初から持っている状態に）。</p>
          <button class="btn" id="tip-new">${icon('plus', 16)} 裏技を投稿する</button>
          ${(mineRes.data || []).length ? html`
            <details class="tips-mine">
              <summary>自分の投稿（${mineRes.data.length}件）</summary>
              <ul>${mineRes.data.map((t) => html`<li><span class="tips-status s-${t.status}">${STATUS_LABEL[t.status] || ''}</span> ${t.title} ${t.rarity && t.status === 'approved' ? rarityTag(t.rarity) : ''}</li>`)}</ul>
            </details>` : ''}
        </section>

        <section class="card tips-book">
          <div class="play-section-heading"><h3>裏技図鑑</h3><span class="muted small">${total && got === total ? 'コンプリート！' : `あと${total - got}枚`}</span></div>
          <div class="play-collection-total"><strong>${got} / ${total} 枚</strong></div>
          <progress class="play-progress" value="${got}" max="${total || 1}" aria-label="裏技の収集状況"></progress>
          <ul class="play-rarities" aria-label="レア度別の収集状況">
            ${ORDER.slice().reverse().map((r) => html`<li><div class="tips-rar">${rarityTag(r)}<span>${cat[r]?.owned || 0} / ${cat[r]?.total || 0}</span></div></li>`)}
          </ul>
          <div class="tips-filter" role="group" aria-label="ジャンルでしぼる">
            <button data-filter="all" class="${filter === 'all' ? 'on' : ''}">すべて</button>
            ${CATEGORIES.map((c) => html`<button data-filter="${c}" class="${filter === c ? 'on' : ''}">${CAT_ICON[c]} ${c}</button>`)}
          </div>
          ${shown.length ? html`
            <div class="tips-list">
              ${shown.map((t) => html`
                <details class="tip-card rar-bg-${t.rarity}">
                  <summary>${rarityTag(t.rarity)}<span class="tip-cat">${CAT_ICON[t.category] || '✨'}</span><span class="tip-title">${t.title}</span></summary>
                  <div class="tip-body">${multiline(t.body)}</div>
                  <div class="tip-foot">
                    ${flagged.has(t.id)
                      ? html`<span class="muted small">「古いかも」を報告ずみ</span>`
                      : html`<button class="btn small ghost" data-flag="${t.id}">情報が古いかも</button>`}
                  </div>
                </details>`)}
            </div>`
          : html`<p class="muted small center">${owned.length ? 'このジャンルの裏技はまだ持っていません。' : 'まだ1枚も持っていません。ガチャを引いてみよう！'}</p>`}
          <p class="muted small">※ 裏技は学生の投稿をもとにした情報です。手続きやお金のことは、大学の窓口や公式の案内でも確認してください。</p>
        </section>
      </div>`);

    app.querySelectorAll('[data-filter]').forEach((b) => { b.onclick = () => { filter = b.dataset.filter; draw().catch(showError); }; });
    app.querySelector('#tip-new').onclick = () => openSubmit(() => draw().catch(showError));
    app.querySelectorAll('[data-flag]').forEach((b) => {
      b.onclick = () => busy(b, async () => {
        if (!confirmBox('この裏技の情報が古い・まちがっていることを運営に知らせますか？')) return;
        const { error } = await sb.rpc('flag_tip', { p_id: Number(b.dataset.flag) });
        if (error) throw error;
        toast('運営に知らせました。ありがとう！');
        await draw();
      }).catch(showError);
    });

    const buttons = app.querySelectorAll('[data-pull]');
    buttons.forEach((button) => {
      button.onclick = async () => {
        const count = Number(button.dataset.pull);
        if (!isCurrent() || pending || !state.me || state.me.points < COST[count]) return;
        if (!confirmBox(`${COST[count]}pt を使って裏技ガチャを${count}回引きますか？`)) return;
        unlockGachaAudio();
        buttons.forEach((c) => { c.disabled = true; });
        pending = (async () => {
          const { data, error } = await sb.rpc('pull_tip_gacha', { p_count: count });
          if (error) throw error;
          const results = data.items || [];
          const best = ORDER.find((r) => results.some((x) => x.rarity === r)) || 'N';
          let fx = Promise.resolve();
          if (isCurrent() && state.me?.id === me.id) {
            dismissResult?.();
            dismissResult = () => document.querySelector('.gfx .gfx-skip')?.click();
            fx = playGachaFx(best).then(() => {
              if (isCurrent() && state.me?.id === me.id) dismissResult = showResult(results, best);
            });
          }
          try { await refreshPoints(); } catch (e) {
            if (Number.isFinite(data.points)) { state.me.points = data.points; document.dispatchEvent(new CustomEvent('me-changed')); }
            console.warn(e);
          }
          await fx;
          if (isCurrent() && state.me?.id === me.id) { try { await draw(); } catch (e) { showError(e); } }
        })();
        try { await pending; } catch (e) { showError(e); } finally {
          pending = null;
          if (isCurrent()) buttons.forEach((c) => { c.disabled = (state.me?.points ?? 0) < COST[c.dataset.pull]; });
        }
      };
    });
  };
  if (pending) await pending.catch(() => {});
  if (isCurrent()) await draw();
}

// 結果：裏技カードを1枚ずつ表示（タップで中身が読める）
function showResult(results, best) {
  return openSheet(html`
    <h3 class="gacha-result-head ${best === 'SSR' ? 'ssr' : ''}">${best === 'SSR' ? 'SSR 裏技ゲット!!' : best === 'SR' ? 'SR 裏技ゲット!' : '裏技ガチャの結果'}</h3>
    <div class="tips-result">
      ${results.map((t, i) => html`
        <details class="tip-card result rar-bg-${ORDER.includes(t.rarity) ? t.rarity : 'N'}" style="--i:${i}" ${results.length === 1 ? 'open' : ''}>
          <summary>${rarityTag(t.rarity)}<span class="tip-cat">${CAT_ICON[t.category] || '✨'}</span><span class="tip-title">${t.title}</span>
            ${t.dup ? html`<span class="muted small">かぶり +5pt</span>` : html`<span class="new-tag">NEW</span>`}</summary>
          <div class="tip-body">${multiline(t.body)}</div>
        </details>`)}
    </div>
    <p class="muted small center">カードをタップすると中身が読めます。図鑑にも入りました。</p>`);
}

// 裏技を投稿するシート
function openSubmit(after) {
  openSheet(html`
    <h3>裏技を投稿する</h3>
    <form class="tip-form">
      <label>タイトル（40文字まで）<input name="title" maxlength="40" required placeholder="例：学食は12時半すぎが空いてる"></label>
      <label>ジャンル
        <select name="category">${CATEGORIES.map((c) => html`<option value="${c}">${CAT_ICON[c]} ${c}</option>`)}</select>
      </label>
      <label>内容（400文字まで）<textarea name="body" maxlength="400" rows="6" required placeholder="どんな裏技か、くわしく教えてください。どのキャンパスの話かも書いてくれると助かります。"></textarea></label>
      <p class="muted small">のせられないもの：代返・カンニング・レポートの使い回しなどルール違反、人の名前や悪口、入ってはいけない場所の情報。</p>
      <button class="btn" type="submit">送る</button>
    </form>`,
  (body, close) => {
    const form = body.querySelector('form');
    form.onsubmit = (e) => {
      e.preventDefault();
      const btn = form.querySelector('button[type=submit]');
      busy(btn, async () => {
        const { error } = await sb.rpc('submit_tip', {
          p_title: form.elements.title.value, p_body: form.elements.body.value, p_category: form.elements.category.value,
        });
        if (error) throw error;
        close();
        toast('送りました！運営が確認します');
        after?.();
      }).catch(showError);
    };
  });
}
