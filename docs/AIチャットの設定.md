# ペゼとおしゃべり（AIチャット）の設定

AIは Cloudflare Workers AI の無料枠（1日10,000ニューロン）を使います。**Cloudflareにカードを登録しなければ、枠を使い切っても止まるだけで、お金はかかりません。**

## しくみ
画面（`site/js/pages/ai.js`）→ Supabase の Edge Function（`supabase/functions/peze-chat/index.ts`）→ Cloudflare のAI

- 会話は保存しない。回数だけを `ai_chat_usage` に記録（1人1日20回、全員で1日400回まで）
- 「死にたい」などの言葉があるときは、AIを使わず、決まった文で相談窓口を案内する
- 鍵が入っていないときは「準備中」と表示される

## 鍵の入れ方（運営が自分で行う。チャットやGitHubに貼らない）
1. https://dash.cloudflare.com/sign-up で無料アカウントを作る（カードは登録しない）
2. 左メニューの Workers AI →「Use REST API」
3. 「Create a Workers AI API Token」→「Create API Token」で鍵をコピー。同じ画面の Account ID もコピー
4. Supabase → プロジェクト → Edge Functions → Secrets に、次の2つを足す
   - `CF_ACCOUNT_ID` … Account ID
   - `CF_API_TOKEN` … 鍵

## 止めたいとき
Secrets の `CF_API_TOKEN` を消すと「準備中」に戻ります。

## 公開するとき（いまは入口をかくしている）
1. 鍵を入れて、お試し版の `#/ai` で話せることを確かめる
2. `site/js/pages/chat.js` の `SHOW_AI` を `true` にする
3. **必ず同時に**、規約（`site/js/pages/terms.js`）に次の2つを戻す
   - 「集める情報と使い方」に足す行：
     `<li><b>ペゼとおしゃべり（AI）</b>：書いた内容は、返事を作るためにAIの会社（Cloudflare, Inc.）のサーバーに送られます。本サービスは会話を保存せず、運営者も見られません。1日に使った回数だけを記録します。本名・連絡先などは書かないでください。AIの返事は、まちがっていることがあります。</li>`
   - 「第三者に渡したり…」のかっこの中：`（法令で求められた場合と、上に書いた「ペゼとおしゃべり」で返事を作るために送る場合を除きます）`
