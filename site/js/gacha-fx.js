// ガチャの演出（パチンコ風）：保留変化 → 予告 → 雷 → カットイン → 昇格（白→青→緑→紫→赤→金→虹）
//   → うさぎが落ちてくる / 画面が真っ赤（激熱）/ PUSHボタン / 全回転 → 大当たり表示
// 色の信頼度：紫・赤 = SR以上、金・虹 = SSR確定（色は本当の結果より上には上がらない）
// 結果はサーバーで決まっている。ここは「見せ方」だけ。いつでもスキップできる。
import { mount, raw } from './lib.js';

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
  // ---- 追加の演出（パチンコの「しくみ」をまねたオリジナル。色や回数は本当の結果より上にならない） ----
  // 入賞時フラッシュ：白 < 赤 < 風つき（SSRだけ）
  p.frame = final >= 5 && chance(0.15) ? 'wind'
    : chance([0, 0.02, 0.04, 0.2, 0.3, 0.35, 0.3][final]) ? (final >= 4 && chance(0.5) ? 'red' : 'white') : '';
  // 背景が夜空と月に変わる
  p.moon = chance([0, 0, 0.02, 0.15, 0.3, 0.45, 0.5][final]);
  // カウントダウン（stop＝途中で止まるガセ）
  p.count = final >= 3 && chance([0, 0, 0, 0.3, 0.4, 0.5, 0.55][final]) ? 'go' : chance(final <= 2 ? 0.08 : 0) ? 'stop' : '';
  // 疑似連（×2 ×3 ×4。多いほどアツい）
  p.giji = final >= 5 ? 3 + (chance(0.5) ? 1 : 0) : final >= 3 ? 2 + (chance(0.4) ? 1 : 0) : chance(final >= 1 ? 0.25 : 0.05) ? 2 : 0;
  // ステップアップ予告（最後の段：白1 青2 緑3 赤4 金5。金はSSRだけ）
  p.stepup = chance([0.05, 0.15, 0.2, 0.35, 0.45, 0.6, 0.6][final]) ? [2, 2, 3, 3, 4, 5, 5][final] : 0;
  // 暗転 → ドクン → タイトル
  p.black = chance([0, 0, 0.03, 0.15, 0.3, 0.45, 0.45][final]);
  // プレミア（めったに出ない。出たらSSR確定）
  p.premium = best === 'SSR' && chance(0.1);
  // 先バレ（スタート直後に鳴る音。ポキューン＝激アツ、重低音＝さらにアツい）
  p.senbare = final >= 5 && chance(0.3) ? 'low' : chance([0, 0, 0.02, 0.12, 0.25, 0.35, 0.3][final]) ? 'pokyun' : '';
  // 連打チャンス（自分でたたいてゲージをためる）
  p.renda = chance([0.03, 0.08, 0.12, 0.35, 0.45, 0.6, 0.6][final]);
  // 長くなりすぎないよう、追加の演出の数をしぼる
  const extra = ['frame', 'moon', 'count', 'giji', 'stepup', 'black'].filter((k) => p[k]);
  const cap = [1, 1, 2, 2, 3, 4, 4][final];
  while (extra.length > cap) {
    const k = extra.splice(Math.floor(rnd() * extra.length), 1)[0];
    p[k] = k === 'giji' || k === 'stepup' ? 0 : (k === 'moon' || k === 'black' ? false : '');
  }
  return p;
}
// ペゼまるのポーズ画像（img/peze-gacha/ の固定ファイル。ユーザーの文字は入らない）
const POSES = ['peace', 'lean', 'coffee', 'capsule', 'umbrella', 'relax'];
const pose = (name, cls = 'gfx-mascot') => raw(`<img class="${cls} pose-${name}" src="img/peze-gacha/${name}.webp" alt="" decoding="async">`);
// 先に読み込んでおく（演出中にパッと出るように）
export function preloadGachaPoses() { for (const n of POSES) { const i = new Image(); i.src = `img/peze-gacha/${n}.webp`; } }
// 期待度メーター（本当の結果より上には行かない。「確定」はSSRだけ）
const HEAT_LABEL = ['しずか…', 'チャンス', '熱い!', '激アツ!!', '超激アツ!!!', '確定!!!!'];
const HEAT_KEY = ['cold', 'blue', 'green', 'red', 'fire', 'rainbow'];
const HEAT_CAP = [1, 2, 2, 3, 4, 5, 5];   // 最後の色（final）ごとの上限
const PACE = 1.4;                          // ゆっくり見せる（全体の時間を1.4倍）
const TITLES = ['うさぎ、走る。', 'レペゼン日大、開幕', '運命の一枚', 'ペゼまる、本気モード'];

