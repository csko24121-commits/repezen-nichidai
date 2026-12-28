// ミニゲーム「単位キャッチ」：左右に動いて、落ちてくる「単位」をキャッチ。「落単」に当たるとライフが減る
// ポイントの計算はデータベース側（スコア20ごとに1pt・1回15ptまで・ゲーム全体で1日50ptまで）
import { sb, html, mount, icon, showError, refreshPoints } from '../lib.js';

const W = 360, H = 540;
const GROUND = 40;
const BASKET_SCALE = 0.78;                 // ペゼまるとかごの大きさ（1 = もとの大きさ）
const BASKET_DRAW_W = 76, BASKET_W = Math.round(BASKET_DRAW_W * BASKET_SCALE), BASKET_Y = H - GROUND - 24;
const MAX_LIVES = 3;
const MEDALS = [[500, '💎', 'プラチナ'], [300, '🥇', '金'], [200, '🥈', '銀'], [100, '🥉', '銅']];
const TYPES = {
  good:  { r: 17, fill: '#7CD39A', ring: '#2E9E5B', text: '単', textColor: '#fff' },
  gold:  { r: 19, fill: '#FFD24A', ring: '#D18A00', text: '優', textColor: '#7A4A00' },
  bad:   { r: 18, fill: '#FF6B6B', ring: '#C43333', text: '落', textColor: '#fff' },
  heart: { r: 16, fill: '#FFB3D1', ring: '#E0558E', text: '♥', textColor: '#fff' },
};

// ---------- 音 ----------
let actx = null, master = null;
const bufs = {};
const SOUNDS = { get: 'sounds/kiran2.mp3', gold: 'sounds/shakin.mp3', bad: 'sounds/gusa.mp3', heart: 'sounds/hirameku.mp3', step: 'sounds/levelup.mp3', over: 'sounds/shock.mp3', best: 'sounds/cheer.mp3', miss: 'sounds/nyu.mp3' };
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

const pezeImg = new Image();
pezeImg.src = 'img/peze-gacha/peace.webp';

let game = null;
let cleanup = null;
let renderVersion = 0;

// テスト用（ゲームの状態を読むだけ）
export const _debug = () => game?.debug?.();

export function destroy() {
  renderVersion++;
  game?.stop(); game = null;
  cleanup?.(); cleanup = null;
}

