// ミニゲーム「ペゼまるフライト」：タップで羽ばたいて、レポートの山のすき間をくぐる
// 1本くぐるごとに1点。ポイントの計算はデータベース側（1回15pt・ゲーム全体で1日50ptまで）
import { sb, html, mount, icon, showError, refreshPoints } from '../lib.js';

const W = 360, H = 540;
const GROUND = 52;                 // 下の地面の高さ
const BIRD_X = 96, BIRD_R = 21, HIT_R = 14;
const PIPE_W = 62, SPACING = 215;  // 山の太さ・山と山の間隔（ズル対策の上限と合わせてある）
const GRAVITY = 0.42, FLAP = -7.1, MAX_FALL = 10;
const MEDALS = [[50, '💎', 'プラチナ'], [30, '🥇', '金'], [20, '🥈', '銀'], [10, '🥉', '銅']];
const BOOK_COLORS = ['#FF8A8A', '#6AA8FF', '#FFC93C', '#7CD39A', '#B48CFF', '#FF9ECF'];

// ---------- 音 ----------
let actx = null, master = null;
const bufs = {};
const SOUNDS = { flap: 'sounds/tap.mp3', pass: 'sounds/kiran2.mp3', ten: 'sounds/levelup.mp3', hit: 'sounds/gusa.mp3', over: 'sounds/shock.mp3', best: 'sounds/cheer.mp3' };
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
pezeImg.src = 'img/peze-gacha/lean.webp';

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
  const stRes = await sb.rpc('game_status', { p_game: 'flap' });
  const [rkRes, lwRes] = await Promise.all([sb.rpc('game_week_ranking_for', { p_game: 'flap' }), sb.rpc('game_last_week_for', { p_game: 'flap' })]);
  if (version !== renderVersion) return;
  if (stRes.error) throw stRes.error;
  const st = stRes.data || { today: 0, cap: 50, best: 0, week_best: 0 };

  mount(app, html`
    <div class="drop-page flap-page">
      <div class="page-head"><a class="back" href="#/games">${icon('back')}</a><h2>ペゼまるフライト</h2>
        <button class="drop-zoom" type="button" aria-pressed="false">${icon('expand', 16)}<span>大きくする</span></button>
        <button class="drop-sound" type="button" aria-label="音のオン・オフ">${soundOn() ? '🔊' : '🔇'}</button></div>
      <div class="drop-hud flap-hud">
        <div><small>今週のベスト</small><b class="drop-best">${st.week_best ?? 0}</b></div>
        <div><small>自分の最高</small><b class="flap-best-all">${st.best}</b></div>
        <div><small>今日のゲームpt</small><b class="flap-today">${st.today}<span class="flap-cap">/${st.cap}</span></b></div>
      </div>
      <div class="drop-stage">
        <canvas class="drop-canvas" aria-label="ペゼまるフライトのゲーム画面"></canvas>
        <div class="drop-overlay start">
          <div class="drop-panel">
            <div class="drop-title">ペゼまるフライト</div>
            <p>画面をタップすると<b>羽ばたく</b>よ。<br>レポートの山にぶつからないように、すき間をくぐろう！</p>
            <p class="small">1本くぐるごとに1点＝1pt（1回15ptまで）<br>パソコンはスペースキーでも羽ばたけます</p>
            <div class="flap-medals small">${MEDALS.slice().reverse().map(([n, e, l]) => html`<span>${e} ${l} ${n}本</span>`)}</div>
            <button class="btn drop-start" type="button">スタート</button>
          </div>
        </div>
      </div>
      <section class="card drop-ranking">
        <div class="drop-rank-head"><h3>今週のランキング</h3><span class="small muted">月曜にリセット</span></div>
        <div class="drop-rewards"><span>🥇 1位 100pt</span><span>🥈 2位 50pt</span><span>🥉 3位 30pt</span></div>
        <p class="small muted">毎週月曜に、先週の上位3人へポイントが届きます（10本以上のとき）。</p>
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

  let session = null;       // game_start の結果（Promise）
  game = createGame({
    canvas: app.querySelector('.drop-canvas'),
    onFirstFlap: () => {
      session = sb.rpc('game_start', { p_game: 'flap' }).then(({ data, error }) => { if (error) throw error; return data; })
        .catch((e) => { showError(e); return null; });
    },
    onOver: (score) => finish(score),
  });

  const onKey = (e) => {
    if (e.key === 'Escape' && page.classList.contains('big')) { setZoom(false); return; }
    if ((e.code === 'Space' || e.key === 'ArrowUp') && overlay.hidden) { e.preventDefault(); game?.flap(); }
  };
  document.addEventListener('keydown', onKey);
  cleanup = () => { document.removeEventListener('keydown', onKey); document.body.classList.remove('drop-big-open'); };

  const start = () => {
    unlockAudio();
    session = null;
    overlay.hidden = true;
    stage.classList.remove('over');
    game.ready();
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
    await new Promise((r) => setTimeout(r, 500));
    if (version !== renderVersion) return;
    if (res?.new_best) play('best', 1, 0.6);
    if (res) {
      const wb = app.querySelector('.drop-best');
      wb.textContent = Math.max(Number(wb.textContent) || 0, res.score || 0);
      app.querySelector('.flap-best-all').textContent = res.best;
      mount(app.querySelector('.flap-today'), html`${res.today}<span class="flap-cap">/50</span>`);
    }
    const medal = MEDALS.find(([n]) => score >= n);
    overlay.className = 'drop-overlay end';
    mount(overlay, html`
      <div class="drop-panel">
        <div class="drop-title">${res?.new_best ? '自己ベスト更新!!' : 'おしまい'}</div>
        ${medal ? html`<div class="flap-medal">${medal[1]}<small>${medal[2]}メダル</small></div>` : ''}
        <div class="drop-final">${score}<small>本</small></div>
        ${res ? html`
          <div class="drop-earn ${res.points ? '' : 'zero'}">${res.points ? html`${icon('star', 18)} +${res.points}pt` : (res.invalid ? 'このゲームはポイントなし' : (res.today >= 50 ? '今日のポイントは上限です' : '1本くぐると1pt'))}</div>` : (score > 0 ? html`<p class="small muted">ポイントは記録できませんでした</p>` : '')}
        ${!medal ? html`<p class="small muted">10本で🥉銅メダル！</p>` : ''}
        <button class="btn drop-retry" type="button">もう一回</button>
      </div>`);
    overlay.hidden = false;
    overlay.querySelector('.drop-retry').onclick = start;
    try { await refreshPoints(); } catch { /* 表示だけ */ }
    const { data } = await sb.rpc('game_week_ranking_for', { p_game: 'flap' });
    if (version === renderVersion && data) mount(app.querySelector('.drop-rank-list'), rankRows(data));
  };
}

function lastWeekRows(rows) {
  if (!rows?.length) return '';
  return html`<p class="small"><b>先週の結果</b></p><ul>${rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}">${['🥇', '🥈', '🥉'][i]} ${r.nickname}　${r.best}本${r.reward ? html` <span class="drop-lw-pt">+${r.reward}pt</span>` : ''}</li>`)}</ul>`;
}