// ---------- 音（ガチャは最初から音あり・ボタンで消せる） ----------
// ダウンロードした効果音（sounds/）＋ブラウザ内で合成した音。ファイルが読めないときは合成音だけで鳴る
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
// ダウンロードした効果音（サイトの中に置いたファイル。出どころは sounds/CREDITS.txt）
const SAMPLE_FILES = {
  pokyun: 'sounds/senbare_pokyun.mp3',   // 先バレ（ミヤノーヴァ着信音「ポキューン」）
  low: 'sounds/senbare_low.mp3',         // 先バレ・重低音（SE:hitoshi by Senses Circuit）
  freeze: 'sounds/freeze.mp3',           // フリーズ（SE:hitoshi by Senses Circuit）
  freezeLong: 'sounds/freeze_long.mp3',  // フリーズ・余韻長め（SE:hitoshi by Senses Circuit）
  // ここから下は 効果音ラボ（https://soundeffect-lab.info）の音
  drumroll: 'sounds/drumroll.mp3', fanfare: 'sounds/fanfare.mp3', cheer: 'sounds/cheer.mp3', heartbeat: 'sounds/heartbeat.mp3',
  taiko: 'sounds/taiko.mp3', baan: 'sounds/baan.mp3', kiran1: 'sounds/kiran1.mp3', kiran2: 'sounds/kiran2.mp3',
  shakin: 'sounds/shakin.mp3', levelup: 'sounds/levelup.mp3', title: 'sounds/title.mp3', shock: 'sounds/shock.mp3',
  scene: 'sounds/scene.mp3', chirin: 'sounds/chirin.mp3', quiz: 'sounds/quiz.mp3', gusa: 'sounds/gusa.mp3',
  donpafu: 'sounds/donpafu.mp3', hirameku: 'sounds/hirameku.mp3', tenten: 'sounds/tenten.mp3', tap: 'sounds/tap.mp3',
  bishi: 'sounds/bishi.mp3', nyu: 'sounds/nyu.mp3', pyun: 'sounds/pyun.mp3',
};
const samples = {};
const ready = {};      // 読み込みが終わった音（すぐ鳴らせる）
const playing = new Set();
function loadSamples() {
  const a = ac(); if (!a) return;
  for (const [k, url] of Object.entries(SAMPLE_FILES)) {
    if (samples[k]) continue;
    samples[k] = fetch(url).then((r) => r.arrayBuffer()).then((b) => new Promise((res, rej) => a.decodeAudioData(b, res, rej)))
      .then((buf) => { ready[k] = buf; return buf; }).catch(() => null);
  }
}
async function playSample(k, vol = 0.9) {
  const a = ac(); if (!a || !samples[k]) return;
  const buf = await samples[k]; if (!buf) return;
  const src = a.createBufferSource(); const g = a.createGain(); g.gain.value = vol;
  src.buffer = buf; src.connect(g).connect(master); src.start();
  playing.add(src); src.onended = () => playing.delete(src);
}
// 今鳴っている音を止める（スキップ・閉じたとき）
function stopSamples() { for (const src of playing) { try { src.stop(); } catch { /* もう止まっている */ } } playing.clear(); }
// 読み込み済みならファイルの音を鳴らして true（まだなら false → 合成の音を使う）
function sample(k, vol = 0.9) {
  if (!ready[k] || !ac()) return false;
  playSample(k, vol); return true;
}

// ほかの演出（卵ころがし）からも同じ音を使う
export const fxSoundOn = () => soundOn();
export function fxSample(k, vol = 0.9) { return sample(k, vol); }
export function fxStop() { stopSamples(); }

