-- =====================================================================
--  レペゼン日大 自動お掃除の設定（schema.sql の後に実行）
--  30日より古いチャットを毎日自動で削除します。
--  ※ もしエラーが出たら、Supabase の「Database → Extensions」（または「Integrations → Cron」）で
--    「pg_cron」をオンにしてから、もう一度実行してください。
-- =====================================================================

create extension if not exists pg_cron;

-- 毎日 日本時間の朝4時（UTC 19時）に実行
select cron.schedule(
  'nichitama-cleanup-old-chats',
  '0 19 * * *',
  $$ select public.cleanup_old_chats(); $$
);
