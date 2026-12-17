// =====================================================================
//  レペゼン日大 設定ファイル
//  セットアップ手順の「ステップ3」で、下の2つを自分のSupabaseの値に書き換えてください。
//  ※ この2つは公開されても大丈夫な値です（データはRLSで守られています）。
//    「service_role」や「secret」と書かれたキーは絶対にここに入れないでください。
// =====================================================================

export const SUPABASE_URL = 'https://bhphomaxhljlzcuezblt.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_e1MVluRrnDPaXG7JtDn9Dg_J75WJCKM';

// サイト名（変えたいときはここだけ書き換えればOK）
export const APP_NAME = 'レペゼン日大';
export const APP_TAGLINE = '日大生のたまり場';

// 登録できるメールアドレスのドメイン
export const ALLOWED_DOMAIN = 'g.nihon-u.ac.jp';

// 予備のログイン方法：NUメールにログイン用リンクを送る
// Googleログインが大学の設定でブロックされたときだけ true にしてください（手順書の「困ったとき」参照）
export const ENABLE_EMAIL_LOGIN = false;

// 運営者の連絡先（利用規約に表示されます）
export const CONTACT = 'お問い合わせ用のメールアドレスやフォームのURLを書いてください';
