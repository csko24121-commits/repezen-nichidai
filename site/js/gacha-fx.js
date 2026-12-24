// ガチャの演出（パチンコ風）：保留変化 → 予告 → 雷 → カットイン → 昇格（白→青→緑→紫→赤→金→虹）
//   → うさぎが落ちてくる / 画面が真っ赤（激熱）/ PUSHボタン / 全回転 → 大当たり表示
// 色の信頼度：紫・赤 = SR以上、金・虹 = SSR確定（色は本当の結果より上には上がらない）
// 結果はサーバーで決まっている。ここは「見せ方」だけ。いつでもスキップできる。
import { mascot, mount } from './lib.js';

const LEVELS = [
  { key: 'white', name: '白' }, { key: 'blue', name: '青' }, { key: 'green', name: '緑' }, { key: 'purple', name: '紫' },
  { key: 'red', name: '赤' }, { key: 'gold', name: '金' }, { key: 'rainbow', name: '虹' },
];
const CUTIN_TEXT = [
  ['予兆!', '何か来る!?'],
  ['チャンス!', '予告発生!'],
  ['好機!!', '流れが来た!'],
  ['熱い!!', '期待上昇!!'],
  ['激アツ!!', '熱気全開!!'],
  ['金色降臨!!', 'SSR 確定!!'],
  ['虹色到達!!!', 'SSR 確定!!!'],
];
const LEVEL_TEXT = ['始動', '色変化!', '連続変化!', '期待上昇!', '熱量上昇!!', '黄金到達!!', '虹色到達!!!'];
const ALERT_TEXT = ['警戒', '反応'];
const HOT_TEXT = ['激熱', '覚醒'];
const FINAL_TEXT = { N: 'ノーマル', R: 'レア!', SR: 'スーパーレア!!', SSR: 'SSR 確定!!!' };

const rnd = Math.random;
const chance = (p) => rnd() < p;
const pick = (list) => list[Math.floor(rnd() * list.length)];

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
  // うさぎが落ちてくる（途中で止まるガセもある）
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