// 「引く」ボタンを押した瞬間に呼ぶ（iPhoneは操作の中でしか音を出せないため）
export function unlockGachaAudio() {
  const a = ac(); if (!a) return;
  loadSamples();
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
  frame: (k) => { tone(1200, 0.25, 'triangle', 0.07, 0, 3200); if (k !== 'white') tone(600, 0.4, 'sawtooth', 0.06, 0.05, 2400); if (k === 'wind') noise(1.1, 0.35, 1200, 0, 'bandpass'); },
  moon: () => chord(220, [0, 3, 7], 1.0, 'sine', 0.05),
  stepup: (i) => tone(440 * 2 ** ((i * 3) / 12), 0.18, 'square', 0.06),
  giji: (i) => { kick(0, 0.7); tone(300 + i * 120, 0.25, 'sawtooth', 0.06, 0, 900 + i * 200); },
  count: (n) => { if (n) tone(n === 1 ? 1320 : 880, 0.12, 'square', 0.07); else { kick(0, 0.9); chord(523, [0, 4, 7, 12], 0.6, 'sawtooth', 0.05); } },
  premium: () => { for (let i = 0; i < 10; i++) tone(2000 - i * 150, 0.08, 'square', 0.04, i * 0.07); chord(784, [0, 4, 7, 11], 1.2, 'triangle', 0.05, 0.75); },
  win: (lv) => {
    const seq = [0, 4, 7, 12, 16, 19, 24].slice(0, 3 + Math.min(lv, 4));
    seq.forEach((n, i) => tone(523 * 2 ** (n / 12), 0.2, 'square', 0.05, i * 0.08));
    if (lv >= 4) { const t = seq.length * 0.08; chord(523, [0, 4, 7, 12], 0.9, 'sawtooth', 0.035, t); chord(1046, [0, 4, 7], 0.9, 'square', 0.025, t); kick(t, 0.6); }
    if (lv >= 6) { [0, 0.15, 0.3].forEach((d) => kick(1.1 + d, 0.6)); chord(784, [0, 4, 7, 12], 1.2, 'sawtooth', 0.04, 1.2); }
  },
};

