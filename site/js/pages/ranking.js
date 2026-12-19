// シーズンランキング（毎月1日にリセット。その月にもらったポイントで競う）
import { sb, state, html, mount, icon, userChip, getProfiles } from '../lib.js';

let tab = 'people';

export async function render(app) {
  const { data, error } = await sb.rpc('season_ranking');
  if (error) throw error;
  const people = await getProfiles((data.top || []).map((t) => t.id));
  const medal = (n) => (n === 1 ? '🥇' : n === 2 ? '🥈' : n === 3 ? '🥉' : n);

  const draw = () => {
    mount(app, html`
      <div class="page-head"><a class="back" href="#/play">${icon('back')}</a><h2>${data.month}のランキング</h2></div>
      <p class="muted small">その月にもらったポイントの合計で競います。毎月1日にリセット。</p>
      <section class="card my-rank">
        ${data.me ? html`<div>あなたは <b class="big-rank">${data.me.rank}位</b>（${data.me.score}pt）</div>`
          : html`<div>今月はまだポイントがありません。ホームで投稿や返信をすると貯まります。</div>`}
      </section>
      <div class="seg wide">
        <button data-tab="people" class="${tab === 'people' ? 'on' : ''}">個人</button>
        <button data-tab="faculty" class="${tab === 'faculty' ? 'on' : ''}">学部対抗</button>
      </div>
      <div class="list rank-list">
        ${tab === 'people'
          ? ((data.top || []).length ? data.top.map((t) => html`
              <div class="rank-row ${t.id === state.me.id ? 'me' : ''}">
                <span class="rank-no">${medal(t.rank)}</span>
                ${userChip(people[t.id], { sub: true })}
                <b class="rank-score">${t.score}pt</b>
              </div>`) : html`<p class="muted center">まだだれもいません</p>`)
          : (data.faculties || []).map((f, i) => html`
              <div class="rank-row ${f.id === state.me.faculty_id ? 'me' : ''}">
                <span class="rank-no">${f.score > 0 ? medal(i + 1) : '-'}</span>
                <div class="rank-main"><b>${f.name}</b><span class="muted small">参加 ${f.members}人</span></div>
                <b class="rank-score">${f.score}pt</b>
              </div>`)}
      </div>`);
    app.querySelectorAll('[data-tab]').forEach((b) => { b.onclick = () => { tab = b.dataset.tab; draw(); }; });
  };
  draw();
}
