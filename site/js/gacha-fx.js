// ガチャの演出（パチンコ風）：保留変化 → 予告 → 雷 → カットイン → 昇格（白→青→緑→紫→赤→金→虹）
//   → 太陽の手が落ちてくる / 画面が真っ赤（激熱）/ PUSHボタン / 全回転 → 大当たり表示
// 色の信頼度：紫・赤 = SR以上、金・虹 = SSR確定（色は本当の結果より上には上がらない）
// 結果はサーバーで決まっている。ここは「見せ方」だけ。いつでもスキップできる。
import { sunLogo, mount } from './lib.js';

const LEVELS = [
  { key: 'white', name: '白' }, { key: 'blue', name: '青' }, { key: 'green', name: '緑' }, { key: 'purple', name: '紫' },
  { key: 'red', name: '赤' }, { key: 'gold', name: '金' }, { key: 'rainbow', name: '虹' },
];
const CUTIN_TEXT = ['チャンス!', 'チャンス!', '好機!!', '熱い!!', '激アツ!!', '超激アツ!!!', '確定!!!'];
const FINAL_TEXT = { N: 'ノーマル', R: 'レア!', SR: 'スーパーレア!!', SSR: 'SSR 確定!!!' };

const rnd = Math.random;
const chance = (p) => rnd() < p;

// 一番いいレア度から、演出の台本を決める（ガセ＝期待させて外す演出も少し入れる）
export function makePlan(best) {
  // 最後の色：N=白/青、R=青/緑、SR=紫/赤、SSR=金/虹
  const final = best === 'SSR' ? (chance(0.4) ? 6 : 5) : best === 'SR' ? (chance(0.5) ? 4 : 3)
    : best === 'R' ? (chance(0.5) ? 2 : 1) : (chance(0.3) ? 1 : 0);
  const p = { final, best, flock: false, thunder: 0, cutins: [], fakeStep: false };
  p.flock = chance([0.05, 0.12, 0.2, 0.35, 0.55, 0.8, 0.9][final]);
  p.thunder = final >= 5 ? 2 : final >= 3 ? 1 : chance(final >= 1 ? 0.1 : 0) ? 1 : 0;
  const nCut = final >= 5 ? 2 : final >= 3 ? 1 : chance(final >= 1 ? 0.45 : 0.1) ? 1 : 0;
  for (let i = 0; i < nCut; i++) {
    // カットインの色は最終の色以下。最後のカットインほど本当の色に近い
    const top = i === nCut - 1 ? final : Math.max(1, final - 1 - Math.floor(rnd() * 2));
    p.cutins.push(Math.max(1, Math.min(top, final >= 1 ? final : 1)));
  }
  // 保留変化：4つ目のランプの色が変わる（最終の色以下）
  p.hold = final >= 1 && chance(0.7) ? Math.max(1, final - (chance(0.5) ? 1 : 0)) : 0;
  // 太陽の手が落ちてくる（途中で止まるガセもある）
  p.hand = chance([0, 0.04, 0.06, 0.3, 0.45, 0.7, 0.8][final]) ? 'drop' : chance(final <= 2 ? 0.1 : 0) ? 'fake' : '';
  // 画面が真っ赤になる「激熱」
  p.red = chance([0, 0.03, 0.06, 0.35, 0.6, 0.8, 0.85][final]);
  // PUSHボタン（白 < 赤 < 虹。虹はSSR確定）
  p.push = final >= 3 && chance(final >= 5 ? 0.9 : 0.6)
    ? (final === 6 && chance(0.5) ? 'rainbow' : final >= 4 && chance(0.5) ? 'red' : 'white') : '';
  // 全回転（虹のときだけ）
  p.spin = final === 6 && chance(0.6);
  // ガセ：最終より上に上がりそうで上がらない
  p.fakeStep = final < 6 && chance(final === 0 ? 0.25 : 0.35);
  return p;
}