export async function render(app) {
  const version = ++renderVersion;
  const stRes = await sb.rpc('game_status', { p_game: 'catch' });
  const [rkRes, lwRes] = await Promise.all([sb.rpc('game_week_ranking_for', { p_game: 'catch' }), sb.rpc('game_last_week_for', { p_game: 'catch' })]);
  if (version !== renderVersion) return;
  if (stRes.error) throw stRes.error;
  const st = stRes.data || { today: 0, cap: 50, best: 0, week_best: 0 };

  mount(app, html`
    <div class="drop-page flap-page catch-page">
      <div class="page-head"><a class="back" href="#/games">${icon('back')}</a><h2>単位キャッチ</h2>
        <button class="drop-zoom" type="button" aria-pressed="false">${icon('expand', 16)}<span>大きくする</span></button>
        <button class="drop-sound" type="button" aria-label="音のオン・オフ">${soundOn() ? '🔊' : '🔇'}</button></div>
      <div class="drop-hud flap-hud">
        <div><small>今週のベスト</small><b class="drop-best">${st.week_best ?? 0}</b></div>
        <div><small>自分の最高</small><b class="flap-best-all">${st.best}</b></div>
        <div><small>今日のゲームpt</small><b class="flap-today">${st.today}<span class="flap-cap">/${st.cap}</span></b></div>
      </div>
      <div class="drop-stage">
        <canvas class="drop-canvas" aria-label="単位キャッチのゲーム画面"></canvas>
        <div class="drop-overlay start">
          <div class="drop-panel">
            <div class="drop-title">単位キャッチ</div>
            <p>左右に動かして、落ちてくるものをキャッチ！</p>
            <div class="catch-legend">
              <span><i class="ci good">単</i>単位 +1</span>
              <span><i class="ci gold">優</i>優 +5</span>
              <span><i class="ci heart">♥</i>ライフ回復</span>
              <span><i class="ci bad">落</i>落単はさけて！</span>
            </div>
            <p class="small">落単に3回当たるとおしまい。続けてキャッチするとコンボで点が増える！<br>だんだん速くなり、横から飛んでくる落単も。⚠マークに注意！<br>スコア8ごとに1pt（1回15ptまで）・パソコンは ← → キーでも動けます</p>
            <button class="btn drop-start" type="button">スタート</button>
          </div>
        </div>
      </div>
      <section class="card drop-ranking">
        <div class="drop-rank-head"><h3>今週のランキング</h3><span class="small muted">月曜にリセット</span></div>
        <div class="drop-rewards"><span>🥇 1位 100pt</span><span>🥈 2位 50pt</span><span>🥉 3位 30pt</span></div>
        <p class="small muted">毎週月曜に、先週の上位3人へポイントが届きます（100点以上のとき）。</p>
        <ol class="drop-rank-list">${rankRows(rkRes.data)}</ol>
        <div class="drop-lastweek">${lastWeekRows(lwRes.data)}</div>
      </section>
    </div>`);

  const page = app.querySelector('.drop-page');
  const stage = app.querySelector('.drop-stage');
  const overlay = app.querySelector('.drop-overlay');
  const zoomBtn = app.querySelector('.drop-zoom');
  const setZoom = (on) => {
    page.classList.toggle('big', on);
    document.body.classList.toggle('drop-big-open', on);
    zoomBtn.setAttribute('aria-pressed', String(on));
    zoomBtn.querySelector('span').textContent = on ? 'もとに戻す' : '大きくする';
  };
  zoomBtn.onclick = () => setZoom(!page.classList.contains('big'));
  const soundBtn = app.querySelector('.drop-sound');
  soundBtn.onclick = () => {
    try { localStorage.setItem('game_sound', soundOn() ? '0' : '1'); } catch { /* 保存できない */ }
    soundBtn.textContent = soundOn() ? '🔊' : '🔇';
    unlockAudio();
  };

  let session = null;
  game = createGame({ canvas: app.querySelector('.drop-canvas'), onOver: (score) => finish(score) });

  const keys = new Set();
  const onKeyDown = (e) => {
    if (e.key === 'Escape' && page.classList.contains('big')) { setZoom(false); return; }
    if (!overlay.hidden) return;
    if (['ArrowLeft', 'ArrowRight', 'a', 'd', 'A', 'D'].includes(e.key)) { e.preventDefault(); keys.add(e.key.toLowerCase().replace('arrow', '')); game?.setKeys(keys); }
  };
  const onKeyUp = (e) => { keys.delete(e.key.toLowerCase().replace('arrow', '')); game?.setKeys(keys); };
  document.addEventListener('keydown', onKeyDown);
  document.addEventListener('keyup', onKeyUp);
  cleanup = () => {
    document.removeEventListener('keydown', onKeyDown);
    document.removeEventListener('keyup', onKeyUp);
    document.body.classList.remove('drop-big-open');
  };

  const start = () => {
    unlockAudio();
    session = sb.rpc('game_start', { p_game: 'catch' }).then(({ data, error }) => { if (error) throw error; return data; })
      .catch((e) => { showError(e); return null; });
    overlay.hidden = true;
    stage.classList.remove('over');
    game.start();
  };
  app.querySelector('.drop-start').onclick = start;

  const finish = async (score) => {
    stage.classList.add('over');
    let res = null;
    const id = session ? await session : null;
    session = null;
    if (id) {
      try {
        const { data, error } = await sb.rpc('game_finish', { p_id: id, p_score: score });
        if (error) throw error;
        res = data;
      } catch (e) { showError(e); }
    }
    if (version !== renderVersion) return;
    await new Promise((r) => setTimeout(r, 600));
    if (version !== renderVersion) return;
    if (res?.new_best) play('best', 1, 0.6);
    if (res) {
      const wb = app.querySelector('.drop-best');
      wb.textContent = Math.max(Number(wb.textContent) || 0, res.score || 0);
      app.querySelector('.flap-best-all').textContent = res.best;
      mount(app.querySelector('.flap-today'), html`${res.today}<span class="flap-cap">/50</span>`);
    }
    const medal = MEDALS.find(([n]) => score >= n);
    const stats = game.stats();
    overlay.className = 'drop-overlay end';
    mount(overlay, html`
      <div class="drop-panel">
        <div class="drop-title">${res?.new_best ? '自己ベスト更新!!' : 'おしまい'}</div>
        ${medal ? html`<div class="flap-medal">${medal[1]}<small>${medal[2]}メダル</small></div>` : ''}
        <div class="drop-final">${score}<small>点</small></div>
        <p class="small muted">キャッチ ${stats.caught}個・最大 ${stats.maxCombo}コンボ</p>
        ${res ? html`
          <div class="drop-earn ${res.points ? '' : 'zero'}">${res.points ? html`${icon('star', 18)} +${res.points}pt` : (res.invalid ? 'このゲームはポイントなし' : (res.today >= 50 ? '今日のポイントは上限です' : '8点ごとに1pt'))}</div>` : (score > 0 ? html`<p class="small muted">ポイントは記録できませんでした</p>` : '')}
        ${!medal ? html`<p class="small muted">100点で🥉銅メダル！</p>` : ''}
        <button class="btn drop-retry" type="button">もう一回</button>
      </div>`);
    overlay.hidden = false;
    overlay.querySelector('.drop-retry').onclick = start;
    try { await refreshPoints(); } catch { /* 表示だけ */ }
    const { data } = await sb.rpc('game_week_ranking_for', { p_game: 'catch' });
    if (version === renderVersion && data) mount(app.querySelector('.drop-rank-list'), rankRows(data));
  };
}

