// 投稿を目立たせる（50ptで24時間、一番上に出す）。ポイントの処理はデータベースの boost_thread だけ
import { sb, html, mount, icon, openSheet, showError, busy, refreshPoints, toast, state } from './lib.js';

export const isBoosted = (t) => !!t?.boosted_until && new Date(t.boosted_until) > new Date();

export function boostLeft(t) {
  const ms = new Date(t.boosted_until) - new Date();
  const h = Math.floor(ms / 3600000);
  return h >= 1 ? `あと${h}時間` : `あと${Math.max(1, Math.ceil(ms / 60000))}分`;
}

export const boostBadge = (t) => (isBoosted(t) ? html`<span class="boost-badge">📣 注目</span>` : '');

// 目立たせ中の投稿を上に、残りはそのまま（同じ投稿は1回だけ）
export function withBoostedFirst(boosted, rest) {
  const top = (boosted || []).filter(isBoosted).sort((a, b) => new Date(b.boosted_until) - new Date(a.boosted_until));
  const ids = new Set(top.map((t) => t.id));
  return [...top, ...(rest || []).filter((t) => !ids.has(t.id))];
}

// 自分の投稿の「目立たせる」ボタン（目立たせ中なら残り時間）
export function boostButton(t) {
  if (!state.me || t.author_id !== state.me.id) return '';
  return isBoosted(t)
    ? html`<span class="boost-on">📣 注目中・${boostLeft(t)}</span>`
    : html`<button class="talk-action boost-btn" type="button" data-boost="${t.id}">📣 <span class="talk-action-label">目立たせる</span></button>`;
}

export function openBoostSheet(thread, onDone) {
  openSheet(html`<div class="boost-sheet"><p class="muted small">読み込み中…</p></div>`, async (body, close) => {
    const { data: st, error } = await sb.rpc('boost_status', { p_board: thread.board_id });
    if (error || !st) { close(); return showError(error || new Error('この掲示板では使えません')); }
    const me = state.me;
    const full = st.used >= st.slots;
    const already = st.mine && st.mine !== thread.id;
    const short = Math.max(0, st.cost - me.points);
    const excerpt = thread.body.length > 40 ? thread.body.slice(0, 40) + '…' : thread.body;
    const box = body.querySelector('.boost-sheet');
    mount(box, html`
      <h3>📣 投稿を目立たせる</h3>
      <div class="boost-preview"><span class="boost-badge">📣 注目</span><p>${excerpt}</p></div>
      <ul class="boost-rules">
        <li><b>${st.cost}pt</b> で <b>24時間</b>、この掲示板とタイムラインの<b>一番上</b>に出ます</li>
        <li>目立たせ枠は掲示板ごとに <b>${st.slots}件</b>まで（いま ${st.used}件 使用中）</li>
        <li>1人が同時に目立たせられるのは1件だけです</li>
        <li>落とし物・ゆずります・サークル勧誘・「同じ授業の人いますか？」などにおすすめ</li>
      </ul>
      ${already ? html`<p class="notice">いまは別の投稿を目立たせ中です。終わったらまた使えます。</p>`
        : full ? html`<p class="notice">この掲示板の枠がいっぱいです。少し時間をおいてください。</p>`
        : short ? html`<button class="btn big" disabled>あと ${short}pt たりません</button>`
        : html`<button class="btn big" id="boost-go">${icon('star', 16)} ${st.cost}ptで目立たせる</button>
               <p class="muted small center">使ったあとのポイント：${me.points - st.cost}pt</p>`}`);
    const go = box.querySelector('#boost-go');
    if (go) go.onclick = () => busy(go, async () => {
      const { error: e2 } = await sb.rpc('boost_thread', { p_thread: thread.id });
      if (e2) return showError(e2);
      close();
      toast('投稿を目立たせました！24時間、一番上に出ます');
      await refreshPoints().catch(console.warn);
      await onDone?.();
    });
  });
}
