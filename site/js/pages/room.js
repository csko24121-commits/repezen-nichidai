// マイルームの編集（家具を選んで、置きたいマスをタップ）
import { sb, state, html, mount, icon, roomView, itemPreview, rarityTag, showError, busy, loadMe, toast, refreshPoints, WALLS, FLOORS } from '../lib.js';
import { bindTimelineComposer } from './questions.js';

export { destroy } from './questions.js';

export async function render(app) {
  const [itemsRes, ownRes] = await Promise.all([
    sb.from('shop_items').select('*').in('category', ['furniture', 'wall', 'floor']).order('sort'),
    sb.from('user_items').select('item_code'),
  ]);
  if (itemsRes.error) throw itemsRes.error;
  const owned = new Set((ownRes.data || []).map((x) => x.item_code));
  const usable = itemsRes.data.filter((i) => (i.price === 0 && !i.gacha_only) || owned.has(i.code));
  const furn = usable.filter((i) => i.category === 'furniture');
  const walls = usable.filter((i) => i.category === 'wall' && WALLS.includes(i.code));
  const floors = usable.filter((i) => i.category === 'floor' && FLOORS.includes(i.code));
  const names = Object.fromEntries(itemsRes.data.map((i) => [i.code, i.name]));

  // 編集中の部屋（保存するまではこの画面の中だけ）
  const saved = state.me.room || {};
  const room = {
    wall: saved.wall || 'wall_cream',
    floor: saved.floor || 'floor_wood',
    items: Array.isArray(saved.items) ? saved.items.map((i) => ({ ...i })) : [],
  };
  let selected = null;   // 選んでいる家具の code
  let dirty = false;

  const draw = () => {
    const placed = new Set(room.items.map((i) => i.code));
    mount(app, html`
      <div class="page-head"><a class="back" href="#/u/${state.me.id}">${icon('back')}</a><h2>マイルームの編集</h2></div>
      <p class="muted small">${selected
        ? html`<b>${names[selected]}</b> を置くマスをタップしてください。${placed.has(selected) ? html`<button class="linklike" id="putAway">しまう</button>` : ''}`
        : '下の家具を選んでから、置きたいマスをタップ。置いた家具をタップすると動かせます。'}</p>
      <div class="card room-card">${roomView(room, { editable: true, selected })}</div>
      <div class="row wrap room-save">
        <span class="muted small">家具 ${room.items.length}/12</span>
        <button class="btn" id="save" ${dirty ? '' : 'disabled'}>保存する</button>
        <button class="btn ghost" id="shareRoom" type="button" ${dirty ? 'disabled' : ''}>ルームを投稿で紹介</button>
      </div>

      <h3 class="section-title">家具（${furn.length}）</h3>
      <div class="furn-grid">
        ${furn.map((i) => html`
          <button type="button" class="furn-item ${selected === i.code ? 'sel' : ''} ${placed.has(i.code) ? 'placed' : ''}" data-pick="${i.code}">
            ${itemPreview(i, {}, 44)}<span>${i.name}</span>${rarityTag(i.rarity)}
          </button>`)}
      </div>
      <h3 class="section-title">壁紙</h3>
      <div class="chips">${walls.map((i) => html`<button type="button" class="chip ${room.wall === i.code ? 'on' : ''}" data-wall="${i.code}">${itemPreview(i)}${i.name}</button>`)}</div>
      <h3 class="section-title">床</h3>
      <div class="chips">${floors.map((i) => html`<button type="button" class="chip ${room.floor === i.code ? 'on' : ''}" data-floor="${i.code}">${itemPreview(i)}${i.name}</button>`)}</div>
      <p class="muted small">家具・壁紙・床はショップやガチャで増やせます。<a href="#/shop">ショップ</a>・<a href="#/gacha">ガチャ</a></p>`);

    app.querySelectorAll('[data-pick]').forEach((b) => {
      b.onclick = () => { selected = selected === b.dataset.pick ? null : b.dataset.pick; draw(); };
    });
    app.querySelectorAll('.room-cell.edit').forEach((c) => {
      c.onclick = () => {
        const x = Number(c.dataset.x); const y = Number(c.dataset.y);
        const here = room.items.find((i) => i.x === x && i.y === y);
        if (!selected) {
          if (here) selected = here.code;   // 置いてある家具を選ぶ
          draw();
          return;
        }
        if (here && here.code !== selected) { toast('そのマスにはもう家具があります', 'error'); return; }
        const cur = room.items.find((i) => i.code === selected);
        if (cur) { cur.x = x; cur.y = y; }
        else {
          if (room.items.length >= 12) { toast('家具は12個まで置けます', 'error'); return; }
          room.items.push({ code: selected, x, y });
        }
        selected = null; dirty = true; draw();
      };
    });
    const pa = app.querySelector('#putAway');
    if (pa) pa.onclick = () => { room.items = room.items.filter((i) => i.code !== selected); selected = null; dirty = true; draw(); };
    app.querySelectorAll('[data-wall]').forEach((b) => { b.onclick = () => { room.wall = b.dataset.wall; dirty = true; draw(); }; });
    app.querySelectorAll('[data-floor]').forEach((b) => { b.onclick = () => { room.floor = b.dataset.floor; dirty = true; draw(); }; });
    bindTimelineComposer(app.querySelector('#shareRoom'), {
      title: 'マイルームを見てください！',
      body: 'プロフィールから部屋が見られます。次に置くならどんな家具がおすすめですか？',
    });
    const sv = app.querySelector('#save');
    sv.onclick = () => busy(sv, async () => {
      const { error } = await sb.rpc('save_room', { p_room: room });
      if (error) return showError(error);
      dirty = false;
      await loadMe();
      toast('マイルームを保存しました');
      await refreshPoints();
      draw();
    });
  };
  draw();
}
