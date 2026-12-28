// ガチャ演出「卵ころがし」：ペゼまるが卵を産む → キャンパスをころがる → レアなほど遠くまで行く → 止まった所で割れる
//   卵の色：白(N) → 20mで青(R) → 45mで金(SR) → 90mで虹(SSR)。色はその卵のレア度までしか変わらない
//   10連は卵を10個産み、いちばん遠くまで行く卵をカメラが追いかける
//   すべてオリジナルの絵（キャンパスはそれっぽい建物。実在の建物・ロゴは描かない）
import { fxSoundOn, fxSample, fxStop } from './gacha-fx.js';

const RANK = { N: 0, R: 1, SR: 2, SSR: 3 };
const M = 20;                                   // 1m = 20（ワールドの長さ）
const GROUND = 470;                             // 道の高さ
const START_X = 380;                            // 0m の位置（階段を下りきった所）
const ZONES = [null, 20, 45, 90];               // 色が変わる距離（m）
const ES = 1.4;                                 // 卵の大きさ
const EGG_Y = GROUND - 25 * ES;                 // ころがっているときの卵の中心の高さ
const EGG = [
  { name: '白', fill: '#FFFDF4', edge: '#CDBB98', glow: null },
  { name: '青', fill: '#7EC8FF', edge: '#2A73C4', glow: 'rgba(90,170,255,.8)' },
  { name: '金', fill: '#FFD84D', edge: '#B97C00', glow: 'rgba(255,200,40,.95)' },
  { name: '虹', fill: null, edge: '#ffffff', glow: 'rgba(255,255,255,1)' },
];
const OPEN_TEXT = { N: 'N', R: 'R', SR: 'SR!', SSR: 'SSR!!' };
const OPEN_SUB = { N: 'ふつうのキャラ', R: '個性派キャラ', SR: '珍しいキャラ！', SSR: '目玉のペゼまる!!' };

const rnd = (a, b) => a + Math.random() * (b - a);
const pezeImg = new Image();
pezeImg.src = 'img/peze-gacha/relax.webp';
const pezeYay = new Image();
pezeYay.src = 'img/peze-gacha/peace.webp';

// ---------- キャンパスの景色（決まった並び。毎回同じ） ----------
function seeded(seed) { let s = seed; return () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; }; }
const MID = [];   // 手前の校舎（ゆっくり流れる）
const FAR = [];   // 遠くの校舎
{
  const r = seeded(7);
  const kinds = ['hall', 'tree', 'modern', 'tree', 'library', 'cafe', 'tree', 'gym', 'modern', 'tree', 'hall2', 'tree', 'library', 'modern', 'tree', 'cafe', 'gym', 'tree', 'modern', 'library'];
  let x = -60;
  for (let i = 0; i < 60; i++) {
    const kind = kinds[i % kinds.length];
    const w = kind === 'tree' ? 60 + r() * 40 : 170 + r() * 110;
    const h = kind === 'tree' ? 90 + r() * 40 : kind === 'hall' || kind === 'hall2' ? 230 : 150 + r() * 90;
    MID.push({ x, w, h, kind, tone: r() });
    x += w + 16 + r() * 30;
  }
  x = -100;
  for (let i = 0; i < 90; i++) { const w = 90 + r() * 150; FAR.push({ x, w, h: 120 + r() * 170 }); x += w + r() * 20; }
}

