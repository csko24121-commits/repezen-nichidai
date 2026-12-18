# レペゼン日大

日大生のたまり場（非公式）。掲示板・時間割・ランダムチャット・ポイントとアバター。

- サイト: https://repezen-nichidai.netlify.app
- サイト本体: `site/`（Netlifyで公開）
- データベース定義: `supabase/schema.sql`
- 最初の公開手順: `docs/セットアップ手順.md`
- Claudeに改良を頼むときのルール: `CLAUDE.md`

## 改良のしかた（大事）

- お試し版（devの中身）：https://dev--repezen-nichidai.netlify.app （無料。データベースは本番と同じなので、試しの投稿はあとで消す）
- 改良はすべて **`dev` ブランチ**で行います。`dev` を更新してもサイトは変わりません
- 全部できたら `dev` を `main` に取り込むと、その1回だけサイトが更新されます（Netlifyの無料枠を節約するため）
- Claudeに頼むときは「GitHubの csko24121-commits/repezen-nichidai の dev ブランチで〇〇を改良して」と伝えてください
