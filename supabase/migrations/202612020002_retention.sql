-- Run after enabling Supabase Cron (pg_cron).
select cron.schedule('seatscout-retention', '41 3 * * *', 'select public.seatscout_retention()');
