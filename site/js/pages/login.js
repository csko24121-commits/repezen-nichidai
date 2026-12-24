import { sb, html, mount, sunLogo, avatarSVG, toast, busy } from '../lib.js';
import { APP_NAME, APP_TAGLINE, ALLOWED_DOMAIN, ENABLE_EMAIL_LOGIN } from '../config.js';

export async function render(app) {
  const err = sessionStorage.getItem('login_error');
  sessionStorage.removeItem('login_error');
  mount(app, html`
    <section class="hero">
      <div class="welcome-art" aria-hidden="true">
        ${avatarSVG({ avatar_skin: "skin_animal_rabbit" }, 60)}
        ${sunLogo(76)}
        ${avatarSVG({ avatar_skin: "skin_animal_fox" }, 60)}
      </div>
      <h1>${APP_NAME}</h1>
      <p class="tagline">${APP_TAGLINE}</p>
      <ul class="hero-points">
        <li>投稿や1対1のチャットで日大生と話す</li>
        <li>公式シラバスから自分の時間割を作る</li>
        <li>ポイントで動物アバターや着せ替えを集める</li>
      </ul>
      ${err ? html`<div class="alert">ログインできませんでした。<b>@${ALLOWED_DOMAIN}</b> のアカウント（NUメール）でログインしてください。</div>` : ''}
      <button class="btn big google" id="login">
        <svg width="20" height="20" viewBox="0 0 48 48" aria-hidden="true"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/></svg>
        NUメールでログイン
      </button>
      ${ENABLE_EMAIL_LOGIN ? html`
        <form class="email-login" id="ef">
          <p class="muted small">またはNUメールにログイン用リンクを送る</p>
          <div class="row"><input name="email" type="email" required placeholder="xxxx00000@${ALLOWED_DOMAIN}" autocomplete="email"><button class="btn small" type="submit">送る</button></div>
        </form>` : ''}
      <p class="muted small">@${ALLOWED_DOMAIN} のGoogleアカウントだけ使えます。<br>メールアドレスが他の人に表示されることはありません。</p>
      <p class="muted small">※ ${APP_NAME}は学生による<b>非公式</b>サービスで、日本大学とは関係ありません。<br><a href="#/terms">利用規約・プライバシーポリシー</a></p>
    </section>`);

  app.querySelector('#login').onclick = async () => {
    const { error } = await sb.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: location.origin + location.pathname,
        queryParams: { hd: ALLOWED_DOMAIN, prompt: 'select_account' },
      },
    });
    if (error) toast('ログインを開始できませんでした：' + error.message, 'error');
  };

  const ef = app.querySelector('#ef');
  if (ef) ef.onsubmit = async (e) => {
    e.preventDefault();
    const email = ef.elements.email.value.trim().toLowerCase();
    if (!email.endsWith('@' + ALLOWED_DOMAIN)) { toast(`@${ALLOWED_DOMAIN} のアドレスを入れてください`, 'error'); return; }
    await busy(ef.querySelector('button'), async () => {
      const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: location.origin + location.pathname } });
      if (error) return toast('送れませんでした：' + error.message, 'error');
      toast('NUメールにログイン用リンクを送りました。同じブラウザで開いてください');
    });
  };
}