// ---------- 音（ブラウザ内で合成。ファイルは使わない。初期は音なし） ----------
let actx = null;
const soundOn = () => { try { return localStorage.getItem('gacha_sound') === '1'; } catch { return false; } };
function ac() {
  if (!soundOn()) return null;
  try { actx = actx || new (window.AudioContext || window.webkitAudioContext)(); if (actx.state === 'suspended') actx.resume(); } catch { return null; }
  return actx;
}
function tone(freq, dur = 0.12, type = 'square', vol = 0.06, when = 0) {
  const a = ac(); if (!a) return;
  const o = a.createOscillator(); const g = a.createGain(); const t = a.currentTime + when;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(a.destination); o.start(t); o.stop(t + dur + 0.02);
}
function noise(dur = 0.4, vol = 0.18, freq = 900) {
  const a = ac(); if (!a) return;
  const buf = a.createBuffer(1, a.sampleRate * dur, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource(); const f = a.createBiquadFilter(); const g = a.createGain();
  s.buffer = buf; f.type = 'lowpass'; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(a.destination); s.start();
}
const SFX = {
  tick: () => tone(880, 0.06, 'square', 0.04),
  step: (lv) => { [523, 659, 784].forEach((f, i) => tone(f * (1 + lv * 0.12), 0.12, 'square', 0.05, i * 0.06)); },
  cutin: () => { noise(0.35, 0.12, 2400); tone(1046, 0.25, 'sawtooth', 0.05, 0.05); },
  thunder: () => { noise(0.9, 0.35, 500); },
  fake: () => { tone(330, 0.3, 'triangle', 0.06); tone(262, 0.4, 'triangle', 0.06, 0.25); },
  slam: () => { noise(0.6, 0.45, 220); tone(70, 0.5, 'sine', 0.2); },
  heart: () => { tone(60, 0.18, 'sine', 0.25); tone(55, 0.22, 'sine', 0.22, 0.22); },
  push: () => { tone(1568, 0.08, 'square', 0.05); tone(2093, 0.25, 'square', 0.05, 0.08); noise(0.3, 0.2, 3000); },
  win: (lv) => { [523, 659, 784, 1046, 1318].slice(0, 3 + Math.min(lv, 2)).forEach((f, i) => tone(f, 0.22, 'square', 0.06, i * 0.09)); },
};

// ---------- 紙吹雪（canvas） ----------
function confetti(canvas, level, reduced) {
  if (reduced) return () => {};
  const ctx = canvas.getContext('2d');
  const W = (canvas.width = innerWidth * devicePixelRatio); const H = (canvas.height = innerHeight * devicePixelRatio);
  const colors = level >= 6 ? ['#FF5C8A', '#FFB238', '#FFE14D', '#3CB371', '#3D8BFD', '#9B7BEA']
    : level === 5 ? ['#FFD54A', '#FFB238', '#FFF3B0', '#fff'] : level === 4 ? ['#FF4D4D', '#FFB238', '#fff'] : level === 3 ? ['#B57BFF', '#E3C8FF', '#fff'] : ['#3D8BFD', '#9BD1FF', '#fff'];
  const n = [40, 60, 80, 110, 150, 220, 300][level];
  const ps = Array.from({ length: n }, () => ({
    x: W / 2, y: H * 0.45, vx: (rnd() - 0.5) * 22 * devicePixelRatio, vy: (rnd() * -18 - 6) * devicePixelRatio,
    r: (4 + rnd() * 6) * devicePixelRatio, c: colors[Math.floor(rnd() * colors.length)], a: rnd() * 6, va: (rnd() - 0.5) * 0.4,
  }));
  let raf; let t = 0;
  const loop = () => {
    t++; ctx.clearRect(0, 0, W, H);
    for (const p of ps) {
      p.vy += 0.45 * devicePixelRatio; p.vx *= 0.99; p.x += p.vx; p.y += p.vy; p.a += p.va;
      ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.a); ctx.fillStyle = p.c; ctx.fillRect(-p.r, -p.r / 2, p.r * 2, p.r); ctx.restore();
    }
    if (t < 220) raf = requestAnimationFrame(loop);
  };
  loop();
  return () => cancelAnimationFrame(raf);
}

