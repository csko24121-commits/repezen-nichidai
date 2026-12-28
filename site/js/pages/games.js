// ゲームの枠：ミニゲームを選ぶページ（ゲームを増やすときは GAMES に足すだけ）
import { sb, html, mount, icon, showError } from '../lib.js';

const GAMES = [
  {
    id: 'catch', href: '#/catch', name: '単位キャッチ', unit: '点', art: 'img/drop/6.svg', color: '#3DBE78',
    desc: '左右に動いて、落ちてくる「単位」をキャッチ。「落単」に3回当たるとおしまい。コンボで点が増える。',
    tags: ['反射神経', 'コンボ'],
  },
  {
    id: 'flap', href: '#/flap', name: 'ペゼまるフライト', unit: '本', art: 'img/peze-gacha/lean.webp', color: '#6AA8FF',
    desc: 'タップで羽ばたいて、レポートの山のすき間をくぐる。1本くぐるごとに1pt。',
    tags: ['かんたん', '1回30秒'],
  },
  {
    id: 'drop', href: '#/drop', name: '単位ドロップ', unit: '点', art: 'img/drop/7.svg', color: '#FF6B6B',
    desc: '同じものどうしがくっつくと合体。消しゴムから育てて、卒業・内定・ペゼまるをめざすパズル。',
    tags: ['じっくり', '合体パズル'],
  },
];

let renderVersion = 0;
export function destroy() { renderVersion++; }

export async function render(app) {
  const version = ++renderVersion;
  // game_status は先週のごほうびもここで配る
  const results = await Promise.all(GAMES.map(async (g) => {
    const [st, rk] = await Promise.all([
      sb.rpc('game_status', { p_game: g.id }),
      sb.rpc('game_week_ranking_for', { p_game: g.id }),
    ]);
    if (st.error) throw st.error;
    return { st: st.data || {}, top: (rk.data || [])[0] || null };
  })).catch((e) => { showError(e); return GAMES.map(() => ({ st: {}, top: null })); });
  if (version !== renderVersion) return;
  const today = results[0]?.st?.today ?? 0;
  const cap = results[0]?.st?.cap ?? 50;

  mount(app, html`
    <div class="games-page">
      <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>ゲーム</h2></div>
      <section class="card games-today">
        <div><b>今日のゲームポイント</b><span class="small muted">どのゲームでも、合計で1日${cap}ptまで</span></div>
        <div class="games-today-num"><b>${today}</b><span>/ ${cap}pt</span></div>
        <progress class="play-progress" value="${today}" max="${cap}" aria-label="今日のゲームポイント"></progress>
        <p class="small muted">毎週月曜、それぞれのゲームの先週の上位3人に 🥇100pt・🥈50pt・🥉30pt</p>
      </section>
      <div class="games-list">
        ${GAMES.map((g, i) => {
          const { st, top } = results[i] || {};
          return html`
            <a class="game-card" href="${g.href}" style="--game-c:${g.color}">
              <span class="game-card-art"><img src="${g.art}" alt="" decoding="async"></span>
              <span class="game-card-main">
                <b class="game-card-name">${g.name}</b>
                <span class="game-card-desc small">${g.desc}</span>
                <span class="game-card-tags">${g.tags.map((t) => html`<span>${t}</span>`)}</span>
                <span class="game-card-stats small">
                  <span>自分の最高 <b>${st?.best ?? 0}${g.unit}</b></span>
                  <span>今週の1位 ${top ? html`<b>${top.nickname}</b>（${top.best}${g.unit}）` : html`<b>まだいない</b>`}</span>
                </span>
              </span>
              <span class="game-card-go">遊ぶ ${icon('back', 16)}</span>
            </a>`;
        })}
      </div>
      <p class="muted small center">ゲームはこれからも増えていきます。</p>
    </div>`);
}
