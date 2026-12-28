// さわって動かせるペゼまる（ガチャ画面など）
// ・つかんで引っぱれる → はなすと、ばねのように元の場所へ「ぷるん」と戻る
// ・タップ → ぴょんとはねて、ひとことしゃべる。何回も続けてタップすると…？
// ・何もしないときは、ふわふわ揺れる
const LINES = [
  'やっほー！', 'ガチャ引こうよ〜', 'くすぐったい〜', 'なでなでありがと♪', '単位ちょうだい…',
  'レアが出る気がする！', 'きょうも学校えらい！', 'ぷにぷに', 'いいことあるよ', 'テスト、がんばろ',
];
const DIZZY = 'め、目が回る〜〜';

export function makePettable(img, stage) {
  if (!img || !stage) return () => {};
  img.classList.add('pettable');
  img.draggable = false;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

  // 吹き出し
  const bubble = document.createElement('div');
  bubble.className = 'pet-bubble';
  bubble.setAttribute('aria-live', 'polite');
  stage.appendChild(bubble);
  let bubbleTimer = 0;
  const say = (text) => {
    bubble.textContent = text;
    bubble.classList.remove('on'); void bubble.offsetWidth; bubble.classList.add('on');
    clearTimeout(bubbleTimer);
    bubbleTimer = setTimeout(() => bubble.classList.remove('on'), 1800);
  };

  let x = 0, y = 0, vx = 0, vy = 0;     // 元の場所からのずれと速さ
  let rot = 0, sx = 1, sy = 1;           // かたむき・つぶれ
  let spin = 0, spinAt = 0;              // くるっと回る（回り始めた時間）
  let dragging = false, startX = 0, startY = 0, grabX = 0, grabY = 0, downAt = 0, moved = 0;
  let lastLine = -1, taps = [];
  let t = 0, raf = 0;

  // 動ける範囲（ステージの中、少しはみ出すとゴムのように重くなる）
  const limits = () => {
    const s = stage.getBoundingClientRect();
    return { mx: s.width * 0.42, my: s.height * 0.36 };
  };
  const rubber = (v, max) => (Math.abs(v) <= max ? v : Math.sign(v) * (max + (Math.abs(v) - max) * 0.25));

  const onDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    e.preventDefault();
    img.setPointerCapture?.(e.pointerId);
    dragging = true; moved = 0; downAt = performance.now();
    startX = e.clientX; startY = e.clientY; grabX = x; grabY = y;
    sx = 1.06; sy = 0.94;   // つかんだ瞬間、むにっ
    img.classList.add('grabbing');
  };
  const onMove = (e) => {
    if (!dragging) return;
    const { mx, my } = limits();
    const dx = e.clientX - startX, dy = e.clientY - startY;
    moved = Math.max(moved, Math.hypot(dx, dy));
    const nx = rubber(grabX + dx, mx), ny = rubber(grabY + dy, my);
    vx = nx - x; vy = ny - y;
    x = nx; y = ny;
  };
  const onUp = () => {
    if (!dragging) return;
    dragging = false;
    img.classList.remove('grabbing');
    const quick = performance.now() - downAt < 350;
    if (moved < 8 && quick) tap();
    else if (moved > 40) say(Math.abs(vx) + Math.abs(vy) > 25 ? 'わ〜〜っ！' : 'ひっぱらないで〜');
  };

  function tap() {
    const now = performance.now();
    taps = taps.filter((tt) => now - tt < 1500); taps.push(now);
    vy -= reduce ? 6 : 16;            // ぴょん
    sx = 0.86; sy = 1.14;
    if (spinAt) return;               // 回っている間は、しゃべらない
    if (taps.length >= 5) {           // 連続タップで、くるっと2回転して目が回る
      taps = [];
      if (!reduce) spinAt = now;
      say(DIZZY);
      return;
    }
    let i; do { i = Math.floor(Math.random() * LINES.length); } while (i === lastLine && LINES.length > 1);
    lastLine = i;
    say(LINES[i]);
  }

  img.addEventListener('pointerdown', onDown);
  img.addEventListener('pointermove', onMove);
  img.addEventListener('pointerup', onUp);
  img.addEventListener('pointercancel', onUp);

  function frame() {
    if (!img.isConnected) { stop(); return; }
    raf = requestAnimationFrame(frame);
    t += 1;
    if (!dragging) {
      // ばねで元の場所へ（少し行きすぎて、ぷるんと戻る）
      vx += -x * 0.09; vy += -y * 0.09;
      vx *= 0.82; vy *= 0.82;
      x += vx; y += vy;
      if (Math.abs(x) < 0.05 && Math.abs(vx) < 0.05) { x = 0; vx = 0; }
      if (Math.abs(y) < 0.05 && Math.abs(vy) < 0.05) { y = 0; vy = 0; }
    }
    // かたむき：動いている向きに
    const targetRot = Math.max(-0.5, Math.min(0.5, (dragging ? vx * 0.04 : vx * 0.05) + x * 0.0015));
    rot += (targetRot - rot) * 0.25;
    // つぶれ：ばねで1に戻る
    sx += (1 - sx) * 0.18; sy += (1 - sy) * 0.18;
    // くるっと回る
    if (spinAt) {
      const k = Math.min(1, (performance.now() - spinAt) / 1100);
      spin = (1 - (1 - k) ** 3) * Math.PI * 4;   // ちょうど2回転で止まる
      if (k >= 1) { spinAt = 0; spin = 0; }
    }
    // 何もしないときは、ふわふわ
    const idle = (!dragging && !reduce && Math.abs(x) + Math.abs(y) < 1) ? Math.sin(t / 26) : 0;
    const bobY = idle * 4, bobR = idle * 0.03;
    img.style.transform = `translate(${x.toFixed(1)}px, ${(y + bobY).toFixed(1)}px) rotate(${(rot + bobR + spin).toFixed(3)}rad) scale(${sx.toFixed(3)}, ${sy.toFixed(3)})`;
    bubble.style.transform = `translate(calc(-50% + ${(x * 0.9).toFixed(1)}px), ${(y * 0.9).toFixed(1)}px)`;
  }
  raf = requestAnimationFrame(frame);

  function stop() {
    cancelAnimationFrame(raf);
    clearTimeout(bubbleTimer);
    img.removeEventListener('pointerdown', onDown);
    img.removeEventListener('pointermove', onMove);
    img.removeEventListener('pointerup', onUp);
    img.removeEventListener('pointercancel', onUp);
    bubble.remove();
  }
  return stop;
}
