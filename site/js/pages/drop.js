// ミニゲーム「単位ドロップ」：同じものどうしがくっつくと合体して大きくなる落ちものパズル
// スコアに応じてポイント（計算はデータベース側。1回15pt・1日50ptまで）
import { sb, state, html, mount, icon, showError, refreshPoints } from '../lib.js';

const W = 360, H = 540;                // ゲームの中の大きさ（画面に合わせて拡大・縮小）
const DEADLINE = 92;                   // この線より上にはみ出し続けるとゲームオーバー
// 育つ順番（img/drop/0.svg〜8.svg のイラスト、最後はペゼまる）
const TIERS = [
  { name: '消しゴム', c: '#FFE08A', r: 17 },
  { name: 'えんぴつ', c: '#FFC4A3', r: 23 },
  { name: 'ノート', c: '#C9F0A8', r: 29 },
  { name: '教科書', c: '#9FE3CE', r: 36 },
  { name: 'レポート', c: '#A9CBFF', r: 43 },
  { name: '100点', c: '#D3C0FF', r: 51 },
  { name: '単位', c: '#FFB3DD', r: 60 },
  { name: '卒業', c: '#FFB0B0', r: 69 },
  { name: '内定', c: '#FFE27A', r: 80 },
  { name: 'ペゼまる', c: '#F4ECFF', r: 92 },
];
const tierSrc = (i) => (i === TIERS.length - 1 ? 'img/peze-gacha/lean.webp' : `img/drop/${i}.svg`);
const tierImgs = TIERS.map((_, i) => { const im = new Image(); im.src = tierSrc(i); return im; });
const MERGE_SCORE = [0, 2, 4, 8, 14, 22, 32, 45, 60, 80];
const DROP_WEIGHTS = [30, 28, 22, 13, 7];  // 落とせるのは最初の5種類だけ
const GRAVITY = 0.42, SUB = 4;

// ---------- 音（サイトに置いた効果音を使う） ----------
let actx = null, master = null;
const bufs = {};
const SOUNDS = { drop: 'sounds/tap.mp3', merge: 'sounds/kiran2.mp3', big: 'sounds/levelup.mp3', max: 'sounds/fanfare.mp3', combo: 'sounds/shakin.mp3', over: 'sounds/shock.mp3', best: 'sounds/cheer.mp3' };
const soundOn = () => { try { return localStorage.getItem('game_sound') !== '0'; } catch { return true; } };
function unlockAudio() {
  try {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      master = actx.createGain(); master.gain.value = 0.7; master.connect(actx.destination);
      for (const [k, url] of Object.entries(SOUNDS)) {
        bufs[k] = fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((ok, ng) => actx.decodeAudioData(b, ok, ng))).catch(() => null);
      }
    }
    if (actx.state === 'suspended') actx.resume();
  } catch { /* 音が出せない環境 */ }
}
async function play(k, rate = 1, vol = 0.8) {
  if (!actx || !soundOn()) return;
  const buf = await bufs[k]; if (!buf) return;
  const s = actx.createBufferSource(); const g = actx.createGain();
  s.buffer = buf; s.playbackRate.value = rate; g.gain.value = vol;
  s.connect(g).connect(master); s.start();
}


let game = null;          // 動いているゲーム
let cleanup = null;       // 画面を離れるときの後かたづけ
let renderVersion = 0;

export function destroy() {
  renderVersion++;
  game?.stop();
  game = null;
  cleanup?.();
  cleanup = null;
}