function rankRows(rows) {
  if (!rows?.length) return html`<li class="muted small">今週はまだ記録がありません。1位になろう！</li>`;
  return rows.map((r, i) => html`<li class="${r.is_me ? 'me' : ''}"><span class="drop-rank-no">${i + 1}</span><span class="drop-rank-name">${r.nickname}</span><b>${r.best}本</b></li>`);
}

// =====================================================================
// ゲーム本体
function createGame({ canvas, onFirstFlap, onOver }) {
  const ctx = canvas.getContext('2d');
  let mode = 'idle';          // idle（開始前の画面）→ ready（タップ待ち）→ play → over
  let y = H / 2 - 40, vy = 0, rot = 0;
  let pipes = [], parts = [], pops = [], clouds = [];
  let dist = 0, nextPipeAt = 0, score = 0, shake = 0, flash = 0, banner = null, t = 0;
  let raf = 0, last = 0, acc = 0;
  const g = {};

  for (let i = 0; i < 5; i++) clouds.push({ x: Math.random() * W, y: 30 + Math.random() * 200, s: 0.6 + Math.random() * 0.8 });

  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    const w = canvas.clientWidth || W;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(w * (H / W) * dpr);
    ctx.setTransform(canvas.width / W, 0, 0, canvas.height / H, 0, 0);
  };
  const ro = new ResizeObserver(resize); ro.observe(canvas); resize();

  const speed = () => Math.min(3.4, 2.5 + score * 0.03);
  const gapSize = () => Math.max(128, 172 - score * 1.4);

  function flap() {
    if (mode === 'ready') { mode = 'play'; onFirstFlap?.(); nextPipeAt = dist + 260; }
    if (mode !== 'play') return;
    vy = FLAP;
    play('flap', 1.15 + Math.random() * 0.15, 0.35);
    for (let i = 0; i < 4; i++) parts.push({ x: BIRD_X - 10, y: y + 6, vx: -1 - Math.random() * 1.5, vy: Math.random() * 1.5, life: 0.7, color: '#fff', size: 2 + Math.random() * 3 });
  }
  g.flap = flap;
  const onDown = (e) => { e.preventDefault(); flap(); };
  canvas.addEventListener('pointerdown', onDown);
  const onVis = () => { last = performance.now(); acc = 0; };
  document.addEventListener('visibilitychange', onVis);

  function burst(x, yy, color, n, sp) {
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, s = sp * (0.4 + Math.random());
      parts.push({ x, y: yy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 1, life: 1, color: Math.random() < 0.3 ? '#fff' : color, size: 2 + Math.random() * 4 });
    }
  }

  function crash() {
    if (mode !== 'play') return;
    mode = 'over';
    shake = 14; flash = 1;
    burst(BIRD_X, y, '#B48CFF', 24, 4);
    play('hit', 1, 0.8);
    setTimeout(() => play('over', 1, 0.6), 250);
    onOver(score);
  }

  function step() {
    t += 1;
    for (const c of clouds) { c.x -= (mode === 'play' ? speed() : 1) * 0.25 * c.s; if (c.x < -80) { c.x = W + 40; c.y = 30 + Math.random() * 200; } }
    if (mode === 'idle' || mode === 'ready') {
      y = H / 2 - 40 + Math.sin(t / 14) * 8; rot = 0;
    } else {
      vy = Math.min(MAX_FALL, vy + GRAVITY);
      y += vy;
      rot = Math.max(-0.45, Math.min(1.2, vy / 9));
      if (y - BIRD_R < 0) { y = BIRD_R; vy = 0; }
      if (mode === 'play') {
        const sp = speed();
        dist += sp;
        for (const p of pipes) p.x -= sp;
        if (dist >= nextPipeAt) {
          const gap = gapSize();
          const minC = 70 + gap / 2, maxC = H - GROUND - 70 - gap / 2;
          const prev = pipes.length ? pipes[pipes.length - 1].c : (minC + maxC) / 2;
          const c = Math.max(minC, Math.min(maxC, prev + (Math.random() - 0.5) * 230));
          pipes.push({ x: W + 10, c, gap, passed: false, seed: Math.floor(Math.random() * 1000) });
          nextPipeAt = dist + SPACING;
        }
        pipes = pipes.filter((p) => p.x > -PIPE_W - 10);
        for (const p of pipes) {
          if (!p.passed && p.x + PIPE_W < BIRD_X - HIT_R) {
            p.passed = true; score++;
            pops.push({ x: BIRD_X + 20, y: y - 20, text: '+1', t: 0 });
            play('pass', 0.9 + Math.min(score, 40) * 0.015, 0.55);
            if (score % 10 === 0) {
              const m = MEDALS.slice().reverse().find(([n]) => n === score);
              banner = { text: m ? `${m[1]} ${m[2]}メダル！ ${score}本` : `${score}本 突破!`, t: 0 };
              play('ten', 1, 0.6); burst(BIRD_X, y, '#FFC93C', 20, 3.5); flash = 0.5;
            }
          }
          // ぶつかったか（円と四角）
          const top = p.c - p.gap / 2, bottom = p.c + p.gap / 2;
          for (const [ry0, ry1] of [[-100, top], [bottom, H - GROUND]]) {
            const cx = Math.max(p.x, Math.min(BIRD_X, p.x + PIPE_W));
            const cy = Math.max(ry0, Math.min(y, ry1));
            if ((BIRD_X - cx) ** 2 + (y - cy) ** 2 < HIT_R * HIT_R) crash();
          }
        }
        if (y + HIT_R > H - GROUND) { y = H - GROUND - HIT_R; crash(); }
      } else if (y + BIRD_R > H - GROUND) { y = H - GROUND - BIRD_R; vy = 0; }
    }
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.12; p.life -= 0.03; }
    parts = parts.filter((p) => p.life > 0);
    for (const p of pops) p.t += 1 / 60;
    pops = pops.filter((p) => p.t < 0.8);
    if (banner) { banner.t += 1 / 60; if (banner.t > 1.5) banner = null; }
    shake *= 0.86; flash = Math.max(0, flash - 0.05);
  }

  function drawPipe(p) {
    const top = p.c - p.gap / 2, bottom = p.c + p.gap / 2;
    const seg = (y0, y1, flip) => {
      // 本・レポートを積んだ山
      const h = 18;
      let i = 0;
      if (flip) {
        for (let yy = y1 - h; yy > y0 - h; yy -= h, i++) book(p.x, yy, h, (p.seed + i) % BOOK_COLORS.length, i);
      } else {
        for (let yy = y0; yy < y1; yy += h, i++) book(p.x, yy, h, (p.seed + i * 7) % BOOK_COLORS.length, i);
      }
    };
    seg(-20, top, true);
    seg(bottom, H - GROUND, false);
    // すき間のふちのレポート（白い紙）
    for (const [yy, up] of [[top, true], [bottom, false]]) {
      ctx.fillStyle = '#fff'; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5;
      rr(p.x - 6, up ? yy - 14 : yy, PIPE_W + 12, 14, 4); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#B9AED2'; ctx.lineWidth = 1.5;
      ctx.beginPath(); ctx.moveTo(p.x + 4, (up ? yy - 7 : yy + 7)); ctx.lineTo(p.x + PIPE_W - 4, (up ? yy - 7 : yy + 7)); ctx.stroke();
    }
  }
  function book(x, yy, h, ci, i) {
    const inset = (i % 3) * 3 - 3;
    ctx.fillStyle = BOOK_COLORS[ci]; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2;
    rr(x + inset, yy, PIPE_W - Math.abs(inset), h, 3); ctx.fill(); ctx.stroke();
    ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(x + inset + 8, yy + 5, PIPE_W * 0.45, 3);
  }
  function rr(x, yy, w, h, r) {
    ctx.beginPath(); ctx.moveTo(x + r, yy); ctx.arcTo(x + w, yy, x + w, yy + h, r); ctx.arcTo(x + w, yy + h, x, yy + h, r);
    ctx.arcTo(x, yy + h, x, yy, r); ctx.arcTo(x, yy, x + w, yy, r); ctx.closePath();
  }

  function draw() {
    ctx.save();
    if (shake > 0.3) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    const sky = ctx.createLinearGradient(0, 0, 0, H);
    sky.addColorStop(0, '#CFE6FF'); sky.addColorStop(0.7, '#F6EEFF'); sky.addColorStop(1, '#FFF4E6');
    ctx.fillStyle = sky; ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.fillStyle = 'rgba(255,255,255,.9)';
    for (const c of clouds) { ctx.beginPath(); ctx.ellipse(c.x, c.y, 34 * c.s, 14 * c.s, 0, 0, Math.PI * 2); ctx.ellipse(c.x + 20 * c.s, c.y - 8 * c.s, 22 * c.s, 13 * c.s, 0, 0, Math.PI * 2); ctx.fill(); }
    for (const p of pipes) drawPipe(p);
    // 地面
    ctx.fillStyle = '#B8E38B'; ctx.fillRect(-20, H - GROUND, W + 40, GROUND + 20);
    ctx.fillStyle = '#8CCB5E';
    const off = (dist % 24);
    for (let x = -off; x < W + 24; x += 24) ctx.fillRect(x, H - GROUND, 12, 6);
    ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(-20, H - GROUND); ctx.lineTo(W + 20, H - GROUND); ctx.stroke();
    // ペゼまる
    ctx.save();
    ctx.translate(BIRD_X, y); ctx.rotate(rot);
    ctx.beginPath(); ctx.arc(0, 0, BIRD_R + 3, 0, Math.PI * 2); ctx.fillStyle = '#fff'; ctx.fill();
    ctx.lineWidth = 2.5; ctx.strokeStyle = '#3B2B57'; ctx.stroke();
    ctx.save(); ctx.beginPath(); ctx.arc(0, 0, BIRD_R, 0, Math.PI * 2); ctx.clip();
    if (pezeImg.complete && pezeImg.naturalWidth) {
      const s = (BIRD_R * 2.3) / Math.max(pezeImg.naturalWidth, pezeImg.naturalHeight);
      ctx.drawImage(pezeImg, -pezeImg.naturalWidth * s / 2, -pezeImg.naturalHeight * s / 2 + 2, pezeImg.naturalWidth * s, pezeImg.naturalHeight * s);
    } else { ctx.fillStyle = '#E9DDFF'; ctx.fill(); }
    ctx.restore();
    // 羽（羽ばたくと上がる）
    const wing = mode === 'play' ? (vy < 0 ? -0.9 : 0.3) : Math.sin(t / 6) * 0.6;
    ctx.save(); ctx.translate(-BIRD_R + 2, 2); ctx.rotate(wing);
    ctx.fillStyle = '#C9B3FF'; ctx.strokeStyle = '#3B2B57'; ctx.lineWidth = 2;
    ctx.beginPath(); ctx.ellipse(-6, 0, 10, 6, 0, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.restore();
    ctx.restore();
    // 粒・+1
    for (const p of parts) { ctx.globalAlpha = Math.max(0, p.life); ctx.fillStyle = p.color; ctx.beginPath(); ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); ctx.fill(); }
    ctx.globalAlpha = 1;
    for (const p of pops) {
      ctx.save(); ctx.globalAlpha = 1 - p.t / 0.8; ctx.font = '900 18px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 4; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#5B3A9E';
      ctx.strokeText(p.text, p.x, p.y - p.t * 30); ctx.fillText(p.text, p.x, p.y - p.t * 30); ctx.restore();
    }
    // 大きな点数
    if (mode === 'play' || mode === 'over') {
      ctx.save(); ctx.font = '900 54px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 8; ctx.strokeStyle = '#3B2B57'; ctx.fillStyle = '#fff';
      ctx.strokeText(String(score), W / 2, 78); ctx.fillText(String(score), W / 2, 78); ctx.restore();
    }
    if (mode === 'ready') {
      ctx.save(); ctx.font = '900 22px system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.lineWidth = 6; ctx.strokeStyle = '#fff'; ctx.fillStyle = '#5B3A9E';
      const yy = H / 2 + 40 + Math.sin(t / 10) * 4;
      ctx.strokeText('タップで羽ばたく！', W / 2, yy); ctx.fillText('タップで羽ばたく！', W / 2, yy); ctx.restore();
    }
    if (banner) {
      const k = banner.t, s = k < 0.2 ? 0.6 + k * 2 : 1;
      ctx.save(); ctx.globalAlpha = k > 1.2 ? Math.max(0, 1 - (k - 1.2) / 0.3) : 1;
      ctx.translate(W / 2, H * 0.32); ctx.scale(s, s);
      ctx.fillStyle = 'rgba(40,20,70,.82)'; rr(-130, -24, 260, 48, 24); ctx.fill();
      ctx.font = '900 21px system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillStyle = '#FFE27A';
      ctx.fillText(banner.text, 0, 1); ctx.restore();
    }
    if (flash > 0) { ctx.fillStyle = `rgba(255,255,255,${flash * 0.7})`; ctx.fillRect(-20, -20, W + 40, H + 40); }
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

  g.ready = () => {
    pipes = []; parts = []; pops = []; banner = null;
    score = 0; dist = 0; vy = 0; y = H / 2 - 40; flash = 0;
    mode = 'ready';
  };
  g.stop = () => {
    cancelAnimationFrame(raf); ro.disconnect();
    canvas.removeEventListener('pointerdown', onDown);
    document.removeEventListener('visibilitychange', onVis);
  };
  g.debug = () => ({ mode, score, y, vy, pipes: pipes.map((p) => ({ x: p.x, c: p.c, gap: p.gap })) });
  return g;
}
