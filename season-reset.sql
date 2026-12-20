-- Bays De Noc Ice Report: clear all reports every July 1 (new season).
-- Paste into Supabase > SQL Editor > New query and press Run. Safe to run again.

create extension if not exists pg_cron;

-- Remove an older copy of this job if there is one.
select cron.unschedule(jobid) from cron.job where jobname = 'bdn-season-reset';

-- Every July 1 at 9:00 UTC (5 AM Eastern): delete every report.
select cron.schedule('bdn-season-reset', '0 9 1 7 *', $$ delete from public.reports $$);

-- To check it's scheduled:  select jobname, schedule, active from cron.job;
-- To see past runs:          select * from cron.job_run_details order by start_time desc limit 5;