export async function render(app) {
  const version = ++renderVersion;
  // game_status を先に（先週のごほうびがここで配られる）
  const stRes = await sb.rpc('game_status', { p_game: 'drop' });
  const [rkRes, lwRes] = await Promise.all([sb.rpc('game_week_ranking'), sb.rpc('game_last_week')]);
  if (version !== renderVersion) return;
  if (stRes.error) throw stRes.error;
  const st = stRes.data || { today: 0, cap: 50, best: 0 };

  mount(app, html`
    <div class="drop-page">
      <div class="page-head"><a class="back" href="#/games">${icon('back')}</a><h2>単位ドロップ</h2>
        <button class="drop-zoom" type="button" aria-pressed="false">${icon('expand', 16)}<span>大きくする</span></button>
        <button class="drop-sound" type="button" aria-label="音のオン・オフ">${soundOn() ? '🔊' : '🔇'}</button></div>
      <div class="drop-hud">
        <div><small>スコア</small><b class="drop-score">0</b></div>
        <div><small>今週のベスト</small><b class="drop-best">${st.week_best ?? 0}</b></div>
        <div class="drop-next-box"><small>つぎ</small><canvas class="drop-next" width="56" height="56"></canvas></div>
      </div>
      <div class="drop-evo" aria-label="育つ順番">${evoRow()}</div>
      <div class="drop-stage">
        <canvas class="drop-canvas" aria-label="単位ドロップのゲーム画面"></canvas>
        <div class="drop-overlay start">
          <div class="drop-panel">
            <div class="drop-title">単位ドロップ</div>
            <p>左右に動かして、はなすと落ちる。<br>同じものがくっつくと<b>合体</b>して大きくなる！</p>
            <p class="small">上の順番で育つよ。最後はペゼまる！<br>赤い線より上に2秒はみ出すとおしまい。<br>スコア100ごとに1pt（1回15ptまで）</p>
            <button class="btn drop-start" type="button">スタート</button>
            <p class="small muted drop-today">今日のゲームポイント ${st.today} / ${st.cap}pt</p>
          </div>
        </div>
      </div>
      <section class="card drop-ranking">
        <div class="drop-rank-head"><h3>今週のランキング</h3><span class="small muted">月曜にリセット</span></div>
        <div class="drop-rewards"><span>🥇 1位 100pt</span><span>🥈 2位 50pt</span><span>🥉 3位 30pt</span></div>
        <p class="small muted">毎週月曜に、先週の上位3人へポイントが届きます（500点以上のとき）。</p>
        <ol class="drop-rank-list">${rankRows(rkRes.data)}</ol>
        <div class="drop-lastweek">${lastWeekRows(lwRes.data)}</div>
        <p class="small muted drop-mybest">自分の最高記録：<b class="drop-best-all">${st.best}</b>点</p>
      </section>
    </div>`);

  const stage = app.querySelector('.drop-stage');
  const canvas = app.querySelector('.drop-canvas');
  const overlay = app.querySelector('.drop-overlay');
  const page = app.querySelector('.drop-page');
  const zoomBtn = app.querySelector('.drop-zoom');
  const setZoom = (on) => {
    page.classList.toggle('big', on);
    document.body.classList.toggle('drop-big-open', on);
    zoomBtn.setAttribute('aria-pressed', String(on));
    zoomBtn.querySelector('span').textContent = on ? 'もとに戻す' : '大きくする';
  };
  zoomBtn.onclick = () => setZoom(!page.classList.contains('big'));
  const onKey = (e) => { if (e.key === 'Escape' && page.classList.contains('big')) setZoom(false); };
  document.addEventListener('keydown', onKey);
  cleanup = () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('drop-big-open'); };
  const soundBtn = app.querySelector('.drop-sound');
  soundBtn.onclick = () => {
    try { localStorage.setItem('game_sound', soundOn() ? '0' : '1'); } catch { /* 保存できない */ }
    soundBtn.textContent = soundOn() ? '🔊' : '🔇';
    unlockAudio();
  };

  game = createGame({
    canvas,
    nextCanvas: app.querySelector('.drop-next'),
    scoreEl: app.querySelector('.drop-score'),
    onOver: (score) => finish(score),
    onTier: (t) => app.querySelectorAll('.drop-evo-item').forEach((el, i) => {
      el.classList.toggle('got', i <= t);
      el.classList.toggle('now', i === t && t > 0);
    }),
  });

  let sessionId = null;
  let starting = false;
  const start = async () => {
    if (starting) return;
    starting = true;
    unlockAudio();
    sessionId = null;
    try {
      const { data, error } = await sb.rpc('game_start', { p_game: 'drop' });
      if (error) throw error;
      sessionId = data;
    } catch (e) { showError(e); }
    if (version !== renderVersion) return;
    overlay.hidden = true;
    stage.classList.remove('over');
    game.start();
    starting = false;
  };
  app.querySelector('.drop-start').onclick = start;

  const finish = async (score) => {
    stage.classList.add('over');
    play('over', 1, 0.7);
    let res = null;
    if (sessionId) {
      try {
        const { data, error } = await sb.rpc('game_finish', { p_id: sessionId, p_score: score });
        if (error) throw error;
        res = data;
      } catch (e) { showError(e); }
      sessionId = null;
    }
    if (version !== renderVersion) return;
    if (res?.new_best) play('best', 1, 0.6);
    if (res) {
      const wb = app.querySelector('.drop-best');
      wb.textContent = Math.max(Number(wb.textContent) || 0, res.score || 0);
      app.querySelector('.drop-best-all').textContent = res.best;
    }
    overlay.className = 'drop-overlay end';
    mount(overlay, html`
      <div class="drop-panel">
        <div class="drop-title">${res?.new_best ? '自己ベスト更新!!' : 'おしまい'}</div>
        <div class="drop-final">${score}<small>点</small></div>
        ${res ? html`
          <div class="drop-earn ${res.points ? '' : 'zero'}">${res.points ? html`${icon('star', 18)} +${res.points}pt` : (res.invalid ? 'このゲームはポイントなし' : (res.today >= 50 ? '今日のポイントは上限です' : '100点ごとに1pt'))}</div>
          <p class="small muted">今日のゲームポイント ${res.today} / 50pt</p>` : html`<p class="small muted">ポイントは記録できませんでした</p>`}
        <p class="small drop-maxline">いちばん大きかったもの：<img src="${tierSrc(game.maxTier)}" alt=""> <b>${TIERS[game.maxTier].name}</b></p>
        <button class="btn drop-retry" type="button">もう一回</button>
      </div>`);
    overlay.hidden = false;
    overlay.querySelector('.drop-retry').onclick = start;
    try { await refreshPoints(); } catch { /* 表示だけ */ }
    const { data } = await sb.rpc('game_week_ranking');
    if (version === renderVersion && data) mount(app.querySelector('.drop-rank-list'), rankRows(data));
  };
}

