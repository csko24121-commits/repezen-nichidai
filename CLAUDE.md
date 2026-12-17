# レペゼン日大 — Claude向けメモ（作業前に必ず読むこと）

日本大学の学生向け・非公式コミュニティサイト。運営は学生2人（プログラミング未経験）。
説明はやさしい日本語で、専門用語には一言説明を添えること。

## 構成
| 役割 | サービス | 場所 |
|---|---|---|
| サイト本体（ビルド不要の静的サイト） | Netlify | `site/` フォルダ → https://repezen-nichidai.netlify.app |
| データベース・ログイン | Supabase（東京） | プロジェクトID `bhphomaxhljlzcuezblt` |
| Googleログイン | Google Cloud | プロジェクト `repezen-nichidai` |

- `site/` … HTML・CSS・JavaScript（ESモジュール、ビルドなし）。`@supabase/supabase-js` はCDNから読み込み
- `site/js/config.js` … SupabaseのURLと Publishable key（公開してよい値）。**secret/service_role キーは絶対に置かない**
- `supabase/schema.sql` … データベースの全定義（テーブル・RLS・関数）。本番に適用済み
- `docs/セットアップ手順.md` … 最初の公開手順

## 守るルール
1. **安全が最優先**：すべてのテーブルでRLSを有効にする。ポイント・購入・マッチング・権限の変更はデータベース関数（security definer）で行い、画面からは直接変更させない。他人のメールアドレスは絶対に表示しない
2. 画面に出すユーザーの文字は必ず `lib.js` の `html\`\`` テンプレート（自動エスケープ）を通す（XSS対策）。`raw()` はユーザーの文字に使わない
3. **データベースの変更は「今のサイトを壊さない形」で**（列やテーブルの追加が基本。削除・名前変更は画面側の更新と同時に）。変更したら `supabase/schema.sql` にも反映する
4. 変更後は、他人の時間割・チャットが見えないか、ポイントを不正に増やせないかを確認する
5. Netlify無料枠は本番公開1回ごとにクレジットを使う（月300、1回15）。**作業はブランチで行い、まとめてから main に入れる**
6. 2人で同時に別の改良をしない（開始前にLINEで一声かける約束）
7. 大学の登録ドメインは `@g.nihon-u.ac.jp`。変える場合は `is_allowed_email` 関数と `config.js` の両方
