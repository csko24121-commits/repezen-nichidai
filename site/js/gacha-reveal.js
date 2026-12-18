import { html, mount, icon, itemPreview, rarityTag } from './lib.js';

const PHASES = [
  { id: 'start', label: '始動', duration: 1700 },
  { id: 'reach', label: 'リーチ', duration: 1550 },
  { id: 'blackout', label: '暗転', duration: 1050 },
  { id: 'gold', label: '金演出', duration: 1700 },
  { id: 'freeze', label: 'フリーズ', duration: 2100 },
  { id: 'rainbow', label: '虹演出', duration: 2300 },
];
const STAGE_COUNT = { N: 1, R: 2, SR: 4, SSR: 6 };
const RARITIES = ['SSR', 'SR', 'R', 'N'];
const FRAGMENT_ANGLES = [8, 27, 47, 68, 91, 113, 138, 159, 183, 202, 225, 244, 266, 289, 313, 336];

export function gachaSequence(results) {
  const best = RARITIES.find((rarity) => results.some((result) => result.rarity === rarity)) || 'N';
  return { best, phases: PHASES.slice(0, STAGE_COUNT[best]) };
}

export function showGachaResult(results, equipped = {}) {
  const { best, phases } = gachaSequence(results);
  const dialog = document.createElement('dialog');
  dialog.className = 'gacha-reveal';
  dialog.setAttribute('aria-labelledby', 'gacha-reveal-title');
  document.body.append(dialog);

  let timer;
  let revealed = false;
  let dismissed = false;

  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    clearTimeout(timer);
    if (dialog.open) dialog.close();
    dialog.remove();
  };
  dialog.addEventListener('close', dismiss);
  dialog.addEventListener('cancel', (event) => {
    if (revealed) return;
    event.preventDefault();
    reveal();
  });

  function reveal() {
    if (revealed || dismissed) return;
    revealed = true;
    clearTimeout(timer);
    dialog.classList.remove('gacha-reveal--cinematic');
    dialog.dataset.resultRarity = best;
    mount(dialog, html`
      <header class="gacha-reveal-header">
        <h3 id="gacha-reveal-title" tabindex="-1">ガチャの結果</h3>
        <span>${results.length}個</span>
      </header>
      <div class="gacha-result">
        ${results.map((r) => html`
          <div class="shop-item result-item rar-bg-${RARITIES.includes(r.rarity) ? r.rarity : 'N'}">
            <div class="shop-prev">${itemPreview(r.item, equipped)}</div>
            ${rarityTag(r.rarity)}
            <div class="shop-name">${r.item?.name || r.code}</div>
            ${r.dup ? html`<span class="muted small">かぶり +10pt</span>` : html`<span class="new-tag">NEW</span>`}
          </div>`)}
      </div>
      <div class="gacha-reveal-actions">
        <a class="gacha-reveal-link" href="#/room">マイルーム</a>
        <a class="gacha-reveal-link" href="#/shop">ショップ</a>
        <button type="button" class="btn" id="gacha-reveal-done">閉じる</button>
      </div>`);
    dialog.querySelectorAll('button, a').forEach((control) => control.addEventListener('click', dismiss));
    if (dialog.open) dialog.querySelector('#gacha-reveal-title').focus({ preventScroll: true });
  }

  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    reveal();
    dialog.showModal();
    dialog.querySelector('#gacha-reveal-done').focus();
    return dismiss;
  }

  dialog.classList.add('gacha-reveal--cinematic');
  mount(dialog, html`
    <header class="gacha-reveal-header">
      <h3 id="gacha-reveal-title">ガチャ演出</h3>
      <button type="button" class="gacha-reveal-skip">スキップ</button>
    </header>
    <div class="gacha-stage" data-phase="start">
      <div class="gacha-stage-world" aria-hidden="true">
        <div class="gacha-stage-rays"></div>
        <div class="gacha-stage-ring"></div>
        <div class="gacha-stage-fragments">
          ${FRAGMENT_ANGLES.map((angle) => html`<span style="--angle: ${angle}deg"></span>`)}
        </div>
      </div>
      <div class="gacha-stage-content">
        <div class="gacha-stage-rail" aria-hidden="true">
          ${['star', 'gacha', 'gift'].map((symbol) => html`<span class="gacha-reel">${icon(symbol, 64)}</span>`)}
        </div>
        <p class="gacha-stage-label" role="status"></p>
        <div class="gacha-stage-lights" aria-hidden="true">
          ${PHASES.map(() => html`<span></span>`)}
        </div>
      </div>
      <div class="gacha-stage-shutters" aria-hidden="true"></div>
    </div>`);
  const stage = dialog.querySelector('.gacha-stage');
  const label = dialog.querySelector('.gacha-stage-label');
  const lights = dialog.querySelectorAll('.gacha-stage-lights span');
  const skip = dialog.querySelector('.gacha-reveal-skip');
  skip.addEventListener('click', reveal);
  dialog.showModal();
  skip.focus();

  const advance = (index) => {
    if (dismissed || revealed) return;
    const phase = phases[index];
    if (!phase) return reveal();
    stage.dataset.phase = phase.id;
    stage.style.setProperty('--gacha-phase-duration', `${phase.duration}ms`);
    label.textContent = phase.label;
    lights[index].classList.add('lit');
    timer = setTimeout(() => advance(index + 1), phase.duration);
  };
  advance(0);
  return dismiss;
}