export function playEggFx(rarities) {
  const list = (rarities?.length ? rarities : ['N']).map((r) => (r in RANK ? r : 'N'));
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const el = document.createElement('div');
  el.className = 'gfx egx';
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'ガチャの演出');
  el.innerHTML = `
    <canvas class="egx-canvas"></canvas>
    <div class="egx-frame" aria-hidden="true"></div>
    <div class="egx-cut" aria-hidden="true"><div class="egx-cut-band"><img src="img/peze-gacha/peace.webp" alt=""><div class="egx-cut-text"></div></div></div>
    <div class="egx-meter" aria-hidden="true"><b>0.0</b><small>m</small></div>
    <div class="egx-say" aria-live="polite"></div>
    <div class="egx-open" aria-hidden="true"><div class="egx-open-text"></div><div class="egx-open-sub"></div></div>
    <div class="egx-legend" aria-hidden="true">
      <div class="egx-legend-title">卵の色でレア度がわかる！</div>
      <div class="egx-legend-row">
        <span class="lg on"><i class="e0"></i>白<small>N</small></span><b>›</b>
        <span class="lg"><i class="e1"></i>青<small>20m〜 R</small></span><b>›</b>
        <span class="lg"><i class="e2"></i>金<small>45m〜 SR</small></span><b>›</b>
        <span class="lg"><i class="e3"></i>虹<small>90m〜 SSR</small></span>
      </div>
    </div>
    <div class="gfx-ui">
      <button class="gfx-sound" type="button"></button>
      <button class="gfx-skip" type="button">スキップ ≫</button>
    </div>`;
  document.body.appendChild(el);
  requestAnimationFrame(() => el.classList.add('in'));
  const $ = (s) => el.querySelector(s);
  const canvas = $('.egx-canvas');
  const ctx = canvas.getContext('2d');
  const meter = $('.egx-meter b');
  const sayEl = $('.egx-say');

  const setSoundLabel = () => { $('.gfx-sound').textContent = fxSoundOn() ? '🔊 音あり' : '🔇 音なし'; };
  setSoundLabel();
  $('.gfx-sound').onclick = (e) => {
    e.stopPropagation();
    try { localStorage.setItem('gacha_sound', fxSoundOn() ? '0' : '1'); } catch { /* 保存できない */ }
    setSoundLabel(); if (!fxSoundOn()) fxStop();
  };
  const snd = (k, v = 0.8) => { if (fxSoundOn()) fxSample(k, v); };
  const say = (text, kind = '') => {
    sayEl.textContent = text; sayEl.className = `egx-say ${kind}`;
    void sayEl.offsetWidth; sayEl.classList.add('on');
  };

  // ---------- 画面の大きさ ----------
  let W = 0, Hh = 0, scale = 1, offY = 0, viewW = 600;
  const resize = () => {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = el.clientWidth; Hh = el.clientHeight;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(Hh * dpr);
    // スマホの縦画面でも卵が小さくなりすぎないように、横は400ぶんだけ見せる
    scale = Math.min(Hh / 560, W / 400) * dpr;
    offY = canvas.height * (W < Hh ? 0.62 : 0.7) - GROUND * scale;
    viewW = canvas.width / scale;
  };
  resize();
  window.addEventListener('resize', resize);

  // ---------- 卵をつくる ----------
  const best = list.reduce((b, r) => (RANK[r] > RANK[b] ? r : b), 'N');
  const targetM = (rank) => [rnd(9, 16), rnd(26, 38), rnd(55, 72), rnd(108, 126)][rank];
  const eggs = list.map((r, i) => ({
    rank: RANK[r], lv: 0, x: 150, y: 330, vx: 0, vy: 0, rot: 0, state: 'wait', i,
    target: START_X + targetM(RANK[r]) * M, segs: [], seg: null, t: 0, pause: 0, hop: 0, hopV: 0, trail: [],
  }));
  // いちばん遠くまで行く卵（カメラが追いかける・最後に割れる）
  const lead = eggs.reduce((b, e) => (e.target > b.target ? e : b), eggs[0]);
  if (eggs.length > 1) { const r = lead.rank; if (r < RANK[best]) lead.rank = RANK[best]; }
  // ころがり方の予定（止まりそうで止まらない「まだ転がる!!」）
  const plan = (e, main) => {
    const total = e.target;
    const T = [2.0, 2.8, 3.6, 4.4][e.rank] * (reduced ? 0.7 : 1);
    if (main && !reduced) {
      if (e.rank === 3) {
        const fake = START_X + rnd(72, 84) * M;                       // 金のまま止まりそう…
        return [{ to: fake, T: T * 0.75, pause: 1.3, text: 'とまる…？' }, { to: total, T: 2.6, boost: true }];
      }
      if (e.rank === 2 && Math.random() < 0.6) {
        const fake = START_X + rnd(34, 41) * M;
        return [{ to: fake, T: T * 0.75, pause: 1.0, text: 'とまる…？' }, { to: total, T: 2.0, boost: true }];
      }
      if (e.rank === 1 && Math.random() < 0.35) {
        const fake = START_X + rnd(14, 18) * M;
        return [{ to: fake, T: T * 0.7, pause: 0.8, text: 'あれ…？' }, { to: total, T: 1.6, boost: true }];
      }
    }
    return [{ to: total, T }];
  };
  eggs.forEach((e) => { e.segs = plan(e, e === lead); });

  // ---------- 演出の進み ----------
  let phase = 'strain', pt = 0, camX = 0, shake = 0, flash = 0, flashColor = '#fff', aura = 0, laid = 0, done = false, raf = 0;
  let squash = 0, pezeX = 105, open = 0, parts = [], beams = 0;
  let slow = 0, dark = 0, skyLv = 0, hinted = false, bird = null, podium = null;
  const showOpen = () => {
    $('.egx-open').className = `egx-open op-${best}`;
    $('.egx-open-text').textContent = OPEN_TEXT[best];
    $('.egx-open-sub').textContent = eggs.length > 1 ? `10連の中でいちばん：${OPEN_SUB[best]}` : OPEN_SUB[best];
    $('.egx-open').classList.add('on');
    sayEl.classList.remove('on');
  };
  // 画面のまん中を帯が横切る（レアの確定など）。そのあいだはスローモーション
  const cutEl = $('.egx-cut');
  const cutin = (text, cls) => {
    cutEl.className = `egx-cut ${cls}`; $('.egx-cut-text').textContent = text;
    void cutEl.offsetWidth; cutEl.classList.add('on');
    if (!reduced) slow = 70;
  };
  const frameEl = $('.egx-frame');
  const auraLv = (() => {                                            // 力むときのオーラ（たまに先にヒント）
    const r = RANK[best];
    if (reduced) return 0;
    if (r === 3) return Math.random() < 0.6 ? 3 : 2;
    if (r === 2) return Math.random() < 0.5 ? 2 : Math.random() < 0.5 ? 1 : 0;
    if (r === 1) return Math.random() < 0.3 ? 1 : 0;
    return 0;
  })();
  const strainTime = (eggs.length > 1 ? 1.4 : 1.1) + auraLv * 0.35 + (auraLv >= 2 ? 1.1 : 0);
  say(eggs.length > 1 ? 'うーん…いっぱい出そう…' : 'うーん…');
  snd(auraLv >= 2 ? 'heartbeat' : 'nyu', 0.6);

  function startRoll(e) {
    e.state = 'ramp'; e.t = 0;
    e.x = pezeX + 30; e.y = 300; e.vy = -2; e.vx = 1.2;
  }
  function nextSeg(e) {
    const s = e.segs.shift();
    if (!s) { e.state = 'stop'; e.vx = 0; return; }
    e.seg = s; e.state = 'roll';
    const frames = s.T * 60, dist = Math.max(1, s.to - e.x);
    e.vx = 2 * dist / frames; e.acc = e.vx / frames;
    if (s.boost) {
      shake = 14; flash = 0.6; flashColor = '#fff'; e.hopV = -9; snd('taiko', 0.9); snd('pyun', 0.7);
      if (e === lead) say('まだ転がる!!', 'big');
    }
  }
  function burst(x, y, color, n, spd) {
    for (let k = 0; k < n; k++) {
      const a = Math.random() * Math.PI * 2, v = spd * (0.3 + Math.random());
      parts.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 2, life: 1, color: color || `hsl(${Math.random() * 360},90%,65%)`, size: 3 + Math.random() * 5 });
    }
  }
  function levelUp(e, lv) {
    e.lv = lv;
    if (e !== lead) return;
    el.querySelectorAll('.egx-legend .lg').forEach((n, k) => n.classList.toggle('on', k <= lv));
    flash = 0.7; flashColor = lv === 3 ? '#fff' : EGG[lv].fill; shake = lv * 4;
    burst(e.x, e.y - 10, lv === 3 ? null : EGG[lv].fill, 16 + lv * 8, 5);
    if (lv === 1) { snd('kiran1', 0.7); say('青い卵に！ R以上確定', 'blue'); }
    if (lv === 2) { snd('shakin', 0.9); snd('baan', 0.6); cutin('金の卵!! SR以上確定', 'c2'); sayEl.classList.remove('on'); }
    if (lv === 3) { snd('levelup', 0.9); snd('kiran2', 0.8); snd('cheer', 0.5); cutin('虹の卵!!! SSR確定', 'c3'); sayEl.classList.remove('on'); }
    frameEl.className = `egx-frame f${lv}`;
  }

  function step() {
    const dt = 1 / 60;
    pt += dt;
    if (phase === 'strain') {
      squash = Math.sin(pt * 30) * 0.03 + Math.min(1, pt / strainTime) * 0.12;
      aura = auraLv ? Math.min(1, pt / strainTime) : 0;
      // SR・SSRのときの予告：暗くなって、オーラの帯が出る
      if (!hinted && auraLv >= 2 && pt > strainTime * 0.45) {
        hinted = true; dark = 1; shake = 10;
        snd('pokyun', 0.9); if (auraLv === 3) snd('freeze', 0.7);
        cutin(auraLv === 3 ? '虹のオーラ!!!' : '金のオーラ…!?', auraLv === 3 ? 'c3' : 'c2');
        say('');
      }
      if (pt >= strainTime) { phase = 'lay'; pt = 0; }
    } else if (phase === 'lay') {
      // 卵をポンッと産む（10連は続けて）
      const gap = reduced ? 0.12 : 0.2;
      while (laid < eggs.length && pt >= laid * gap) {
        startRoll(eggs[laid]); laid++;
        squash = -0.12; snd('pyun', 0.55);
        if (laid === 1) say('ポンッ！', 'pop');
      }
      if (laid >= eggs.length) { phase = 'roll'; pt = 0; }
    }
    if (phase !== 'strain') { squash *= 0.85; dark = Math.max(0, dark - 0.03); }

    for (const e of eggs) {
      if (e.state === 'ramp') {
        // 階段の上から落ちて、坂をすべり下りる
        e.vy += 0.5; e.x += e.vx; e.y += e.vy;
        const rampY = rampAt(e.x) - 25 * ES;
        if (e.y >= rampY) { e.y = rampY; e.vy = -e.vy * 0.25; e.vx += 0.35; }
        e.rot += e.vx / 22;
        if (e.x >= START_X - 10) { e.x = START_X - 10; e.y = EGG_Y; nextSeg(e); }
      } else if (e.state === 'roll') {
        e.x += e.vx; e.vx = Math.max(0, e.vx - e.acc);
        e.rot += e.vx / 22;
        if (e.vx <= 0 || e.x >= e.seg.to) {
          e.x = Math.min(e.x, e.seg.to);
          if (e.seg.pause) { e.state = 'pause'; e.pause = e.seg.pause; if (e === lead) { say(e.seg.text); snd('heartbeat', 0.8); } }
          else nextSeg(e);
        }
        // 段差でちょっとはねる
        if (e.vx > 3 && Math.random() < 0.012 && e.hop === 0) e.hopV = -e.vx * 0.5;
        for (let lv = 1; lv <= 3; lv++) {
          if (e.lv < lv && e.rank >= lv && e.x >= START_X + ZONES[lv] * M) levelUp(e, lv);
        }
        if (e === lead && e.lv >= 2 && Math.random() < 0.5) e.trail.push({ x: e.x - 10, y: e.y + rnd(-8, 8), life: 1 });
      } else if (e.state === 'pause') {
        e.rot = Math.sin(pt * 18) * 0.15 * Math.min(1, e.pause);       // ぐらぐら
        e.pause -= dt;
        if (e.pause <= 0) nextSeg(e);
      }
      if (e.hopV || e.hop) { e.hop += e.hopV; e.hopV += 0.6; if (e.hop >= 0) { e.hop = 0; e.hopV = 0; } }
      for (const t of e.trail) t.life -= 0.03;
      e.trail = e.trail.filter((t) => t.life > 0);
    }
    if (phase === 'roll' && lead.state === 'stop') { phase = 'wobble'; pt = 0; snd('tenten', 0.5); say('…'); }
    if (phase === 'wobble') {
      lead.rot = Math.sin(pt * 22) * 0.18;
      if (pt > (reduced ? 0.4 : 0.9)) { phase = 'crack'; pt = 0; snd('bishi', 0.9); }
    }
    if (phase === 'crack') {
      lead.rot = Math.sin(pt * 40) * 0.08;
      if (pt > (reduced ? 0.3 : 0.7)) {
        phase = 'open'; pt = 0; open = 0;
        const r = RANK[best];
        flash = 1; flashColor = r === 3 ? '#fff' : EGG[Math.max(lead.lv, 0)].fill; shake = 6 + r * 6;
        burst(lead.x, lead.y - 10, r === 3 ? null : EGG[lead.lv].fill, 30 + r * 30, 6 + r * 2);
        if (r === 3) { snd('fanfare', 0.9); setTimeout(() => snd('cheer', 0.6), 400); }
        else if (r === 2) snd('donpafu', 0.8);
        else if (r === 1) snd('chirin', 0.7);
        else snd('nyu', 0.6);
        if (r === 3 && !reduced) say('…!? 鳥が飛んできた！', 'big');    // SSRは鳥が卵をてっぺんへ運んでから大当たり表示
        else showOpen();
      }
    }
    if (phase === 'open') {
      open = Math.min(1, open + dt * 2.2); beams += dt;
      if (RANK[best] >= 2 && Math.random() < 0.4) burst(lead.x + rnd(-200, 200), lead.y - rnd(100, 300), RANK[best] === 3 ? null : '#FFE27A', 2, 2);
      if (RANK[best] === 3 && !reduced && pt > 1.2) {
        phase = 'bird'; pt = 0;
        const topY = -offY / scale;
        bird = { x: camX + viewW + 90, y: topY + 60, flap: 0, holding: false };
        podium = { x: camX + viewW / 2, y: topY + 175, show: 0 };
        snd('pyun', 0.8);
        $('.egx-meter').classList.add('hide');
      } else if (pt > (RANK[best] >= 2 ? 2.4 : 1.5)) { phase = 'end'; finish(); }
    }
    if (phase === 'bird') {
      // 鳥が飛んできて、卵をつかみ、画面のいちばん上の台に置く
      bird.flap += dt * 18;
      const ease = (k) => 1 - (1 - k) ** 3;
      const ex = lead.x, ey = EGG_Y;
      if (pt < 1.1) {                                   // 卵のところへ
        const k = ease(pt / 1.1);
        bird.x = bird.x0 ?? (bird.x0 = bird.x); bird.y0 ??= bird.y;
        bird.x = bird.x0 + (ex + 6 - bird.x0) * k; bird.y = bird.y0 + (ey - 62 - bird.y0) * k - Math.sin(k * Math.PI) * 60;
      } else if (pt < 1.45) {                           // つかむ
        if (!bird.holding) { bird.holding = true; snd('tap', 0.8); shake = 4; bird.sx = bird.x; bird.sy = bird.y; }
        bird.y = bird.sy - Math.sin((pt - 1.1) / 0.35 * Math.PI) * 6;
      } else if (pt < 2.9) {                            // 上へ運ぶ
        if (!podium.show) { podium.show = 0.01; snd('levelup', 0.7); }
        const k = ease((pt - 1.45) / 1.45);
        bird.x = bird.sx + (podium.x + 6 - bird.sx) * k; bird.y = bird.sy + (podium.y - 62 - bird.sy) * k;
      } else if (!bird.placed) {                        // てっぺんに置く！
        bird.placed = true; bird.holding = false; bird.lx = bird.x; bird.ly = bird.y; bird.t0 = pt;
        lead.x = podium.x; lead.y = podium.y - 25 * ES;
        flash = 1; flashColor = '#fff'; shake = 16; snd('fanfare', 0.9); setTimeout(() => snd('cheer', 0.7), 350);
        burst(podium.x, podium.y - 30, null, 90, 9);
        showOpen();
      } else {                                          // 鳥は飛んでいく
        const k = (pt - bird.t0) / 1.4;
        bird.x = bird.lx - k * viewW * 0.8; bird.y = bird.ly - k * 160;
        if (Math.random() < 0.5) burst(podium.x + rnd(-60, 60), podium.y - rnd(20, 120), null, 2, 2);
        if (pt - bird.t0 > 2.6) { phase = 'end'; finish(); }
      }
      if (bird.holding) { lead.x = bird.x - 6; lead.y = bird.y + 58; lead.rot = Math.sin(pt * 6) * 0.1; }
      if (podium.show) podium.show = Math.min(1, podium.show + dt * 2.5);
    }
    // カメラ：いちばん遠くまで行く卵を追う
    const want = phase === 'bird' ? camX : phase === 'strain' || (phase === 'lay' && laid < 2) ? 0 : Math.max(0, lead.x - viewW * 0.42);
    camX += (want - camX) * 0.12;
    for (const p of parts) { p.x += p.vx; p.y += p.vy; p.vy += 0.18; p.life -= 0.018; }
    parts = parts.filter((p) => p.life > 0);
    shake *= 0.88; flash = Math.max(0, flash - 0.04);
    if (phase !== 'bird') meter.textContent = Math.max(0, (lead.x - START_X) / M).toFixed(1);
  }

  // 階段（坂）の高さ
  function rampAt(x) {
    if (x < 175) return 340;
    if (x > START_X) return GROUND;
    return 340 + (x - 175) / (START_X - 175) * (GROUND - 340);
  }

  // ---------- 描く ----------
  function drawEgg(e) {
    const lv = e.lv;
    ctx.save();
    ctx.translate(e.x, e.y + e.hop);
    if (e === lead && phase === 'open') {
      // 割れて光の柱
      const r = RANK[best];
      const col = r === 3 ? `hsl(${(beams * 200) % 360},95%,70%)` : EGG[lead.lv].fill;
      ctx.globalAlpha = 0.55 * open; ctx.fillStyle = col;
      ctx.beginPath(); ctx.moveTo(-30 - open * 40, 0); ctx.lineTo(30 + open * 40, 0); ctx.lineTo(90 + open * 200, -900); ctx.lineTo(-90 - open * 200, -900); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = 1;
    }
    if (EGG[lv].glow && e === lead) { ctx.shadowColor = EGG[lv].glow; ctx.shadowBlur = 24 + Math.sin(pt * 8) * 8; }
    ctx.scale(ES, ES);
    ctx.rotate(e.rot);
    const sq = e.hop < -2 ? 0.94 : 1;
    ctx.scale(1 / sq, sq);
    const opened = e === lead && (phase === 'open' || phase === 'bird' || (phase === 'end' && open > 0));
    const top = opened ? -open * (phase === 'open' ? 60 : 16) : 0;
    // 卵の形
    const egg = (cut) => {
      ctx.beginPath();
      ctx.moveTo(0, -27);
      ctx.bezierCurveTo(16, -27, 21, -6, 21, 6);
      ctx.bezierCurveTo(21, 19, 12, 25, 0, 25);
      ctx.bezierCurveTo(-12, 25, -21, 19, -21, 6);
      ctx.bezierCurveTo(-21, -6, -16, -27, 0, -27);
      ctx.closePath();
      if (cut) ctx.clip();
    };
    let fill;
    if (lv === 3) {
      fill = ctx.createConicGradient ? ctx.createConicGradient(pt * 3, 0, 0) : ctx.createLinearGradient(-20, 0, 20, 0);
      ['#ff5c8a', '#ffb238', '#ffe14d', '#3cb371', '#3d8bfd', '#9b7bea', '#ff5c8a'].forEach((c, k) => fill.addColorStop(k / 6, c));
    } else fill = EGG[lv].fill;
    const drawHalf = (lower) => {
      ctx.save();
      egg(true);
      ctx.beginPath();
      if (lower) { ctx.rect(-30, -2, 60, 40); } else { ctx.rect(-30, -40, 60, 38); }
      ctx.clip();
      if (!lower) ctx.translate(0, top);
      egg(false); ctx.fillStyle = fill; ctx.fill();
      // 水玉もよう・つや
      ctx.fillStyle = 'rgba(255,255,255,.55)';
      ctx.beginPath(); ctx.ellipse(-8, -12, 5, 9, -0.4, 0, Math.PI * 2); ctx.fill();
      if (lv === 0) { ctx.fillStyle = 'rgba(200,170,120,.25)'; [[8, 4], [-6, 12], [10, -10]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(a, b, 3, 0, Math.PI * 2); ctx.fill(); }); }
      ctx.restore();
    };
    ctx.shadowBlur = 0;
    if (opened) { drawHalf(true); drawHalf(false); }
    else {
      egg(false); ctx.fillStyle = fill; ctx.fill();
      ctx.save(); egg(true);
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.beginPath(); ctx.ellipse(-8, -12, 5, 9, -0.4, 0, Math.PI * 2); ctx.fill();
      if (lv === 0) { ctx.fillStyle = 'rgba(200,170,120,.25)'; [[8, 4], [-6, 12], [10, -10]].forEach(([a, b]) => { ctx.beginPath(); ctx.arc(a, b, 3, 0, Math.PI * 2); ctx.fill(); }); }
      ctx.restore();
      ctx.lineWidth = 2.5; ctx.strokeStyle = lv === 3 ? '#fff' : EGG[lv].edge; egg(false); ctx.stroke();
      if (e === lead && (phase === 'crack' || phase === 'wobble')) {
        ctx.strokeStyle = '#4a3a2a'; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.moveTo(-21, 0); ctx.lineTo(-12, -5); ctx.lineTo(-5, 3); ctx.lineTo(3, -6); ctx.lineTo(10, 2); ctx.lineTo(21, -3);
        if (phase === 'crack') ctx.stroke();
      }
    }
    ctx.restore();
  }

  // てっぺんの台（雲の上の金の台と王冠）
  function drawPodium() {
    const c = ctx, k = podium.show;
    c.save(); c.translate(podium.x, podium.y); c.scale(k, k);
    c.globalAlpha = 0.5; c.fillStyle = '#FFF6C2';
    c.beginPath(); for (let a = 0; a < 12; a++) { const r = a % 2 ? 60 : 150, ang = a / 12 * Math.PI * 2 + pt; c.lineTo(Math.cos(ang) * r, Math.sin(ang) * r - 20); } c.closePath(); c.fill();
    c.globalAlpha = 1;
    c.fillStyle = '#fff';
    [[-46, 18, 22], [-20, 22, 26], [12, 22, 26], [42, 18, 22]].forEach(([x, y, r]) => { c.beginPath(); c.arc(x, y, r, 0, Math.PI * 2); c.fill(); });
    const g = c.createLinearGradient(0, -6, 0, 20); g.addColorStop(0, '#FFE680'); g.addColorStop(1, '#D18A00');
    c.fillStyle = g; c.strokeStyle = '#3B2B57'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(-40, 0); c.lineTo(40, 0); c.lineTo(32, 18); c.lineTo(-32, 18); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#3B2B57'; c.font = '900 11px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillText('てっぺん', 0, 9);
    c.restore();
  }

  // 鳥（まるい白い鳥。オリジナル）
  function drawBird() {
    const c = ctx, f = Math.sin(bird.flap);
    const facing = 1;   // くちばしは左向き（右から飛んできて、左へ去る）
    c.save(); c.translate(bird.x, bird.y); c.scale(facing * 1.3, 1.3);
    // 足（つかんでいるときは下にのびる）
    c.strokeStyle = '#F08A24'; c.lineWidth = 3; c.lineCap = 'round';
    const leg = bird.holding ? 22 : 10;
    c.beginPath(); c.moveTo(-5, 14); c.lineTo(-6, 14 + leg); c.moveTo(5, 14); c.lineTo(6, 14 + leg); c.stroke();
    // うしろの羽
    c.fillStyle = '#DCE6F5'; c.strokeStyle = '#3B2B57'; c.lineWidth = 2.5;
    c.beginPath(); c.ellipse(10, -6, 24, 10, -0.6 - f * 0.7, 0, Math.PI * 2); c.fill(); c.stroke();
    // からだ
    c.fillStyle = '#fff';
    c.beginPath(); c.ellipse(0, 0, 22, 18, 0, 0, Math.PI * 2); c.fill(); c.stroke();
    // しっぽ
    c.beginPath(); c.moveTo(20, -2); c.lineTo(34, -10); c.lineTo(30, 4); c.closePath(); c.fill(); c.stroke();
    // くちばし・目・ほっぺ
    c.fillStyle = '#FFB23F'; c.beginPath(); c.moveTo(-21, -2); c.lineTo(-32, 2); c.lineTo(-21, 7); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#3B2B57'; c.beginPath(); c.arc(-10, -5, 3, 0, Math.PI * 2); c.fill();
    c.fillStyle = 'rgba(255,140,170,.7)'; c.beginPath(); c.arc(-8, 5, 4, 0, Math.PI * 2); c.fill();
    // 前の羽
    c.fillStyle = '#EAF1FB';
    c.beginPath(); c.ellipse(4, -10, 22, 9, -0.9 - f * 0.9, 0, Math.PI * 2); c.fill(); c.stroke();
    // 王冠
    c.fillStyle = '#FFD84D'; c.beginPath(); c.moveTo(-10, -16); c.lineTo(-8, -26); c.lineTo(-3, -19); c.lineTo(1, -28); c.lineTo(4, -19); c.lineTo(9, -25); c.lineTo(8, -16); c.closePath(); c.fill(); c.stroke();
    c.restore();
  }

  function drawBuilding(b, baseY) {
    const { x, w, h, kind, tone } = b;
    const y = baseY - h;
    if (kind === 'tree') {
      ctx.fillStyle = '#8B6B4A'; ctx.fillRect(x + w / 2 - 5, baseY - 40, 10, 40);
      ctx.fillStyle = tone > 0.5 ? '#6CC07A' : '#58B06C';
      ctx.beginPath(); ctx.arc(x + w / 2, baseY - 60, w * 0.45, 0, Math.PI * 2); ctx.arc(x + w / 2 - 18, baseY - 45, w * 0.3, 0, Math.PI * 2); ctx.arc(x + w / 2 + 18, baseY - 45, w * 0.3, 0, Math.PI * 2); ctx.fill();
      return;
    }
    const wall = { hall: '#E9D7C3', hall2: '#E9D7C3', modern: '#DCE7F2', library: '#EFE6D6', cafe: '#F6E2CF', gym: '#E3DDF0' }[kind];
    ctx.fillStyle = wall; ctx.strokeStyle = 'rgba(80,60,110,.35)'; ctx.lineWidth = 2;
    if (kind === 'gym') {
      ctx.beginPath(); ctx.moveTo(x, baseY); ctx.lineTo(x, y + 40); ctx.quadraticCurveTo(x + w / 2, y - 20, x + w, y + 40); ctx.lineTo(x + w, baseY); ctx.closePath(); ctx.fill(); ctx.stroke();
    } else { ctx.fillRect(x, y, w, h); ctx.strokeRect(x, y, w, h); }
    if (kind === 'hall' || kind === 'hall2') {
      // 時計台
      const tx = x + w / 2 - 22;
      ctx.fillStyle = '#E2CBB2'; ctx.fillRect(tx, y - 70, 44, 70); ctx.strokeRect(tx, y - 70, 44, 70);
      ctx.fillStyle = '#9C7AC4'; ctx.beginPath(); ctx.moveTo(tx - 6, y - 70); ctx.lineTo(tx + 22, y - 100); ctx.lineTo(tx + 50, y - 70); ctx.closePath(); ctx.fill();
      ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(tx + 22, y - 42, 13, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#3B2B57'; ctx.beginPath(); ctx.moveTo(tx + 22, y - 42); ctx.lineTo(tx + 22, y - 51); ctx.moveTo(tx + 22, y - 42); ctx.lineTo(tx + 29, y - 42); ctx.stroke();
      ctx.strokeStyle = 'rgba(80,60,110,.35)';
    }
    // 窓
    const winC = kind === 'modern' ? 'rgba(120,170,230,.55)' : 'rgba(150,180,220,.5)';
    ctx.fillStyle = winC;
    const top0 = kind === 'gym' ? y + 50 : y + 16;
    const ww = kind === 'modern' ? 22 : 14, wh = kind === 'modern' ? 18 : 20;
    for (let wy = top0; wy < baseY - 40; wy += wh + 12) for (let wx = x + 12; wx < x + w - ww - 6; wx += ww + 10) ctx.fillRect(wx, wy, ww, wh);
    if (kind === 'library') { ctx.fillStyle = '#fff'; for (let cx = x + 14; cx < x + w - 10; cx += 30) ctx.fillRect(cx, baseY - 60, 8, 60); }
    if (kind === 'cafe') {
      ctx.fillStyle = '#FF8A65'; ctx.fillRect(x + w / 2 - 34, y - 2, 68, 22);
      ctx.fillStyle = '#fff'; ctx.font = '900 15px system-ui,sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('学 食', x + w / 2, y + 9);
    }
    // 入り口
    ctx.fillStyle = 'rgba(90,70,120,.35)'; ctx.fillRect(x + w / 2 - 14, baseY - 34, 28, 34);
  }

  function draw() {
    const c = ctx;
    c.setTransform(1, 0, 0, 1, 0, 0);
    // 空
    const sky = c.createLinearGradient(0, 0, 0, canvas.height);
    sky.addColorStop(0, '#8FD3FF'); sky.addColorStop(0.6, '#DFF3FF'); sky.addColorStop(1, '#FFF6E5');
    c.fillStyle = sky; c.fillRect(0, 0, canvas.width, canvas.height);
    // 金になったら夕焼け、虹になったら虹色の空
    const lvNow = lead.lv;
    skyLv += ((lvNow >= 2 ? lvNow - 1 : 0) - skyLv) * 0.03;
    if (skyLv > 0.01) {
      c.globalAlpha = Math.min(1, skyLv) * 0.75;
      const gold = c.createLinearGradient(0, 0, 0, canvas.height * 0.7);
      gold.addColorStop(0, '#FF9F3D'); gold.addColorStop(1, '#FFE9A8');
      c.fillStyle = gold; c.fillRect(0, 0, canvas.width, canvas.height);
      if (skyLv > 1) {
        c.globalAlpha = Math.min(1, skyLv - 1) * 0.6;
        const rb = c.createLinearGradient(0, 0, canvas.width, canvas.height * 0.6);
        ['#ff5c8a', '#ffb238', '#ffe14d', '#3cb371', '#3d8bfd', '#9b7bea'].forEach((col, k) => rb.addColorStop(((k / 5) + pt * 0.15) % 1, col));
        c.fillStyle = rb; c.fillRect(0, 0, canvas.width, canvas.height);
      }
      c.globalAlpha = 1;
    }
    if (reduced) shake = 0;
    const sx = shake > 0.4 ? (Math.random() - 0.5) * shake * scale : 0;
    const sy = shake > 0.4 ? (Math.random() - 0.5) * shake * scale : 0;
    c.setTransform(scale, 0, 0, scale, sx, offY + sy);
    const topY = -offY / scale;          // 画面のいちばん上（ワールド）
    // 雲
    c.fillStyle = 'rgba(255,255,255,.85)';
    for (let k = 0; k < 8; k++) {
      const cx = ((k * 260 - camX * 0.1 + pt * 6) % (viewW + 300) + viewW + 300) % (viewW + 300) - 150, cy = topY + 40 + (k % 3) * 40;
      c.beginPath(); c.arc(cx, cy, 22, 0, Math.PI * 2); c.arc(cx + 24, cy - 8, 26, 0, Math.PI * 2); c.arc(cx + 50, cy, 20, 0, Math.PI * 2); c.fill();
    }
    // 遠くの校舎
    c.fillStyle = 'rgba(160,140,205,.25)';
    for (const b of FAR) { const x = b.x - camX * 0.25; if (x > viewW || x + b.w < 0) continue; c.fillRect(x, GROUND - 40 - b.h, b.w, b.h); }
    // 手前の校舎
    for (const b of MID) { const x = b.x - camX * 0.55; if (x - 40 > viewW || x + b.w + 40 < 0) continue; drawBuilding({ ...b, x }, GROUND - 22); }
    // 地面と道
    c.save(); c.translate(-camX, 0);
    const gx0 = camX - 50, gx1 = camX + viewW + 50;
    c.fillStyle = '#9DD67F'; c.fillRect(gx0, GROUND - 22, gx1 - gx0, 2000);
    c.fillStyle = '#E8DCC8'; c.fillRect(gx0, GROUND, gx1 - gx0, 26);
    c.fillStyle = '#D6C7AE';
    for (let px = Math.floor(gx0 / 40) * 40; px < gx1; px += 40) c.fillRect(px, GROUND + 2, 2, 22);
    c.strokeStyle = '#3B2B57'; c.lineWidth = 2.5; c.beginPath(); c.moveTo(gx0, GROUND); c.lineTo(gx1, GROUND); c.stroke();
    // ゾーンの色（道に色の帯）
    for (let lv = 1; lv <= 3; lv++) {
      const zx = START_X + ZONES[lv] * M, zend = lv < 3 ? START_X + ZONES[lv + 1] * M : zx + 4000;
      if (zend < gx0 || zx > gx1) continue;
      if (lv === 3) { const g = c.createLinearGradient(zx, 0, zx + 600, 0); ['#ff5c8a', '#ffb238', '#ffe14d', '#3cb371', '#3d8bfd', '#9b7bea'].forEach((col, k) => g.addColorStop(k / 5, col)); c.fillStyle = g; }
      else c.fillStyle = EGG[lv].fill;
      c.globalAlpha = 0.35; c.fillRect(Math.max(zx, gx0), GROUND + 20, Math.min(zend, gx1) - Math.max(zx, gx0), 8); c.globalAlpha = 1;
      // 看板
      if (zx > gx0 - 100 && zx < gx1 + 100) {
        c.fillStyle = '#7A5A3A'; c.fillRect(zx - 3, GROUND - 90, 6, 90);
        c.fillStyle = lv === 3 ? '#fff' : EGG[lv].fill; c.strokeStyle = '#3B2B57'; c.lineWidth = 2.5;
        c.beginPath(); c.roundRect ? c.roundRect(zx - 48, GROUND - 128, 96, 42, 10) : c.rect(zx - 48, GROUND - 128, 96, 42); c.fill(); c.stroke();
        c.fillStyle = '#3B2B57'; c.font = '900 17px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText(`${['', 'R', 'SR', 'SSR'][lv]}ゾーン`, zx, GROUND - 113);
        c.font = '800 11px system-ui,sans-serif'; c.fillText(`${ZONES[lv]}m`, zx, GROUND - 96);
      }
    }
    // 10mごとの目印
    c.font = '800 11px system-ui,sans-serif'; c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    for (let m = 10; m <= 200; m += 10) {
      const mx = START_X + m * M; if (mx < gx0 || mx > gx1 || ZONES.includes(m)) continue;
      c.fillStyle = '#fff'; c.fillRect(mx - 2, GROUND - 26, 4, 26);
      c.fillStyle = '#5B4A7A'; c.fillText(`${m}m`, mx, GROUND - 30);
    }
    // スタートの階段（ペゼまるが乗っている）
    c.fillStyle = '#D9CCE8'; c.strokeStyle = '#3B2B57'; c.lineWidth = 2.5;
    c.beginPath(); c.moveTo(20, GROUND); c.lineTo(20, 340); c.lineTo(175, 340);
    const steps = 6; for (let k = 0; k < steps; k++) { const x1 = 175 + (START_X - 175) * (k + 1) / steps, y0 = 340 + (GROUND - 340) * k / steps, y1 = 340 + (GROUND - 340) * (k + 1) / steps; c.lineTo(x1 - (START_X - 175) / steps, y1); c.lineTo(x1, y1); void y0; }
    c.lineTo(START_X, GROUND); c.closePath(); c.fill(); c.stroke();
    c.fillStyle = '#3B2B57'; c.font = '900 13px system-ui,sans-serif'; c.textAlign = 'center'; c.fillText('START', 96, 362);
    // ペゼまる
    const img = phase === 'open' && RANK[best] >= 2 ? pezeYay : pezeImg;
    if (img.complete && img.naturalWidth) {
      const h = 150, w = h * img.naturalWidth / img.naturalHeight;
      c.save(); c.translate(pezeX, 342);
      if (aura) {
        const col = ['', 'rgba(90,170,255,', 'rgba(255,200,40,', ''][auraLv];
        c.globalAlpha = 0.35 + Math.sin(pt * 12) * 0.15;
        if (auraLv === 3) { c.fillStyle = `hsla(${(pt * 300) % 360},95%,65%,1)`; } else c.fillStyle = col + '1)';
        c.beginPath(); c.ellipse(0, -h / 2, w * 0.7 * (0.9 + aura * 0.2), h * 0.62, 0, 0, Math.PI * 2); c.fill(); c.globalAlpha = 1;
      }
      const shakeX = phase === 'strain' ? Math.sin(pt * 70) * 2 * Math.min(1, pt) : 0;
      c.translate(shakeX, 0); c.scale(1 + squash, 1 - squash);
      c.drawImage(img, -w / 2, -h, w, h);
      c.restore();
    }
    // 卵（追いかける卵をいちばん前に）
    for (const e of eggs) for (const t of e.trail) { c.globalAlpha = t.life * 0.8; c.fillStyle = e.lv === 3 ? `hsl(${(t.x * 2) % 360},90%,70%)` : '#FFE27A'; c.beginPath(); c.arc(t.x, t.y, 4 * t.life, 0, Math.PI * 2); c.fill(); }
    c.globalAlpha = 1;
    for (const e of eggs) if (e !== lead && e.state !== 'wait') drawEgg(e);
    if (podium && podium.show) drawPodium();
    if (lead.state !== 'wait') drawEgg(lead);
    if (bird) drawBird();
    // 粒
    for (const p of parts) { c.globalAlpha = Math.max(0, p.life); c.fillStyle = p.color; c.beginPath(); c.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2); c.fill(); }
    c.globalAlpha = 1;
    // 速いときの風の線
    if (lead.state === 'roll' && lead.vx > 6 && !reduced) {
      c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 3;
      for (let k = 0; k < 6; k++) { const ly = GROUND - 60 - k * 40 + ((pt * 900 + k * 37) % 30); const lx = camX + ((k * 173 + pt * 1200) % viewW); c.beginPath(); c.moveTo(viewW + camX - lx, ly); c.lineTo(viewW + camX - lx + 60, ly); c.stroke(); }
    }
    c.restore();
    if (dark > 0) {
      c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = Math.min(1, dark) * 0.55; c.fillStyle = '#120a24'; c.fillRect(0, 0, canvas.width, canvas.height); c.globalAlpha = 1;
      // ペゼまるだけは明るく見せる（オーラの光）
      c.setTransform(scale, 0, 0, scale, 0, offY);
      c.globalAlpha = Math.min(1, dark) * 0.5;
      const g = c.createRadialGradient(pezeX - camX, 270, 10, pezeX - camX, 270, 170);
      g.addColorStop(0, auraLv === 3 ? `hsla(${(pt * 300) % 360},95%,70%,1)` : '#FFE27A'); g.addColorStop(1, 'rgba(255,226,122,0)');
      c.fillStyle = g; c.fillRect(pezeX - camX - 200, 80, 400, 400); c.globalAlpha = 1;
    }
    if (flash > 0) { c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = Math.min(1, flash) * (reduced ? 0.3 : 0.75); c.fillStyle = flashColor; c.fillRect(0, 0, canvas.width, canvas.height); c.globalAlpha = 1; }
  }

  let last = 0, acc = 0;
  function loop(ts) {
    raf = requestAnimationFrame(loop);
    if (!last) last = ts;
    acc += Math.min(100, ts - last); last = ts;
    while (acc >= 1000 / 60) {
      if (slow > 0) slow--;
      // スローモーション中は3回に1回だけ進める
      if (phase !== 'end' && (slow <= 0 || slow % 3 === 0)) step();
      acc -= 1000 / 60;
    }
    draw();
  }
  raf = requestAnimationFrame(loop);

  let resolveFx;
  const promise = new Promise((res) => { resolveFx = res; });
  function finish() {
    if (done) return; done = true;
    fxStop();
    el.classList.add('out');
    setTimeout(() => { cancelAnimationFrame(raf); window.removeEventListener('resize', resize); el.remove(); }, 260);
    resolveFx();
  }
  $('.gfx-skip').onclick = (e) => { e.stopPropagation(); finish(); };
  // テスト用
  el._debug = () => ({ phase, lead: { x: lead.x, lv: lead.lv, rank: lead.rank, state: lead.state }, eggs: eggs.map((e) => ({ x: Math.round(e.x), lv: e.lv, rank: e.rank, state: e.state })) });
  return promise;
}