// ---------- 音（ブラウザ内で合成。ファイルは使わない。ガチャは最初から音あり・ボタンで消せる） ----------
// パチンコ台の「らしさ」をまねたオリジナルの効果音（既存の曲や音源は使っていない）
let actx = null; let master = null;
const soundOn = () => { try { return localStorage.getItem('gacha_sound') !== '0'; } catch { return true; } };
function ac() {
  if (!soundOn()) return null;
  try {
    if (!actx) {
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const comp = actx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 6;
      master = actx.createGain(); master.gain.value = 0.55; master.connect(comp).connect(actx.destination);
    }
    if (actx.state === 'suspended') actx.resume();
  } catch { return null; }
  return actx;
}
// 「引く」ボタンを押した瞬間に呼ぶ（iPhoneは操作の中でしか音を出せないため）
export function unlockGachaAudio() {
  const a = ac(); if (!a) return;
  const b = a.createBuffer(1, 1, a.sampleRate); const src = a.createBufferSource(); src.buffer = b; src.connect(master); src.start();
}
function tone(freq, dur = 0.12, type = 'square', vol = 0.06, when = 0, toFreq = null) {
  const a = ac(); if (!a) return;
  const o = a.createOscillator(); const g = a.createGain(); const t = a.currentTime + when;
  o.type = type; o.frequency.setValueAtTime(freq, t);
  if (toFreq) o.frequency.exponentialRampToValueAtTime(toFreq, t + dur);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol, t + 0.01); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(master); o.start(t); o.stop(t + dur + 0.03);
}
function noise(dur = 0.4, vol = 0.18, freq = 900, when = 0, type = 'lowpass') {
  const a = ac(); if (!a) return;
  const buf = a.createBuffer(1, Math.max(1, a.sampleRate * dur), a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = (rnd() * 2 - 1) * (1 - i / d.length);
  const s = a.createBufferSource(); const f = a.createBiquadFilter(); const g = a.createGain();
  s.buffer = buf; f.type = type; f.frequency.value = freq; g.gain.value = vol;
  s.connect(f).connect(g).connect(master); s.start(a.currentTime + when);
}
const kick = (when = 0, vol = 0.5) => tone(150, 0.35, 'sine', vol, when, 40);
const chord = (base, notes, dur, type, vol, when = 0) => notes.forEach((n) => tone(base * 2 ** (n / 12), dur, type, vol, when));
const SFX = {
  tick: () => tone(1760, 0.05, 'square', 0.05),
  // 保留変化：キュイン（色が上なほど高い）
  hold: (lv) => { tone(600 + lv * 120, 0.28, 'sawtooth', 0.07, 0, 2200 + lv * 300); tone(2637, 0.3, 'triangle', 0.05, 0.2); },
  step: (lv) => { [523, 659, 784, 1046].forEach((f, i) => tone(f * (1 + lv * 0.1), 0.12, 'square', 0.05, i * 0.05)); noise(0.15, 0.06, 6000, 0.15, 'highpass'); },
  // カットイン：シュッ → ジャキーン
  cutin: () => { noise(0.25, 0.16, 3000, 0, 'bandpass'); chord(440, [0, 7, 12, 16], 0.5, 'sawtooth', 0.035, 0.12); kick(0.12, 0.4); },
  thunder: () => { noise(0.08, 0.5, 8000, 0, 'highpass'); noise(1.1, 0.45, 300, 0.05); kick(0.05, 0.6); },
  // うさぎが落ちてくる：ヒューー → ドン！
  fall: () => tone(1800, 0.42, 'triangle', 0.06, 0, 300),
  slam: () => { kick(0, 0.9); kick(0.02, 0.6); noise(0.7, 0.5, 180); noise(0.12, 0.25, 4000, 0, 'highpass'); },
  // 激熱：ウーウーのサイレン＋心臓の音
  siren: () => { for (let i = 0; i < 3; i++) { tone(880, 0.2, 'square', 0.05, i * 0.42); tone(660, 0.2, 'square', 0.05, i * 0.42 + 0.21); } },
  heart: () => { kick(0, 0.7); kick(0.2, 0.5); },
  // PUSHボタン：出てくるときはジリジリ、押したらギュイーン！
  pushReady: () => { for (let i = 0; i < 8; i++) tone(220 + i * 60, 0.08, 'square', 0.03, i * 0.09); },
  push: (kind) => {
    tone(300, 0.5, 'sawtooth', 0.09, 0, kind === 'white' ? 1500 : 2400); kick(0, 0.8); noise(0.4, 0.3, 2500, 0, 'bandpass');
    if (kind !== 'white') chord(523, [0, 4, 7, 12], 0.6, 'square', 0.04, 0.3);
  },
  spin: () => { for (let i = 0; i < 16; i++) tone(700 + i * 90, 0.06, 'square', 0.04, i * 0.08); },
  fake: () => { tone(392, 0.25, 'triangle', 0.07); tone(330, 0.25, 'triangle', 0.07, 0.22); tone(262, 0.5, 'triangle', 0.07, 0.44); },
  // 当たりのファンファーレ（色が上なほど長く豪華に）
  win: (lv) => {
    const seq = [0, 4, 7, 12, 16, 19, 24].slice(0, 3 + Math.min(lv, 4));
    seq.forEach((n, i) => tone(523 * 2 ** (n / 12), 0.2, 'square', 0.05, i * 0.08));
    if (lv >= 4) { const t = seq.length * 0.08; chord(523, [0, 4, 7, 12], 0.9, 'sawtooth', 0.035, t); chord(1046, [0, 4, 7], 0.9, 'square', 0.025, t); kick(t, 0.6); }
    if (lv >= 6) { [0, 0.15, 0.3].forEach((d) => kick(1.1 + d, 0.6)); chord(784, [0, 4, 7, 12], 1.2, 'sawtooth', 0.04, 1.2); }
  },
};

// ---------- 紙吹雪（canvas） ----------
function confetti(canvas, level, reduced) {
  if (reduced) return () => {};
  const ctx = canvas.getContext('2d');
  const W = (canvas.width = innerWidth * devicePixelRatio); const H = (canvas.height = innerHeight * devicePixelRatio);
  const colors = level >= 6 ? ['#FF5C8A', '#FFB238', '#FFE14D', '#3CB371', '#3D8BFD', '#9B7BEA']
    : level === 5 ? ['#FFD54A', '#FFB238', '#FFF3B0', '#fff'] : level === 4 ? ['#FF4D4D', '#FFB238', '#fff'] : level === 3 ? ['#B57BFF', '#E3C8FF', '#fff'] : ['#3D8BFD', '#9BD1FF', '#fff'];
  const n = [120, 180, 240, 330, 450, 660, 900][level];
  const ps = Array.from({ length: n }, () => ({
    x: W / 2, y: H * 0.45, vx: (rnd() - 0.5) * 40 * devicePixelRatio, vy: (rnd() * -30 - 8) * devicePixelRatio,
    r: (8 + rnd() * 12) * devicePixelRatio, c: colors[Math.floor(rnd() * colors.length)], a: rnd() * 6, va: (rnd() - 0.5) * 0.4,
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


// 上から落ちてくる「うさぎ」
const HAND_SVG = '<img src="img/usagi.webp" alt="" width="640" height="331" style="width:100%;height:auto">';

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
    <svg class="gfx-bolt" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points=""/><polyline class="core" points=""/><polyline class="b2" points=""/><polyline class="b2 core" points=""/><polyline class="b3" points=""/><polyline class="b3 core" points=""/></svg>
    <div class="gfx-stage">
      <div class="gfx-hold"><span></span><span></span><span></span><span></span></div>
      <div class="gfx-orb lv-white"><div class="gfx-orb-shine"></div><div class="gfx-orb-face"></div></div>
      <div class="gfx-step"></div>
    </div>
    <div class="gfx-red" aria-hidden="true"><div class="gfx-red-text"></div></div>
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
  mount(el.querySelector('.gfx-orb-face'), mascot(96, 'gfx-mascot'));
  mount(el.querySelector('.gfx-cutin-face'), mascot(140, 'gfx-mascot'));

  const $ = (s) => el.querySelector(s);
  const orb = $('.gfx-orb');
  const step = $('.gfx-step');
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

  const showStep = (text, motion = 'scan') => {
    step.textContent = text;
    step.dataset.motion = motion;
    step.classList.remove('on');
    void step.offsetWidth;
    step.classList.add('on');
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
    box.innerHTML = Array.from({ length: 36 }, (_, i) =>
      `<span style="top:${8 + rnd() * 70}%;animation-delay:${(i * 0.025).toFixed(3)}s;font-size:${54 + rnd() * 78}px">★</span>`).join('');
    box.classList.add('on'); SFX.cutin();
    await wait(1100); box.classList.remove('on');
  };
  const thunder = async (strong) => {
    const svg = $('.gfx-bolt'); const paths = [boltPath(), boltPath(), boltPath()];
    svg.querySelectorAll('polyline').forEach((p, i) => p.setAttribute('points', paths[Math.floor(i / 2)]));
    svg.classList.remove('on'); void svg.getBoundingClientRect(); svg.classList.add('on');
    flash(strong); shake(); SFX.thunder();
    await wait(strong ? 900 : 650);
  };
  const cutin = async (lv) => {
    const c = $('.gfx-cutin');
    c.className = `gfx-cutin cl-${LEVELS[lv].key}`;
    $('.gfx-cutin-text').textContent = pick(CUTIN_TEXT[lv]);
    void c.offsetWidth; c.classList.add('on'); SFX.cutin();
    await wait(1300); c.classList.remove('on');
    await wait(150);
  };

  // 保留変化：4つ目のランプが色つきに変わる
  const holdChange = async (lv) => {
    const last = el.querySelectorAll('.gfx-hold span')[3];
    last.className = `on hold-${LEVELS[lv].key} pop`; SFX.hold(lv);
    showStep(pick(['保留変化!', '保留反応!', '予兆発生!']));
    await wait(900);
  };
  // うさぎが落ちてくる（fake=途中で止まって戻る）
  const hand = async (fake) => {
    const h = $('.gfx-hand');
    h.className = `gfx-hand ${fake ? 'fake' : 'drop'}`; SFX.fall();
    await wait(fake ? 500 : 420);
    if (fake) { SFX.fake(); await wait(900); h.className = 'gfx-hand'; return; }
    flash(true); shake(); SFX.slam(); if (navigator.vibrate) navigator.vibrate([80, 40, 160]);
    await wait(1100); h.classList.add('up'); await wait(300); h.className = 'gfx-hand';
  };
  // 画面全体が真っ赤になる「激熱」
  const redAlert = async () => {
    const r = $('.gfx-red');
    $('.gfx-red-text').textContent = pick(plan.final >= 3 ? HOT_TEXT : ALERT_TEXT);
    r.classList.add('on'); el.classList.add('is-red');
    SFX.siren(); SFX.heart(); await wait(520); SFX.heart(); shake(); await wait(900);
    r.classList.remove('on'); el.classList.remove('is-red'); await wait(150);
  };
  // PUSHボタン（押すか3秒で自動）
  const pushButton = (kind) => new Promise((res) => {
    if (skipped) return res();
    const box = $('.gfx-push'); const btn = $('.gfx-push-btn');
    box.className = `gfx-push on pb-${kind}`; SFX.pushReady();
    let pressed = false;
    const press = () => {
      if (pressed) return; pressed = true; clearTimeout(auto); timers.delete(auto);
      box.classList.add('pressed'); flash(true); shake(); SFX.push(kind);
      if (navigator.vibrate) navigator.vibrate(kind === 'white' ? 120 : [60, 30, 60, 30, 200]);
      wait(700).then(() => { box.className = 'gfx-push'; res(); });
    };
    btn.onclick = (e) => { e.stopPropagation(); press(); };
    const auto = setTimeout(press, reduced ? 1500 : 3000); timers.add(auto);
  });
  // 全回転
  const fullSpin = async () => {
    el.classList.add('spin'); showStep('全回転!!', 'impact');
    SFX.spin(); await wait(1600); el.classList.remove('spin');
  };

  const run = async () => {
    el.classList.add('in');
    setLevel(0); orb.classList.remove('bump');
    showStep(LEVEL_TEXT[0]);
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
      showStep(LEVEL_TEXT[lv], lv >= 5 ? 'impact' : lv >= 3 ? 'slash' : 'scan');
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
      orb.classList.add('tremble'); showStep('……!?');
      await wait(1100); orb.classList.remove('tremble'); SFX.fake(); await wait(300);
    }
    // 大当たり表示
    const lv = plan.final;
    el.classList.add('finale'); orb.classList.add('burst'); flash(lv >= 4);
    step.classList.remove('on');
    $('.gfx-final').className = `gfx-final fl-${LEVELS[lv].key}`;
    $('.gfx-final-sub').textContent = lv >= 6 ? '虹 ＝ SSR確定' : lv === 5 ? '金 ＝ SSR確定' : `${LEVELS[lv].name}保留`;
    $('.gfx-final-text').textContent = FINAL_TEXT[best] || '';
    $('.gfx-final').classList.add('on');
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
