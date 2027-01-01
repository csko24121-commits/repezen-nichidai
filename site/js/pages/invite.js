// 友だちを招待（#/invite）
// 自分の招待リンクを大きく出して、LINE・X・コピーで送れるようにする。招待した人の一覧と、もらったポイントも出す
import { sb, state, html, mount, getProfiles, userChip, timeAgo } from '../lib.js';
import { loadInvite, shareBlock, bindShare } from '../invite.js';

export async function render(app) {
  const info = await loadInvite();
  const { data: rows } = await sb.from('invites').select('invitee_id, rewarded, created_at')
    .eq('inviter_id', state.me.id).order('created_at', { ascending: false }).limit(50);
  const list = rows || [];
  const people = list.length ? await getProfiles(list.map((r) => r.invitee_id)) : {};
  const earned = list.filter((r) => r.rewarded).length * 100;

  mount(app, html`
    <div class="inv">
      <section class="inv-hero">
        <img class="inv-peze" src="img/peze-gacha/peace.webp" alt="" decoding="async">
        <div class="inv-hero-text">
          <p class="inv-kicker">友だちを招待</p>
          <h2>友だちを呼ぶと<br><span>100pt</span> もらえる！</h2>
          <p>招待リンクから登録した友だちにも <b>50pt</b>。ガチャやきせかえに使えます。</p>
        </div>
      </section>

      <section class="inv-card" aria-label="あなたの招待リンク">
        <h3>あなたの招待リンク</h3>
        ${shareBlock(info)}
        <p class="muted small">招待コード：<b>${info.code}</b></p>
      </section>

      <section class="inv-stats" aria-label="招待の成果">
        <div><b>${info.invited}</b><span>人が登録</span></div>
        <div><b>${earned}</b><span>pt もらった</span></div>
      </section>

      <section class="inv-card">
        <h3>かんたん3ステップ</h3>
        <ol class="inv-steps">
          <li><b>リンクを送る</b><span>LINEのグループや、インスタのDMに貼るだけ</span></li>
          <li><b>友だちが登録</b><span>日大のメール（@g.nihon-u.ac.jp）でログインして、プロフィールと規約の同意まで</span></li>
          <li><b>ポイントゲット</b><span>あなたに100pt、友だちに50ptが自動で入ります</span></li>
        </ol>
      </section>

      <section class="inv-card">
        <h3>招待した人</h3>
        ${list.length ? html`<div class="list compact">${list.map((r) => html`
          <div class="friend-row">${userChip(people[r.invitee_id], { sub: true })}
            <span class="muted small">${r.rewarded ? '+100pt' : 'ポイントなし（その日の上限）'}・${timeAgo(r.created_at)}</span></div>`)}</div>`
          : html`<p class="muted small">まだいません。最初の1人を招待してみよう！</p>`}
      </section>

      <section class="inv-rules muted small">
        <h3>ルール</h3>
        <ul>
          <li>ポイントが入るのは、登録して7日以内の人が招待リンクを使ったときだけです。</li>
          <li>1人が招待を受けられるのは1回だけです。自分の招待リンクは使えません。</li>
          <li>ポイントがもらえるのは1日10人までです（それ以上も登録はできます）。</li>
          <li>同じ人が複数のアカウントを作るなど、不正な招待を見つけた場合は、ポイントを取り消すことがあります。</li>
        </ul>
      </section>
    </div>`);
  bindShare(app.querySelector('.inv'), info);
}