// ---------- 雷（ギザギザの線） ----------
function boltPath() {
  let x = 50 + (rnd() - 0.5) * 30; let y = 0; const pts = [[x, y]];
  while (y < 48) { y += 4 + rnd() * 6; x += (rnd() - 0.5) * 14; pts.push([x, y]); }
  pts.push([50, 50]);
  return pts.map((q) => q.join(',')).join(' ');
}


// 太陽のキャラの「手」（オリジナルの絵）
const HAND_SVG = `<svg viewBox="0 0 200 240" width="100%" height="100%">
  <defs><linearGradient id="gfxHandG" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#FFB238"/><stop offset="1" stop-color="#FF7A00"/></linearGradient></defs>
  <g stroke="#FFD27A" stroke-width="9" stroke-linecap="round"><path d="M100 2v22M48 14l12 18M152 14l-12 18M20 40l20 10M180 40l-20 10"/></g>
  <rect x="44" y="30" width="112" height="38" rx="14" fill="#FFD27A" stroke="#B34A00" stroke-width="5"/>
  <path d="M40 66h120v70c0 12-6 20-14 22H54c-8-2-14-10-14-22z" fill="url(#gfxHandG)" stroke="#B34A00" stroke-width="6"/>
  <g fill="url(#gfxHandG)" stroke="#B34A00" stroke-width="6">
    <rect x="42" y="130" width="28" height="78" rx="14"/><rect x="72" y="134" width="28" height="98" rx="14"/>
    <rect x="102" y="134" width="28" height="94" rx="14"/><rect x="132" y="128" width="26" height="72" rx="13"/>
    <path d="M160 86c26 4 34 26 26 52-4 12-18 12-22 0l-6-22"/>
  </g>
  <circle cx="84" cy="96" r="6" fill="#2B2118"/><circle cx="116" cy="96" r="6" fill="#2B2118"/>
  <path d="M86 112q14 12 28 0" stroke="#2B2118" stroke-width="5" fill="none" stroke-linecap="round"/>
  <ellipse cx="70" cy="110" rx="9" ry="5" fill="#FF5C5C" opacity=".5"/><ellipse cx="130" cy="110" rx="9" ry="5" fill="#FF5C5C" opacity=".5"/>
</svg>`;