function lastWeekRows(rows) {
  if (!rows?.length) return '';
  return html`<p class="small"><b>先週の結果</b></p><ul>${rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}">${['🥇', '🥈', '🥉'][i]} ${r.nickname}　${r.best}点${r.reward ? html` <span class="drop-lw-pt">+${r.reward}pt</span>` : ''}</li>`)}</ul>`;
}

function rankRows(rows) {
  if (!rows?.length) return html`<li class="muted small">今週はまだ記録がありません。1位になろう！</li>`;
  return rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}"><span class="drop-rank-no">${i + 1}</span><span class="drop-rank-name">${r.nickname}</span><b>${r.best}点</b></li>`);
}

// =====================================================================
// ゲーム本体
function createGame({ canvas, onOver }) {
  const ctx = canvas.getContext('2d');
  let mode = 'idle';
  let x = W / 2, targetX = W / 2, keyDir = 0, tilt = 0;
  let items = [], parts = [], pops = [], warns = [];
  let sideIn = 0, phase = 0;
  let score = 0, lives = MAX_LIVES, combo = 0, maxCombo = 0, caught = 0;
  let elapsed = 0, spawnIn = 0, shake = 0, redFlash = 0, goldFlash = 0, banner = null, t = 0, nextStep = 100;
  let raf = 0, last = 0, acc = 0;
  const g = {};

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = canvas.clientWidth || W;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * (H / W) * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  const toX = (e) => { const r = canvas.getBoundingClientRect(); return ((e.clientX - r.left) / r.width) * W; };
  const onMove = (e) => { if (mode === 'play') targetX = toX(e); };
  const onDown = (e) => { if (mode !== 'play') return; e.preventDefault(); canvas.setPointerCapture?.(e.pointerId); targetX = toX(e); };
  canvas.addEventListener('pointermove', onMove);
  canvas.addEventListener('pointerdown', onDown);
  const onVis = () => { last = performance.now(); acc = 0; };
  document.addEventListener('visibilitychange', onVis);
  g.setKeys = (keys) => { keyDir = (keys.has('right') || keys.has('d') ? 1 : 0) - (keys.has('left') || keys.has('a') ? 1 : 0); };

  // むずかしさ：はじめから少し速く、どんどん速く・多くなる
  const fallSpeed = () => Math.min(9, 3 + elapsed * 0.075);
  const spawnGap = () => Math.max(13, 46 - elapsed * 0.75);   // フレーム数（60で1秒）
  const SIDE_START = 10, WOBBLE_START = 22;                    // 横から飛んでくる落単・ゆれる落単が出はじめる秒数
  const sideGap = () => Math.max(55, 230 - (elapsed - SIDE_START) * 3.2);

  // 横から落単：⚠マークを出してから、プレイヤーのいる所めがけて放物線で飛んでくる
  function warnSide() {
    const fromLeft = Math.random() < 0.5;
    warns.push({ fromLeft, y: 110 + Math.random() * 170, t: 0, dur: Math.max(32, 50 - (elapsed - SIDE_START) * 0.4) });
  }
  function throwSide(w) {
    const r = TYPES.bad.r;
    const sx = w.fromLeft ? -r : W + r, sy = w.y;
    const tx = Math.max(30, Math.min(W - 30, x + (Math.random() - 0.5) * 50));   // 今いる所をねらう
    const T = Math.max(42, 78 - (elapsed - SIDE_START) * 0.6);                    // 着くまでのフレーム数
    const grav = 0.12;
    items.push({ x: sx, y: sy, vx: (tx - sx) / T, vy: (BASKET_Y - sy - 0.5 * grav * T * T) / T, grav, type: 'bad', side: true, rot: 0, spin: (w.fromLeft ? 1 : -1) * 0.18 });
    play('miss', 1.6, 0.35);
  }

  function spawn() {
    const badP = 0.2 + Math.min(0.16, elapsed * 0.003);
    const r = Math.random();
    let type = 'good';
    if (r < badP) type = 'bad';
    else if (r < badP + 0.06) type = 'gold';
    else if (r < badP + 0.08 && lives < MAX_LIVES) type = 'heart';
    const T = TYPES[type];
    const sp = fallSpeed() * (0.85 + Math.random() * 0.3) * (type === 'gold' ? 1.15 : 1);
    const it = { x: T.r + 6 + Math.random() * (W - 2 * T.r - 12), y: -T.r, vy: sp, type, rot: (Math.random() - 0.5) * 0.2, spin: 0 };
    // ゆれる落単：左右にふらふらしながら落ちてくる
    if (type === 'bad' && elapsed > WOBBLE_START && Math.random() < Math.min(0.55, 0.25 + (elapsed - WOBBLE_START) * 0.01)) {
      it.amp = 40 + Math.random() * 35; it.bx = Math.max(it.amp + T.r, Math.min(W - it.amp - T.r, it.x)); it.ph = Math.random() * 6.28; it.freq = 0.05 + Math.random() * 0.03;
    }
    items.push(it);
  }

  function burst(px, py, color, n, spd) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = spd * (0.4 + Math.random());
      parts.push({ x: px, y: py, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1.2, life: 1, color: Math.random() < 0.3 ? '#fff' : color, size: 2 + Math.random() * 3.5 });
    }
  }

  function addScore(n, px, py, text) {
    score += n;
    pops.push({ x: px, y: py, text: text || `+${n}`, t: 0, big: n >= 5 });
    if (score >= nextStep) {
      const m = MEDALS.slice().reverse().find(([s]) => s === nextStep);
      banner = { text: m ? `${m[1]} ${m[2]}メダル！ ${nextStep}点` : `${nextStep}点 突破!`, t: 0 };
      play('step', 1, 0.6); goldFlash = 0.4;
      nextStep += 100;
    }
  }

  function catchItem(it) {
    const T = TYPES[it.type];
    if (it.type === 'bad') {
      lives--; combo = 0; shake = 12; redFlash = 1;
      burst(it.x, it.y, '#FF6B6B', 18, 3.5);
      pops.push({ x: it.x, y: it.y - 10, text: '落単…', t: 0, bad: true });
      play('bad', 1, 0.8);
      if (lives <= 0) gameOver();
      return;
    }
    if (it.type === 'heart') {
      lives = Math.min(MAX_LIVES, lives + 1);
      burst(it.x, it.y, '#FFB3D1', 14, 3);
      pops.push({ x: it.x, y: it.y - 10, text: 'ライフ+1', t: 0 });
      play('heart', 1, 0.6);
      return;
    }
    combo++; caught++; maxCombo = Math.max(maxCombo, combo);
    const bonus = combo >= 25 ? 2 : combo >= 10 ? 1 : 0;
    const base = it.type === 'gold' ? 5 : 1;
    addScore(base + bonus, it.x, it.y - 12);
    burst(it.x, it.y, T.fill, it.type === 'gold' ? 18 : 8, it.type === 'gold' ? 3.5 : 2.2);
    if (it.type === 'gold') { play('gold', 1, 0.6); goldFlash = Math.max(goldFlash, 0.35); }
    else play('get', 0.85 + Math.min(combo, 30) * 0.02, 0.5);
    if (combo === 10 || combo === 25) banner = { text: combo === 10 ? '10コンボ！ 1個+2点に' : '25コンボ！！ 1個+3点に', t: 0 };
  }

  function gameOver() {
    if (mode !== 'play') return;
    mode = 'over';
    shake = 16;
    play('over', 1, 0.6);
    onOver(score);
  }

  function step() {
    t++;
    if (mode === 'play') {
      elapsed += 1 / 60;
      if (keyDir) targetX += keyDir * 7.5;
      targetX = Math.max(BASKET_W / 2, Math.min(W - BASKET_W / 2, targetX));
      const prev = x;
      x += (targetX - x) * 0.35;
      tilt = Math.max(-0.25, Math.min(0.25, (x - prev) * 0.04));
      if (--spawnIn <= 0) { spawn(); spawnIn = spawnGap() * (0.7 + Math.random() * 0.6); }
      if (phase === 0 && elapsed >= SIDE_START) { phase = 1; banner = { text: '⚠ 横から落単が飛んでくる！', t: 0 }; sideIn = 40; }
      if (phase === 1 && elapsed >= WOBBLE_START) { phase = 2; banner = { text: '落単がゆれはじめた…！', t: 0 }; }
      if (phase >= 1 && --sideIn <= 0) {
        warnSide();
        if (elapsed > 40 && Math.random() < 0.35) warnSide();     // 後半は2つ同時のことも
        sideIn = sideGap() * (0.75 + Math.random() * 0.5);
      }
      for (const w of warns) if (++w.t >= w.dur) { w.done = true; throwSide(w); }
      warns = warns.filter((w) => !w.done);
      for (const it of items) {
        if (it.side) { it.x += it.vx; it.vy += it.grav; it.y += it.vy; }
        else if (it.amp) { it.y += it.vy; it.ph += it.freq; it.x = it.bx + Math.sin(it.ph) * it.amp; }
        else it.y += it.vy;
        it.rot += it.spin;
        const T = TYPES[it.type];
        if (!it.done && it.y + T.r >= BASKET_Y - 8 && it.y - T.r <= BASKET_Y + 12 && Math.abs(it.x - x) < BASKET_W / 2 + T.r * 0.4) {
          it.done = true; catchItem(it);
        } else if (!it.done && it.y - T.r > H - GROUND) {
          it.done = true;
          if (it.type === 'good' || it.type === 'gold') {
            if (combo >= 5) pops.push({ x: it.x, y: H - GROUND - 14, text: 'コンボが切れた', t: 0, bad: true });
            combo = 0; play('miss', 1, 0.3);
          }
        }
      }
      items = items.filter((it) => !it.done && it.y - 30 < H && it.x > -80 && it.x < W + 80);
    } else if (mode === 'idle') {
      x = W / 2 + Math.sin(t / 40) * 60; tilt = Math.cos(t / 40) * 0.08;
    }
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.14; p.life -= 0.03; }
    parts = parts.filter((p) => p.life > 0);
    for (const p of pops) p.t += 1 / 60;
    pops = pops.filter((p) => p.t < 0.9);
    if (banner) { banner.t += 1 / 60; if (banner.t > 1.5) banner = null; }
    shake *= 0.86; redFlash = Math.max(0, redFlash - 0.05); goldFlash = Math.max(0, goldFlash - 0.03);
  }

  function rr(px, py, w, h, r) {
    ctx.beginPath(); ctx.moveTo(px + r, py); ctx.arcTo(px + w, py, px + w, py + h, r); ctx.arcTo(px + w, py + h, px, py + h, r);
    ctx.arcTo(px, py + h, px, py, r); ctx.arcTo(px, py, px + w, py, r); ctx.closePath();
  }

  function drawItem(it) {
    const T = TYPES[it.type];
    ctx.save(); ctx.translate(it.x, it.y); ctx.rotate(it.rot);
    if (it.type === 'gold') { ctx.shadowColor = '#FFD24A'; ctx.shadowBlur = 16; }
    ctx.beginPath(); ctx.arc(0, 0, T.r, 0, Math.PI * 2); ctx.fillStyle = T.fill; ctx.fill();
    ctx.shadowBlur = 0;
    ctx.lineWidth = 3; ctx.strokeStyle = T.ring; ctx.stroke();
    ctx.lineWidth = 2; ctx.strokeStyle = 'rgba(255,255,255,.7)'; ctx.beginPath(); ctx.arc(0, 0, T.r - 5, Math.PI * 1.1, Math.PI * 1.6); ctx.stroke();
    ctx.font = `900 ${Math.round(T.r * 1.05)}px "Hiragino Sans","Noto Sans JP",system-ui,sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = T.textColor;
    ctx.fillText(T.text, 0, 1);
    if (it.type === 'bad') {
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(-T.r * 0.75, -T.r * 0.75); ctx.lineTo(T.r * 0.75, T.r * 0.75); ctx.stroke();
    }
    ctx.restore();
  }

  function drawWarn(w) {
    const blink = Math.floor(w.t / 6) % 2 === 0;
    const px = w.fromLeft ? 22 : W - 22;
    ctx.save(); ctx.translate(px, w.y); ctx.scale(1 + (blink ? 0.12 : 0), 1 + (blink ? 0.12 : 0));
    ctx.fillStyle = blink ? '#FF3B3B' : '#FFB020'; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(0, -17); ctx.lineTo(16, 12); ctx.lineTo(-16, 12); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff'; ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('!', 0, 2);
    // 飛んでくる向きの矢印
    ctx.fillStyle = '#FF3B3B'; const d = w.fromLeft ? 1 : -1;
    ctx.beginPath(); ctx.moveTo(d * 24, -6); ctx.lineTo(d * 34, 0); ctx.lineTo(d * 24, 6); ctx.closePath(); ctx.fill();
    ctx.restore();
  }

  function drawBasket() {
    ctx.save(); ctx.translate(x, BASKET_Y); ctx.rotate(tilt); ctx.scale(BASKET_SCALE, BASKET_SCALE);
    // ペゼまる（かごの後ろから顔を出す）
    if (pezeImg.complete && pezeImg.naturalWidth) {
      const h = 64, w = h * pezeImg.naturalWidth / pezeImg.naturalHeight;
      ctx.drawImage(pezeImg, -w / 2, -h - 2, w, h);
    }
    // かご
    ctx.fillStyle = '#D89B5B'; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5;
    ctx.beginPath(); ctx.moveTo(-BASKET_DRAW_W / 2, -10); ctx.lineTo(BASKET_DRAW_W / 2, -10); ctx.lineTo(BASKET_DRAW_W / 2 - 9, 22); ctx.lineTo(-BASKET_DRAW_W / 2 + 9, 22); ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#A86C33'; ctx.lineWidth = 2;
    for (let i = -2; i <= 2; i++) { ctx.beginPath(); ctx.moveTo(i * 13, -9); ctx.lineTo(i * 11, 21); ctx.stroke(); }
    ctx.beginPath(); ctx.moveTo(-BASKET_DRAW_W / 2 + 4, 6); ctx.lineTo(BASKET_DRAW_W / 2 - 4, 6); ctx.stroke();
    ctx.fillStyle = '#F2C38F'; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5;
    rr(-BASKET_DRAW_W / 2 - 4, -14, BASKET_DRAW_W + 8, 8, 4); ctx.fill(); ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (shake > 0.3) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#FFE9C7'); sky.addColorStop(0.55, '#FDF2FF'); sky.addColorStop(1, '#EAF4FF');
    ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
    // うしろの校舎（シルエット）
    ctx.fillStyle = 'rgba(155,130,200,.18)';
    ctx.fillRect(20, H - GROUND - 150, 90, 150); ctx.fillRect(130, H - GROUND - 210, 100, 210); ctx.fillRect(250, H - GROUND - 120, 90, 120);
    ctx.fillStyle = 'rgba(255,255,255,.5)';
    for (let bx = 32; bx < 330; bx += 22) for (let by = H - GROUND - 200; by < H - GROUND - 20; by += 26) {
      if ((bx > 110 && bx < 130) || (bx > 230 && bx < 250)) continue;
      if (by < H - GROUND - (bx < 110 ? 140 : bx < 230 ? 200 : 110)) continue;
      ctx.fillRect(bx, by, 10, 12);
    }
    // 地面
    ctx.fillStyle = '#C9E7A2'; ctx.fillRect(-20, H - GROUND, W + 40, GROUND + 20);
    ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-20, H - GROUND); ctx.lineTo(W + 20, H - GROUND); ctx.stroke();
    for (const it of items) drawItem(it);
    for (const w of warns) drawWarn(w);
    drawBasket();
    for (const p of parts) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (const p of pops) {
      ctx.save(); ctx.globalAlpha = 1 - p.t / 0.9;
      ctx.font = `900 ${p.big ? 24 : 17}px system-ui, sans-serif`; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.fillStyle = p.bad ? '#E03A3A' : p.big ? '#D18A00' : '#2E7D4F';
      ctx.strokeText(p.text, p.x, p.y - p.t * 34); ctx.fillText(p.text, p.x, p.y - p.t * 34); ctx.restore();
    }
    // 上の表示：ライフ・スコア・コンボ
    if (mode !== 'idle') {
      ctx.save();
      ctx.font = '22px system-ui, sans-serif'; ctx.textBaseline = 'middle';
      for (let i = 0; i < MAX_LIVES; i++) { ctx.globalAlpha = i < lives ? 1 : 0.22; ctx.fillText('❤️', 12 + i * 26, 26); }
      ctx.globalAlpha = 1;
      ctx.font = '900 44px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 7; ctx.strokeStyle = '#3B2B57'; ctx.fillStyle = '#fff';
      ctx.strokeText(String(score), W / 2, 34); ctx.fillText(String(score), W / 2, 34);
      if (combo >= 2) {
        ctx.font = '900 17px system-ui, sans-serif'; ctx.textAlign = 'right';
        ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.fillStyle = combo >= 25 ? '#E0457B' : combo >= 10 ? '#D18A00' : '#5B3A9E';
        const txt = `${combo}コンボ${combo >= 25 ? ' ×3' : combo >= 10 ? ' ×2' : ''}`;
        ctx.strokeText(txt, W - 12, 26); ctx.fillText(txt, W - 12, 26);
      }
      ctx.restore();
    }
    if (banner) {
      const k = banner.t, s = k < 0.2 ? 0.6 + k * 2 : 1;
      ctx.save(); ctx.globalAlpha = k > 1.2 ? Math.max(0, 1 - (k - 1.2) / 0.3) : 1;
      ctx.translate(W / 2, H * 0.3); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(40,20,70,.82)'; rr(-145, -24, 290, 48, 24); ctx.fill();
      ctx.font = '900 19px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFE27A';
      ctx.fillText(banner.text, 0, 1); ctx.restore();
    }
    if (redFlash > 0) { ctx.fillStyle = `rgba(255,60,60,${redFlash * 0.3})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
    if (goldFlash > 0) { ctx.fillStyle = `rgba(255,220,120,${goldFlash * 0.35})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
    ctx.restore();
  }

  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (!last) last = ts;
    acc += Math.min(60, ts - last);
    last = ts;
    while (acc >= 1000 / 60) { step(); acc -= 1000 / 60; }
    draw();
  }
  raf = requestAnimationFrame(loop);

  g.start = () => {
    items = []; parts = []; pops = []; warns = []; banner = null; sideIn = 0; phase = 0;
    score = 0; lives = MAX_LIVES; combo = 0; maxCombo = 0; caught = 0; elapsed = 0; spawnIn = 30; nextStep = 100;
    x = W / 2; targetX = W / 2;
    mode = 'play';
  };
  g.stats = () => ({ caught, maxCombo });
  g.stop = () => {
    cancelAnimationFrame(raf); ro.disconnect();
    canvas.removeEventListener('pointermove', onMove);
    canvas.removeEventListener('pointerdown', onDown);
    document.removeEventListener('visibilitychange', onVis);
  };
  g.debug = () => ({ mode, score, lives, combo, x, elapsed, warns: warns.length, items: items.map((it) => ({ x: it.x, y: it.y, type: it.type, side: !!it.side, wob: !!it.amp, vx: it.side ? it.vx : 0, vy: it.vy })) });
  return g;
}