// ダウンロードした音を、それぞれの場面に割り当てる（読み込み前は上の合成音のまま）
// 戻り値 true＝ファイルの音だけ鳴らす、'both'＝合成音も重ねる
const SAMPLE_MAP = {
  hold: (lv) => (lv >= 4 ? sample('kiran1') : sample('kiran2', 0.8)) && 'both',
  step: (lv) => (lv >= 4 ? sample('shakin', 0.8) : sample('nyu', 0.9)) && 'both',
  cutin: () => sample('scene', 0.8) && sample('shakin', 0.7),
  thunder: () => sample('gusa', 0.9) && 'both',
  fall: () => sample('pyun'),
  slam: () => sample('taiko') && 'both',
  siren: () => sample('quiz', 0.8),
  heart: () => sample('heartbeat', 1),
  pushReady: () => sample('quiz', 0.6) && 'both',
  push: (kind) => (kind === 'rainbow' ? sample('pokyun') : kind === 'red' ? sample('taiko') : sample('bishi')) && 'both',
  spin: () => sample('drumroll', 0.7),
  fake: () => sample(rnd() < 0.5 ? 'tenten' : 'shock', 0.8),
  frame: (k) => (k === 'wind' ? sample('hirameku') && sample('kiran1', 0.7) : sample(k === 'red' ? 'kiran1' : 'chirin', 0.8)) && 'both',
  moon: () => sample('chirin', 0.9) && 'both',
  stepup: (i) => (i >= 5 ? sample('levelup', 0.7) : false),
  giji: () => sample('taiko', 0.9) && 'both',
  count: (n) => (n === 0 ? sample('baan', 0.9) && 'both' : false),
  premium: () => sample('kiran1') && 'both',
  win: (lv) => {
    if (lv >= 5) return sample('fanfare') && sample('cheer', 0.9) && 'both';
    if (lv >= 3) return sample('levelup', 0.9) && sample('donpafu', 0.8);
    if (lv >= 1) return sample('hirameku', 0.8) && 'both';
    return sample('tenten', 0.7);
  },
};
for (const [k, fn] of Object.entries(SAMPLE_MAP)) {
  const synth = SFX[k];
  SFX[k] = (...a) => { const r = fn(...a); if (r !== true) synth(...a); };
}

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
    <div class="gfx-bg"></div><div class="gfx-moon" aria-hidden="true"></div><div class="gfx-rays"></div><div class="gfx-speed"></div>
    <canvas class="gfx-confetti"></canvas>
    <div class="gfx-flock"></div>
    <svg class="gfx-bolt" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><polyline points=""/><polyline class="core" points=""/><polyline class="b2" points=""/><polyline class="b2 core" points=""/><polyline class="b3" points=""/><polyline class="b3 core" points=""/></svg>
    <div class="gfx-stage">
      <div class="gfx-hold"><span></span><span></span><span></span><span></span></div>
      <div class="gfx-orb lv-white"><div class="gfx-orb-shine"></div><div class="gfx-orb-face"></div></div>
      <div class="gfx-step"></div>
    </div>
    <div class="gfx-red" aria-hidden="true"><div class="gfx-red-text"></div></div>
    <div class="gfx-stepup" aria-hidden="true"><div class="gfx-stepup-box"><div class="gfx-stepup-face"></div><div class="gfx-stepup-label"></div></div></div>
    <div class="gfx-giji" aria-hidden="true"></div>
    <div class="gfx-count" aria-hidden="true"></div>
    <div class="gfx-black" aria-hidden="true"><div class="gfx-black-title"></div></div>
    <div class="gfx-wind" aria-hidden="true"><i></i><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div>
    <div class="gfx-frame" aria-hidden="true"></div>
    <div class="gfx-heat" aria-live="polite"><div class="gfx-heat-label">期待度</div><div class="gfx-heat-bar"><i></i></div><div class="gfx-heat-text">しずか…</div></div>
    <div class="gfx-tap" hidden><button type="button" class="gfx-tap-btn"></button><div class="gfx-tap-gauge"><i></i></div><div class="gfx-tap-hint"></div></div>
    <div class="gfx-hand" aria-hidden="true">${HAND_SVG}</div>
    <div class="gfx-push"><div class="gfx-push-label">ボタンを押せ!!</div><button class="gfx-push-btn" type="button">PUSH</button></div>
    <div class="gfx-cutin"><div class="gfx-cutin-band"><div class="gfx-cutin-face"></div><div class="gfx-cutin-text"></div></div></div>
    <div class="gfx-final"><div class="gfx-final-pose"></div><div class="gfx-final-sub"></div><div class="gfx-final-text"></div></div>
    <div class="gfx-flash"></div>
    <div class="gfx-ui">
      <button class="gfx-sound" type="button"></button>
      <button class="gfx-skip" type="button">スキップ ≫</button>
    </div>`;
  document.body.appendChild(el);
  mount(el.querySelector('.gfx-orb-face'), pose('lean'));
  mount(el.querySelector('.gfx-cutin-face'), pose('peace'));
  mount(el.querySelector('.gfx-stepup-face'), pose('peace'));

  const $ = (s) => el.querySelector(s);
  const orb = $('.gfx-orb');
  const step = $('.gfx-step');
  let skipped = false; let stopConfetti = () => {};
  const timers = new Set();
  const wait = (ms) => new Promise((res) => {
    if (skipped) return res();
    const t = setTimeout(() => { timers.delete(t); res(); }, reduced ? ms * 0.6 : ms * PACE); timers.add(t);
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

  // ---- 期待度メーター ----
  let heat = 0;
  const heatCap = HEAT_CAP[plan.final];
  // 序盤は「熱い!」まで、中盤で「超激アツ」まで、「確定」は最後（またはプレミア）だけ → だんだん上がる
  let heatCeil = 2;
  const raiseCeil = (n) => { heatCeil = Math.max(heatCeil, n); };
  const setHeat = (n) => {
    const v = Math.min(Math.max(n, heat), heatCap, heatCeil);
    if (v === heat) return;
    heat = v;
    const box = $('.gfx-heat');
    box.dataset.heat = HEAT_KEY[v];
    $('.gfx-heat-bar i').style.width = `${(v / 5) * 100}%`;
    $('.gfx-heat-text').textContent = HEAT_LABEL[v];
    box.classList.remove('up'); void box.offsetWidth; box.classList.add('up');
    SFX.stepup(v + 1);
  };

  // ---- 自分でさわる演出（押さなくても少し待てば進む） ----
  // mode: 'start'（タップでスタート）／'renda'（連打でゲージ）／'open'（3回たたいて開ける）
  const tapGate = (mode) => new Promise((res) => {
    if (skipped) return res();
    const box = $('.gfx-tap'); const btn = $('.gfx-tap-btn'); const gauge = $('.gfx-tap-gauge i');
    const conf = {
      start: { label: '▶ タップでスタート!', hint: 'ガチャを回そう', need: 1, auto: 4500 },
      renda: { label: '連打!!', hint: 'たくさんたたいてゲージをためろ!', need: 10, auto: 5000 },
      open: { label: 'タップで開けろ!!', hint: 'あと3回', need: 3, auto: 5000 },
    }[mode];
    el.classList.add('tapping');
    box.hidden = false; box.className = `gfx-tap on tap-${mode}`; btn.textContent = conf.label;
    $('.gfx-tap-hint').textContent = conf.hint; gauge.style.width = '0%';
    let count = 0; let finished = false; let fill = 0;
    const end = () => {
      if (finished) return; finished = true; clearTimeout(auto); clearInterval(tick); timers.delete(auto);
      box.className = 'gfx-tap'; box.hidden = true; btn.onclick = null; el.classList.remove('tapping'); res();
    };
    const hit = (e) => {
      e?.stopPropagation(); if (finished) return;
      count++; fill = Math.min(100, Math.max(fill, (count / conf.need) * 100)); gauge.style.width = `${fill}%`;
      if (navigator.vibrate) navigator.vibrate(mode === 'renda' ? 15 : 40);
      if (mode === 'open') {
        orb.classList.remove('crack1', 'crack2'); if (count < 3) orb.classList.add(`crack${count}`);
        $('.gfx-tap-hint').textContent = count < 3 ? `あと${3 - count}回` : '！！';
        SFX.giji(count + 1); shake();
      } else if (mode === 'renda') { if (!sample('tap', 0.9)) SFX.tick(); if (count % 3 === 0) shake(); } else { SFX.push('white'); flash(false); }
      if (count >= conf.need) setTimeout(end, mode === 'start' ? 150 : 300);
    };
    btn.onclick = hit;
    // 押さなくてもゲージは少しずつたまる
    const tick = setInterval(() => { if (mode !== 'start') { fill = Math.min(100, fill + 2.2); gauge.style.width = `${fill}%`; if (fill >= 100) end(); } }, 100);
    const auto = setTimeout(end, reduced ? 2000 : conf.auto); timers.add(auto);
  });

  // 入賞時フラッシュ（画面のふちが光る。風つきは超激アツ）
  const frameFlash = async (kind) => {
    const f = $('.gfx-frame'); f.className = `gfx-frame on fr-${kind}`; SFX.frame(kind);
    setHeat({ white: 1, red: 3, wind: 5 }[kind]);
    if (kind === 'wind') { $('.gfx-wind').classList.add('on'); shake(); }
    await wait(kind === 'wind' ? 1300 : 900);
    f.className = 'gfx-frame'; $('.gfx-wind').classList.remove('on');
  };
  // 背景が夜空と月に変わる（このあとずっと）
  const moonBg = async () => { el.classList.add('moon'); SFX.moon(); showStep('月が出た…', 'scan'); setHeat(2); await wait(1100); };
  // ステップアップ予告（わくの色：白 青 緑 赤 金）
  const stepUp = async (last) => {
    const box = $('.gfx-stepup'); const cols = ['', 'white', 'blue', 'green', 'red', 'gold'];
    box.classList.add('on');
    for (let i = 1; i <= last; i++) {
      box.dataset.col = cols[i]; $('.gfx-stepup-label').textContent = `STEP ${i}`;
      mount($('.gfx-stepup-face'), pose(['', 'relax', 'umbrella', 'coffee', 'peace', 'capsule'][i]));
      box.classList.remove('pop'); void box.offsetWidth; box.classList.add('pop'); SFX.stepup(i);
      await wait(i === last ? 850 : 520);
    }
    setHeat({ 2: 1, 3: 2, 4: 3, 5: 5 }[last] || 0);
    await wait(400);
    box.classList.remove('on', 'pop');
  };
  // 疑似連（×2 ×3 ×4）
  const gijiren = async (n) => {
    const g = $('.gfx-giji');
    for (let i = 2; i <= n; i++) {
      g.textContent = `×${i}`; g.className = `gfx-giji on n${i}`; SFX.giji(i); flash(i >= 4); shake(); setHeat(i - 1);
      await wait(700); g.className = 'gfx-giji'; await wait(120);
    }
  };
  // カウントダウン（stop＝2で止まるガセ）
  const countdown = async (stop) => {
    const c = $('.gfx-count');
    for (const n of [5, 4, 3, 2, 1]) {
      c.textContent = String(n); c.className = 'gfx-count'; void c.offsetWidth; c.className = 'gfx-count on'; SFX.count(n);
      await wait(430);
      if (stop && n === 2) { c.textContent = '…'; SFX.fake(); setHeat(1); await wait(700); c.className = 'gfx-count'; return; }
    }
    c.textContent = '0'; c.className = 'gfx-count on zero'; SFX.count(0); flash(true); shake(); setHeat(3);
    await wait(850); c.className = 'gfx-count';
  };
  // 暗転 → ドクン → タイトル
  const blackout = async () => {
    const b = $('.gfx-black'); $('.gfx-black-title').textContent = ''; b.className = 'gfx-black on';
    SFX.heart(); await wait(520); SFX.heart(); await wait(560);
    $('.gfx-black-title').textContent = TITLES[Math.floor(rnd() * TITLES.length)];
    b.classList.add('title'); if (!sample('title')) SFX.cutin(); setHeat(3); await wait(1300);
    b.className = 'gfx-black';
  };
  // 先バレ（スタート直後に音が鳴って、画面がピカッ）
  const senbare = async (kind) => {
    playSample(kind === 'low' ? 'low' : 'pokyun');
    el.classList.add('senbare', `sb-${kind}`); flash(true); if (kind === 'low') shake();
    showStep(kind === 'low' ? '先バレ!!!' : '先バレ!!', 'impact'); raiseCeil(kind === 'low' ? 3 : 2); setHeat(kind === 'low' ? 3 : 2);
    await wait(kind === 'low' ? 1800 : 1200);
    el.classList.remove('senbare', `sb-${kind}`);
  };
  // プレミア：フリーズ（画面が急に真っ暗で止まる → プチュン。出たらSSR確定）
  const premium = async () => {
    el.classList.add('freeze'); await wait(900);
    playSample('freezeLong'); await wait(1300);
    el.classList.remove('freeze'); el.classList.add('premium'); SFX.premium(); showStep('！？', 'impact'); raiseCeil(5); setHeat(5); await wait(1400);
    el.classList.remove('premium'); flash(true);
  };

  const flock = async () => {
    setHeat(1);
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
    flash(strong); shake(); SFX.thunder(); setHeat(strong ? 3 : 2);
    await wait(strong ? 900 : 650);
  };
  const cutin = async (lv) => {
    const c = $('.gfx-cutin');
    c.className = `gfx-cutin cl-${LEVELS[lv].key}`;
    $('.gfx-cutin-text').textContent = pick(CUTIN_TEXT[lv]);
    mount($('.gfx-cutin-face'), pose(pick(['peace', 'capsule', 'coffee', 'umbrella', 'relax'])));
    void c.offsetWidth; c.classList.add('on'); SFX.cutin(); setHeat([0, 1, 1, 2, 3, 4, 5][lv]);
    await wait(1300); c.classList.remove('on');
    await wait(150);
  };

  // 保留変化：4つ目のランプが色つきに変わる
  const holdChange = async (lv) => {
    const last = el.querySelectorAll('.gfx-hold span')[3];
    last.className = `on hold-${LEVELS[lv].key} pop`; SFX.hold(lv); setHeat([0, 1, 1, 2, 3, 5, 5][lv]);
    showStep(pick(['保留変化!', '保留反応!', '予兆発生!']));
    await wait(900);
  };
  // うさぎが落ちてくる（fake=途中で止まって戻る）
  const hand = async (fake) => {
    const h = $('.gfx-hand');
    h.className = `gfx-hand ${fake ? 'fake' : 'drop'}`; SFX.fall();
    await wait(fake ? 500 : 420);
    if (fake) { SFX.fake(); await wait(900); h.className = 'gfx-hand'; return; }
    flash(true); shake(); SFX.slam(); setHeat(3); if (navigator.vibrate) navigator.vibrate([80, 40, 160]);
    await wait(1100); h.classList.add('up'); await wait(300); h.className = 'gfx-hand';
  };
  // 画面全体が真っ赤になる「激熱」
  const redAlert = async () => {
    const r = $('.gfx-red');
    $('.gfx-red-text').textContent = pick(plan.final >= 3 ? HOT_TEXT : ALERT_TEXT);
    r.classList.add('on'); el.classList.add('is-red'); setHeat(4);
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
      box.classList.add('pressed'); flash(true); shake(); SFX.push(kind); if (kind === 'rainbow') raiseCeil(5); setHeat({ white: 3, red: 4, rainbow: 5 }[kind]);
      if (navigator.vibrate) navigator.vibrate(kind === 'white' ? 120 : [60, 30, 60, 30, 200]);
      wait(700).then(() => { box.className = 'gfx-push'; res(); });
    };
    btn.onclick = (e) => { e.stopPropagation(); press(); };
    const auto = setTimeout(press, reduced ? 1500 : 3000); timers.add(auto);
  });
  // 全回転
  const fullSpin = async () => {
    el.classList.add('spin'); showStep('全回転!!', 'impact'); raiseCeil(5); setHeat(5);
    SFX.spin(); await wait(1600); el.classList.remove('spin');
  };

  const run = async () => {
    el.classList.add('in');
    setLevel(0); orb.classList.remove('bump');
    await tapGate('start');
    if (plan.premium) await premium();
    else if (plan.senbare) await senbare(plan.senbare);
    if (plan.frame) await frameFlash(plan.frame);
    showStep(LEVEL_TEXT[0]);
    // 保留ランプが1つずつ点く
    for (const s of el.querySelectorAll('.gfx-hold span')) { s.classList.add('on'); SFX.tick(); await wait(140); }
    await wait(300);
    if (plan.hold) await holdChange(plan.hold);
    if (plan.moon) await moonBg();
    if (plan.flock) await flock();
    if (plan.stepup) await stepUp(plan.stepup);
    if (plan.giji) await gijiren(plan.giji);
    if (plan.count) await countdown(plan.count === 'stop');
    if (plan.black) await blackout();
    if (plan.renda) { showStep('連打チャンス!!', 'impact'); await tapGate('renda'); raiseCeil(3); setHeat(3); flash(true); }
    raiseCeil(3);
    // 昇格：1段ずつ上げる。途中にカットインと雷、最後の手前で大きな演出
    const cuts = plan.cutins.slice();
    let thunders = plan.thunder;
    for (let lv = 1; lv <= plan.final; lv++) {
      const isLast = lv === plan.final;
      if (lv >= 3 && thunders > 0 && (lv === 3 || isLast)) { await thunder(lv >= 5); thunders--; }
      if (isLast) {
        raiseCeil(4);
        if (plan.hand === 'drop') await hand(false);
        if (plan.red) await redAlert();
        if (plan.push) await pushButton(plan.push);
      }
      if (cuts.length && (isLast || (lv >= 2 && chance(0.5)))) await cutin(cuts.shift());
      showStep(LEVEL_TEXT[lv], lv >= 5 ? 'impact' : lv >= 3 ? 'slash' : 'scan');
      setLevel(lv); flash(lv >= 5); SFX.step(lv);
      raiseCeil([2, 2, 2, 4, 4, 5, 5][lv]); setHeat([0, 1, 2, 3, 4, 5, 5][lv]);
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
    // 最後は自分で玉をたたいて開ける
    showStep('…!!', 'impact'); if (heat >= 2) sample('drumroll', 0.8); await tapGate('open'); stopSamples();
    orb.classList.remove('crack1', 'crack2');
    raiseCeil(5); setHeat([1, 1, 2, 3, 4, 5, 5][plan.final]);
    // 大当たり表示
    const lv = plan.final;
    el.classList.add('finale'); orb.classList.add('burst'); flash(lv >= 4);
    step.classList.remove('on');
    $('.gfx-final').className = `gfx-final fl-${LEVELS[lv].key}`;
    $('.gfx-final-sub').textContent = lv >= 6 ? '虹 ＝ SSR確定' : lv === 5 ? '金 ＝ SSR確定' : `${LEVELS[lv].name}保留`;
    $('.gfx-final-text').textContent = FINAL_TEXT[best] || '';
    // 結果に合わせたポーズ（SSR＝ピース、SR＝カプセル、R＝コーヒー、N＝寝そべり）
    mount($('.gfx-final-pose'), pose({ SSR: 'peace', SR: 'capsule', R: 'coffee', N: 'relax' }[best] || 'peace'));
    $('.gfx-final').classList.add('on');
    stopConfetti = confetti($('.gfx-confetti'), lv, reduced);
    SFX.win(lv);
    await wait(lv >= 5 ? 2200 : lv >= 3 ? 1700 : 1200);
  };

  return new Promise((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return; done = true; skipped = true; stopSamples();
      timers.forEach(clearTimeout); stopConfetti();
      el.classList.add('out'); setTimeout(() => el.remove(), 250);
      resolve(plan);
    };
    $('.gfx-skip').onclick = (e) => { e.stopPropagation(); finish(); };
    run().then(finish, (e) => { console.error('gacha fx', e); finish(); });
  });
}