function evoRow() {
  return TIERS.map((t, i) => html`<div class="drop-evo-item ${i === 0 ? 'got' : ''}" title="${t.name}"><span class="drop-evo-ball" style="--c:${t.c}"><img src="${tierSrc(i)}" alt=""></span><small>${t.name}</small></div>`);
}

function lastWeekRows(rows) {
  if (!rows?.length) return '';
  return html`<p class="small"><b>先週の結果</b></p><ul>${rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}">${['🥇', '🥈', '🥉'][i]} ${r.nickname}　${r.best}点${r.reward ? html` <span class="drop-lw-pt">+${r.reward}pt</span>` : ''}</li>`)}</ul>`;
}

function rankRows(rows) {
  if (!rows?.length) return html`<li class="muted small">今週はまだ記録がありません。1位になろう！</li>`;
  return rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}"><span class="drop-rank-no">${i + 1}</span><span class="drop-rank-name">${r.nickname}</span><b>${r.best}</b></li>`);
}

// =====================================================================
// ゲーム本体
function createGame({ canvas, nextCanvas, scoreEl, onOver, onTier }) {
  const ctx = canvas.getContext('2d');
  const nctx = nextCanvas.getContext('2d');
  let balls = [], parts = [], pops = [];
  let running = false, raf = 0, last = 0, acc = 0;
  let aimX = W / 2, cur = 0, next = 0, canDropAt = 0;
  let score = 0, combo = 0, lastMerge = 0, shake = 0, overTimer = 0, warn = 0, banner = null;
  let id = 0;
  const g = { maxTier: 0 };

  const pick = () => {
    const total = DROP_WEIGHTS.reduce((a, b) => a + b, 0);
    let r = Math.random() * total;
    for (let i = 0; i < DROP_WEIGHTS.length; i++) { r -= DROP_WEIGHTS[i]; if (r < 0) return i; }
    return 0;
  };

  // 画面の大きさ合わせ（くっきり表示）
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = canvas.clientWidth || W;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * (H / W) * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  const toX = (e) => {
    const rect = canvas.getBoundingClientRect();
    return ((e.clientX - rect.left) / rect.width) * W;
  };
  const clampAim = (x) => Math.max(TIERS[cur].r + 2, Math.min(W - TIERS[cur].r - 2, x));
  const onMove = (e) => { if (running) aimX = clampAim(toX(e)); };
  const onDown = (e) => { if (!running) return; canvas.setPointerCapture?.(e.pointerId); aimX = clampAim(toX(e)); };
  const onUp = (e) => {
    if (!running) return;
    aimX = clampAim(toX(e));
    const now = performance.now();
    if (now < canDropAt) return;
    canDropAt = now + 450;
    const t = TIERS[cur];
    balls.push({ id: ++id, x: aimX, y: DEADLINE - t.r - 6, vx: 0, vy: 1.5, r: t.r * 0.7, tr: t.r, tier: cur, born: now });
    play('drop', 1 + Math.random() * 0.1, 0.5);
    cur = next; next = pick(); drawNext();
    aimX = clampAim(aimX);
  };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  canvas.addEventListener('pointerup', onUp);
  const onVis = () => { last = performance.now(); acc = 0; };
  document.addEventListener('visibilitychange', onVis);

  function addScore(n) {
    score += n;
    scoreEl.textContent = score;
    scoreEl.classList.remove('bump'); void scoreEl.offsetWidth; scoreEl.classList.add('bump');
  }

  function merge(a, b, now) {
    a.dead = b.dead = true;
    const x = (a.x + b.x) / 2, y = (a.y + b.y) / 2;
    const color = TIERS[a.tier].c;
    combo = now - lastMerge < 900 ? combo + 1 : 1;
    lastMerge = now;
    if (a.tier === TIERS.length - 1) {
      // ペゼまるどうし → 消えて大ボーナス
      addScore(150);
      burst(x, y, '#FFD36E', 40, 9);
      pops.push({ x, y, text: '+150 ペゼまる合体!!', t: 0, big: true });
      shake = 16; play('max', 1, 0.9);
      return;
    }
    const nt = a.tier + 1;
    const T = TIERS[nt];
    balls.push({ id: ++id, x, y, vx: (a.vx + b.vx) / 2, vy: Math.min(a.vy, b.vy) - 1.2, r: Math.max(a.r, b.r), tr: T.r, tier: nt, born: now, glow: 1 });
    const pts = MERGE_SCORE[nt] + (combo >= 2 ? (combo - 1) * 3 : 0);
    addScore(pts);
    burst(x, y, color, 10 + nt * 2, 2 + nt * 0.5);
    pops.push({ x, y, text: `+${pts}`, t: 0 });
    if (nt > g.maxTier) {
      g.maxTier = nt;
      if (nt >= 4) banner = { text: `「${T.name}」ができた!`, t: 0 };
      onTier?.(nt);
    }
    play('merge', 0.75 + nt * 0.11 + Math.min(combo, 6) * 0.03, 0.7);
    if (nt >= 7) { play(nt === 9 ? 'max' : 'big', 1, 0.6); shake = Math.max(shake, 6 + nt); }
    else if (nt >= 5) shake = Math.max(shake, 3);
    if (combo >= 2) {
      pops.push({ x, y: y - 28, text: `${combo}連鎖!`, t: 0, combo: true });
      if (combo >= 3) play('combo', 1 + combo * 0.04, 0.45);
    }
  }

  function burst(x, y, color, n, speed) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = speed * (0.4 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, color: Math.random() < 0.3 ? '#fff' : color, size: 2 + Math.random() * 4 });
    }
  }

  function step(now) {
    const h = 1 / SUB;
    for (let s = 0; s < SUB; s++) {
      for (const b of balls) {
        if (b.r < b.tr) b.r = Math.min(b.tr, b.r + (b.tr - b.r) * 0.08 + 0.05);
        b.vy += GRAVITY * h;
        b.vx *= 0.999; b.vy *= 0.999;
        b.x += b.vx * h; b.y += b.vy * h;
        if (b.x - b.r < 0) { b.x = b.r; b.vx = Math.abs(b.vx) * 0.25; }
        if (b.x + b.r > W) { b.x = W - b.r; b.vx = -Math.abs(b.vx) * 0.25; }
        if (b.y + b.r > H) { b.y = H - b.r; b.vy = -Math.abs(b.vy) * 0.15; b.vx *= 0.96; }
      }
      for (let it = 0; it < 2; it++) {
        for (let i = 0; i < balls.length; i++) {
          const a = balls[i]; if (a.dead) continue;
          for (let j = i + 1; j < balls.length; j++) {
            const b = balls[j]; if (b.dead) continue;
            const dx = b.x - a.x, dy = b.y - a.y;
            const rr = a.r + b.r;
            const d2 = dx * dx + dy * dy;
            if (d2 >= rr * rr) continue;
            const d = Math.sqrt(d2) || 0.01;
            if (a.tier === b.tier) { merge(a, b, now); break; }
            const nx = dx / d, ny = dy / d, over = rr - d;
            const ma = a.r * a.r, mb = b.r * b.r, mt = ma + mb;
            a.x -= nx * over * (mb / mt); a.y -= ny * over * (mb / mt);
            b.x += nx * over * (ma / mt); b.y += ny * over * (ma / mt);
            const vn = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
            if (vn < 0) {
              const jimp = -(1.1) * vn / (1 / ma + 1 / mb);
              a.vx -= (jimp / ma) * nx; a.vy -= (jimp / ma) * ny;
              b.vx += (jimp / mb) * nx; b.vy += (jimp / mb) * ny;
              // こすれる力（転がりすぎないように）
              const tx = -ny, ty = nx;
              const vt = (b.vx - a.vx) * tx + (b.vy - a.vy) * ty;
              const f = vt * 0.04;
              a.vx += tx * f * (mb / mt); a.vy += ty * f * (mb / mt);
              b.vx -= tx * f * (ma / mt); b.vy -= ty * f * (ma / mt);
            }
          }
        }
        if (balls.some((b) => b.dead)) balls = balls.filter((b) => !b.dead);
      }
    }
    // はみ出しチェック（落としたばかりのものは数えない）
    const outside = balls.some((b) => now - b.born > 1500 && b.y - b.r < DEADLINE && Math.abs(b.vy) < 1.5);
    if (outside) { overTimer += 1000 / 60; warn = Math.min(1, warn + 0.05); } else { overTimer = Math.max(0, overTimer - 1000 / 30); warn = Math.max(0, warn - 0.05); }
    if (overTimer > 2000) gameOver();

    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.vx *= 0.98; p.life -= 0.025; }
    parts = parts.filter((p) => p.life > 0);
    for (const p of pops) p.t += 1 / 60;
    pops = pops.filter((p) => p.t < (p.big ? 1.8 : 0.9));
    for (const b of balls) if (b.glow) b.glow = Math.max(0, b.glow - 0.04);
    if (banner) { banner.t += 1 / 60; if (banner.t > 1.6) banner = null; }
    shake *= 0.86;
  }

  function drawBall(c, b, x, y, r) {
    const T = TIERS[b.tier];
    c.save();
    if (b.glow) { c.shadowColor = T.c; c.shadowBlur = 30 * b.glow; }
    const grad = c.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
    grad.addColorStop(0, '#ffffff');
    grad.addColorStop(0.3, T.c);
    grad.addColorStop(1, shade(T.c, -0.1));
    c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fillStyle = grad; c.fill();
    c.shadowBlur = 0;
    c.lineWidth = 2.5; c.strokeStyle = '#fff'; c.stroke();
    const img = tierImgs[b.tier];
    const label = false;     // 名前は出さない（イラストだけ）
    if (b.tier === TIERS.length - 1) {
      c.save(); c.beginPath(); c.arc(x, y, r - 3, 0, Math.PI * 2); c.clip();
      if (img.complete && img.naturalWidth) {
        const s = (r * 2.1) / Math.max(img.naturalWidth, img.naturalHeight);
        c.drawImage(img, x - (img.naturalWidth * s) / 2, y - (img.naturalHeight * s) / 2 + r * 0.08, img.naturalWidth * s, img.naturalHeight * s);
      }
      c.restore();
      c.lineWidth = 4; c.strokeStyle = `hsl(${(performance.now() / 8) % 360} 90% 65%)`; c.beginPath(); c.arc(x, y, r - 1, 0, Math.PI * 2); c.stroke();
    } else if (img.complete && img.naturalWidth) {
      const s = r * (label ? 1.3 : 1.5);
      c.drawImage(img, x - s / 2, y - s / 2 - (label ? r * 0.16 : 0), s, s);
    }
    if (label) {
      c.font = `900 ${Math.round(Math.min(18, r * 0.3))}px system-ui, "Hiragino Sans", sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.lineWidth = 4; c.strokeStyle = '#fff'; c.fillStyle = '#3B2B57';
      const ly = y + r * (b.tier === TIERS.length - 1 ? 0.7 : 0.62);
      c.strokeText(T.name, x, ly); c.fillText(T.name, x, ly);
    }
    c.restore();
  }

  function draw() {
    ctx.save();
    ctx.clearRect(0, 0, W, H);
    if (shake > 0.3) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    // 背景
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#FFF8EC'); bg.addColorStop(1, '#F6EEFF');
    ctx.fillStyle = bg; ctx.fillRect(-20, -20, W + 40, H + 40);
    // はみ出しライン
    ctx.save();
    ctx.setLineDash([8, 7]);
    ctx.lineWidth = 2 + warn * 2;
    ctx.strokeStyle = warn > 0 ? `rgba(255,${Math.round(90 - warn * 60)},90,${0.5 + warn * 0.5 * (0.6 + 0.4 * Math.sin(performance.now() / 80))})` : 'rgba(255,90,110,.45)';
    ctx.beginPath(); ctx.moveTo(0, DEADLINE); ctx.lineTo(W, DEADLINE); ctx.stroke();
    ctx.restore();
    if (warn > 0) { ctx.fillStyle = `rgba(255,60,80,${warn * 0.12})`; ctx.fillRect(0, 0, W, DEADLINE); }
    // 落とす前の玉とガイド
    if (running) {
      const t = TIERS[cur];
      const ready = performance.now() >= canDropAt;
      ctx.save();
      ctx.strokeStyle = 'rgba(120,90,170,.25)'; ctx.lineWidth = 2; ctx.setLineDash([3, 6]);
      ctx.beginPath(); ctx.moveTo(aimX, DEADLINE - t.r); ctx.lineTo(aimX, H); ctx.stroke();
      ctx.restore();
      ctx.globalAlpha = ready ? 1 : 0.45;
      drawBall(ctx, { tier: cur }, aimX, DEADLINE - t.r - 6, t.r);
      ctx.globalAlpha = 1;
    }
    for (const b of balls) drawBall(ctx, b, b.x, b.y, b.r);
    for (const p of parts) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (const p of pops) {
      const k = p.t / (p.big ? 1.8 : 0.9);
      ctx.save();
      ctx.globalAlpha = 1 - k;
      ctx.font = `900 ${p.big ? 26 : p.combo ? 22 : 18}px system-ui, sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff';
      ctx.fillStyle = p.combo ? '#FF3E7F' : p.big ? '#E08A00' : '#5B3A9E';
      const yy = p.y - 30 * k - 10;
      ctx.strokeText(p.text, p.x, yy); ctx.fillText(p.text, p.x, yy);
      ctx.restore();
    }
    if (banner) {
      const k = banner.t;
      const s = k < 0.2 ? 0.6 + k * 2 : 1;
      ctx.save();
      ctx.globalAlpha = k > 1.3 ? Math.max(0, 1 - (k - 1.3) / 0.3) : 1;
      ctx.translate(W / 2, H * 0.42); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(40,20,70,.82)';
      roundRect(ctx, -150, -26, 300, 52, 26); ctx.fill();
      ctx.font = '900 22px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#FFE27A'; ctx.fillText(banner.text, 0, 1);
      ctx.restore();
    }
    ctx.restore();
  }

  function drawNext() {
    const dpr = 2;
    nextCanvas.width = 56 * dpr; nextCanvas.height = 56 * dpr;
    nctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    nctx.clearRect(0, 0, 56, 56);
    const r = Math.min(24, TIERS[next].r);
    drawBall(nctx, { tier: next }, 28, 28, r);
  }

  function loop(t) {
    raf = requestAnimationFrame(loop);
    if (!last) last = t;
    acc += Math.min(60, t - last);
    last = t;
    while (acc >= 1000 / 60) {
      if (running) step(t);
      else { for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.15; p.life -= 0.02; } parts = parts.filter((p) => p.life > 0); shake *= 0.86; }
      acc -= 1000 / 60;
    }
    draw();
  }

  function gameOver() {
    if (!running) return;
    running = false;
    shake = 10;
    for (const b of balls) burst(b.x, b.y, TIERS[b.tier].c, 3, 2);
    onOver(score);
  }

  raf = requestAnimationFrame(loop);
  g.start = () => {
    balls = []; parts = []; pops = []; banner = null;
    score = 0; combo = 0; overTimer = 0; warn = 0; g.maxTier = 0; onTier?.(0);
    scoreEl.textContent = '0';
    cur = pick(); next = pick(); drawNext();
    aimX = W / 2; canDropAt = performance.now() + 300;
    running = true;
  };
  g.stop = () => {
    running = false;
    cancelAnimationFrame(raf);
    ro.disconnect();
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerdown', onDown);
    canvas.removeEventListener('pointerup', onUp);
    document.removeEventListener('visibilitychange', onVis);
  };
  g.debug = () => ({ balls, score, running });
  return g;
}

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const f = (v) => Math.max(0, Math.min(255, Math.round(v + (k < 0 ? v * k : (255 - v) * k))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function roundRect(c, x, y, w, h, r) {
  c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath();
}