// ---------- 本体 ----------
export function playGachaFx(best, forcedPlan) {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const plan = forcedPlan || makePlan(best);   // forcedPlan は確認用
  const el = document.createElement('div');
  el.className = `gfx ${reduced ? 'gfx-reduced' : ''}`;
  el.setAttribute('role', 'dialog');
  el.setAttribute('aria-label', 'ガチャの演出');
  el.innerHTML = `
    <div class="gfx-bg"></div><div class="gfx-rays"></div><div class="gfx-speed"></div>
    <canvas class="gfx-confetti"></canvas>
    <div class="gfx-flock"></div>
    <svg class="gfx-bolt" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points=""/><polyline class="core" points=""/></svg>
    <div class="gfx-stage">
      <div class="gfx-hold"><span></span><span></span><span></span><span></span></div>
      <div class="gfx-orb lv-white"><div class="gfx-orb-shine"></div><div class="gfx-orb-face"></div></div>
      <div class="gfx-step"></div>
    </div>
    <div class="gfx-red" aria-hidden="true"><div class="gfx-red-text">激熱</div></div>
    <div class="gfx-hand" aria-hidden="true">${HAND_SVG}</div>
    <div class="gfx-push"><div class="gfx-push-label">ボタンを押せ!!</div><button class="gfx-push-btn" type="button">PUSH</button></div>
    <div class="gfx-cutin"><div class="gfx-cutin-band"><div class="gfx-cutin-face"></div><div class="gfx-cutin-text"></div></div></div>
    <div class="gfx-final"><div class="gfx-final-sub"></div><div class="gfx-final-text"></div></div>
    <div class="gfx-flash"></div>
    <div class="gfx-ui">
      <button class="gfx-sound" type="button"></button>
      <button class="gfx-skip" type="button">スキップ ≫</button>
    </div>`;
  document.body.appendChild(el);
  mount(el.querySelector('.gfx-orb-face'), sunLogo(64));
  mount(el.querySelector('.gfx-cutin-face'), sunLogo(120));

  const $ = (s) => el.querySelector(s);
  const orb = $('.gfx-orb');
  let skipped = false; let stopConfetti = () => {};
  const timers = new Set();
  const wait = (ms) => new Promise((res) => {
    if (skipped) return res();
    const t = setTimeout(() => { timers.delete(t); res(); }, reduced ? ms * 0.6 : ms); timers.add(t);
  });
  const setSoundLabel = () => { $('.gfx-sound').textContent = soundOn() ? '🔊 音あり' : '🔇 音なし'; };
  setSoundLabel();
  $('.gfx-sound').onclick = (e) => {
    e.stopPropagation();
    try { localStorage.setItem('gacha_sound', soundOn() ? '0' : '1'); } catch { /* 保存できない環境 */ }
    setSoundLabel(); SFX.tick();
  };

  const setLevel = (lv) => {
    orb.className = `gfx-orb lv-${LEVELS[lv].key} bump`;
    el.dataset.level = LEVELS[lv].key;
  };
  const flash = (strong = false) => {
    if (reduced) return;
    const f = $('.gfx-flash'); f.classList.remove('on', 'strong'); void f.offsetWidth; f.classList.add('on'); if (strong) f.classList.add('strong');
  };
  const shake = () => { if (reduced) return; el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); };

  const flock = async () => {
    const box = $('.gfx-flock');
    box.innerHTML = Array.from({ length: 14 }, (_, i) =>
      `<span style="top:${8 + rnd() * 70}%;animation-delay:${(i * 0.06).toFixed(2)}s;font-size:${18 + rnd() * 26}px">★</span>`).join('');
    box.classList.add('on'); SFX.cutin();
    await wait(1100); box.classList.remove('on');
  };
  const thunder = async (strong) => {
    const svg = $('.gfx-bolt'); const path = boltPath();
    svg.querySelectorAll('polyline').forEach((p) => p.setAttribute('points', path));
    svg.classList.remove('on'); void svg.getBoundingClientRect(); svg.classList.add('on');
    flash(strong); shake(); SFX.thunder();
    await wait(strong ? 900 : 650);
  };
  const cutin = async (lv) => {
    const c = $('.gfx-cutin');
    c.className = `gfx-cutin cl-${LEVELS[lv].key}`;
    $('.gfx-cutin-text').textContent = CUTIN_TEXT[lv];
    void c.offsetWidth; c.classList.add('on'); SFX.cutin();
    await wait(1300); c.classList.remove('on');
    await wait(150);
  };

  // 保留変化：4つ目のランプが色つきに変わる
  const holdChange = async (lv) => {
    const last = el.querySelectorAll('.gfx-hold span')[3];
    last.className = `on hold-${LEVELS[lv].key} pop`; SFX.step(lv);
    $('.gfx-step').textContent = '保留変化!'; $('.gfx-step').classList.remove('on'); void el.offsetWidth; $('.gfx-step').classList.add('on');
    await wait(900);
  };
  // 太陽の手が落ちてくる（fake=途中で止まって戻る）
  const hand = async (fake) => {
    const h = $('.gfx-hand');
    h.className = `gfx-hand ${fake ? 'fake' : 'drop'}`;
    await wait(fake ? 500 : 420);
    if (fake) { SFX.fake(); await wait(900); h.className = 'gfx-hand'; return; }
    flash(true); shake(); SFX.slam(); if (navigator.vibrate) navigator.vibrate([80, 40, 160]);
    await wait(1100); h.classList.add('up'); await wait(300); h.className = 'gfx-hand';
  };
  // 画面全体が真っ赤になる「激熱」
  const redAlert = async () => {
    const r = $('.gfx-red'); r.classList.add('on'); el.classList.add('is-red');
    SFX.heart(); await wait(520); SFX.heart(); shake(); await wait(900);
    r.classList.remove('on'); el.classList.remove('is-red'); await wait(150);
  };
  // PUSHボタン（押すか3秒で自動）
  const pushButton = (kind) => new Promise((res) => {
    if (skipped) return res();
    const box = $('.gfx-push'); const btn = $('.gfx-push-btn');
    box.className = `gfx-push on pb-${kind}`;
    let pressed = false;
    const press = () => {
      if (pressed) return; pressed = true; clearTimeout(auto); timers.delete(auto);
      box.classList.add('pressed'); flash(true); shake(); SFX.push();
      if (navigator.vibrate) navigator.vibrate(kind === 'white' ? 120 : [60, 30, 60, 30, 200]);
      wait(700).then(() => { box.className = 'gfx-push'; res(); });
    };
    btn.onclick = (e) => { e.stopPropagation(); press(); };
    const auto = setTimeout(press, reduced ? 1500 : 3000); timers.add(auto);
  });
  // 全回転
  const fullSpin = async () => {
    el.classList.add('spin'); $('.gfx-step').textContent = '全回転!!';
    $('.gfx-step').classList.remove('on'); void el.offsetWidth; $('.gfx-step').classList.add('on');
    SFX.win(6); await wait(1600); el.classList.remove('spin');
  };

  const run = async () => {
    el.classList.add('in');
    setLevel(0); orb.classList.remove('bump');
    // 保留ランプが1つずつ点く
    for (const s of el.querySelectorAll('.gfx-hold span')) { s.classList.add('on'); SFX.tick(); await wait(140); }
    await wait(300);
    if (plan.hold) await holdChange(plan.hold);
    if (plan.flock) await flock();
    // 昇格：1段ずつ上げる。途中にカットインと雷、最後の手前で大きな演出
    const cuts = plan.cutins.slice();
    let thunders = plan.thunder;
    for (let lv = 1; lv <= plan.final; lv++) {
      const isLast = lv === plan.final;
      if (lv >= 3 && thunders > 0 && (lv === 3 || isLast)) { await thunder(lv >= 5); thunders--; }
      if (isLast) {
        if (plan.hand === 'drop') await hand(false);
        if (plan.red) await redAlert();
        if (plan.push) await pushButton(plan.push);
      }
      if (cuts.length && (isLast || (lv >= 2 && chance(0.5)))) await cutin(cuts.shift());
      $('.gfx-step').textContent = lv >= 6 ? 'PREMIUM!!' : 'STEP UP!';
      $('.gfx-step').classList.remove('on'); void el.offsetWidth; $('.gfx-step').classList.add('on');
      setLevel(lv); flash(lv >= 5); SFX.step(lv);
      await wait(lv >= 5 ? 1000 : 750);
    }
    if (plan.final === 0) {
      if (plan.hand === 'fake') await hand(true);
      if (plan.red) await redAlert();
    } else if (plan.hand === 'fake') await hand(true);
    while (cuts.length) await cutin(cuts.shift());
    if (thunders > 0) await thunder(false);
    if (plan.spin) await fullSpin();
    if (plan.fakeStep) {
      // ガセ：上がりそう…で止まる
      orb.classList.add('tremble'); $('.gfx-step').textContent = '…!?';
      $('.gfx-step').classList.remove('on'); void el.offsetWidth; $('.gfx-step').classList.add('on');
      await wait(1100); orb.classList.remove('tremble'); SFX.fake(); await wait(300);
    }
    // 大当たり表示
    const lv = plan.final;
    el.classList.add('finale'); orb.classList.add('burst'); flash(lv >= 4);
    $('.gfx-final').className = `gfx-final on fl-${LEVELS[lv].key}`;
    $('.gfx-final-sub').textContent = lv >= 6 ? '虹 ＝ SSR確定' : lv === 5 ? '金 ＝ SSR確定' : `${LEVELS[lv].name}保留`;
    $('.gfx-final-text').textContent = FINAL_TEXT[best] || '';
    stopConfetti = confetti($('.gfx-confetti'), lv, reduced);
    SFX.win(lv);
    await wait(lv >= 5 ? 2200 : lv >= 3 ? 1700 : 1200);
  };

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return; done = true; skipped = true;
      timers.forEach(clearTimeout); stopConfetti();
      el.classList.add('out'); setTimeout(() => el.remove(), 250);
      resolve(plan);
    };
    $('.gfx-skip').onclick = (e) => { e.stopPropagation(); finish(); };
    run().then(finish, (e) => { console.error('gacha fx', e); finish(); });
  });
}
