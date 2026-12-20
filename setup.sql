-- Bays De Noc Ice Report: database setup for a free Supabase project.
-- Paste all of this into Supabase > SQL Editor > New query, and press Run.

create table if not exists public.reports (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  bay           text not null check (bay in ('little','big')),
  lat           double precision not null check (lat between 45.3 and 46.3),
  lng           double precision not null check (lng between -87.5 and -86.2),
  access_point  text check (char_length(access_point) <= 80),
  thickness_in  numeric(4,1) check (thickness_in between 0 and 60),
  ice_type      text not null default 'clear' check (ice_type in ('clear','white','mixed','slush')),
  conditions    text[] not null default '{}' check (cardinality(conditions) <= 10),
  travel        text not null default 'foot' check (travel in ('foot','atv','sled','vehicle','none')),
  danger        text not null default 'none' check (danger in ('none','open_water','went_through')),
  notes         text check (char_length(notes) <= 500),
  photo_path    text check (char_length(photo_path) <= 200),
  confirms      int not null default 0,
  flags         int not null default 0
);
create index if not exists reports_bay_time on public.reports (bay, created_at desc);

-- The server stamps the date and time. Nobody can backdate a report or pre-load votes.
create or replace function public.stamp_report() returns trigger language plpgsql as $$
begin
  new.created_at := now();
  new.confirms := 0;
  new.flags := 0;
  return new;
end $$;
drop trigger if exists stamp_report on public.reports;
create trigger stamp_report before insert on public.reports for each row execute function public.stamp_report();

-- Anonymous access: anyone can read and add reports, nobody can edit or delete them.
-- Reports with 3 or more "wrong" flags are hidden.
alter table public.reports enable row level security;
drop policy if exists "read reports" on public.reports;
create policy "read reports" on public.reports for select to anon, authenticated using (flags < 3);
drop policy if exists "add reports" on public.reports;
create policy "add reports" on public.reports for insert to anon, authenticated with check (true);
grant usage on schema public to anon, authenticated;
grant select, insert on public.reports to anon, authenticated;
revoke update, delete on public.reports from anon, authenticated;

-- Confirm / flag a report (the only way counts can change).
create or replace function public.vote_report(rid uuid, kind text) returns void
language sql security definer set search_path = public as $$
  update public.reports
     set confirms = confirms + case when kind = 'confirm' then 1 else 0 end,
         flags    = flags    + case when kind = 'flag'    then 1 else 0 end
   where id = rid and kind in ('confirm','flag');
$$;
revoke all on function public.vote_report(uuid, text) from public;
grant execute on function public.vote_report(uuid, text) to anon, authenticated;

-- Simple flood guard: at most 30 new reports per minute across the whole app.
create or replace function public.flood_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.reports where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many reports right now, try again in a minute';
  end if;
  return new;
end $$;
drop trigger if exists flood_guard on public.reports;
create trigger flood_guard before insert on public.reports for each row execute function public.flood_guard();

-- Photos: a public bucket, JPEG only, 5 MB max. Anyone can upload, nobody can overwrite or delete.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('photos', 'photos', true, 5242880, array['image/jpeg'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];
drop policy if exists "upload photos" on storage.objects;
create policy "upload photos" on storage.objects for insert to anon, authenticated with check (bucket_id = 'photos');
-- Bays De Noc Ice Report: clear all reports every July 1 (new season).
-- Paste into Supabase > SQL Editor > New query and press Run. Safe to run again.

create extension if not exists pg_cron;

-- Remove an older copy of this job if there is one.
select cron.unschedule(jobid) from cron.job where jobname = 'bdn-season-reset';

-- Every July 1 at 9:00 UTC (5 AM Eastern): delete every report.
select cron.schedule('bdn-season-reset', '0 9 1 7 *', $$ delete from public.reports $$);

-- To check it's scheduled:  select jobname, schedule, active from cron.job;
-- To see past runs:          select * from cron.job_run_details order by start_time desc limit 5;

-- 1. Each phone gets an anonymous random ID. It is stored with its reports but never shown to anyone.
alter table public.reports add column if not exists reporter_id uuid;
create index if not exists reports_reporter on public.reports (reporter_id);
-- v2.7: true when the phone's GPS was within half a mile of the pin when the report was posted.
alter table public.reports add column if not exists onsite boolean;

-- 2. One vote per phone per report.
create table if not exists public.votes (
  report_id  uuid not null references public.reports (id) on delete cascade,
  voter_id   uuid not null,
  kind       text not null check (kind in ('confirm', 'flag')),
  created_at timestamptz not null default now(),
  primary key (report_id, voter_id)
);
alter table public.votes enable row level security;
revoke all on public.votes from anon, authenticated;

-- 3. Hide reporter IDs from public reads (they can still be written with a new report).
revoke select on public.reports from anon, authenticated;
grant select (id, created_at, bay, lat, lng, access_point, thickness_in, ice_type, conditions, travel, danger, notes, photo_path, confirms, flags, onsite)
  on public.reports to anon, authenticated;
grant insert on public.reports to anon, authenticated;

-- 4. A report is hidden once 3+ people flag it AND flags outnumber confirmations.
drop policy if exists "read reports" on public.reports;
create policy "read reports" on public.reports for select to anon, authenticated using (flags < 3 or flags <= confirms);

-- 5. Public view: each report plus its reporter's track record (no IDs exposed).
create or replace view public.reports_public as
select r.id, r.created_at, r.bay, r.lat, r.lng, r.access_point, r.thickness_in, r.ice_type, r.conditions,
       r.travel, r.danger, r.notes, r.photo_path, r.confirms, r.flags,
       coalesce(s.n, 1)::int as rep_reports,
       coalesce(s.c, 0)::int as rep_confirms,
       coalesce(s.f, 0)::int as rep_flags,
       r.onsite
from public.reports r
left join lateral (
  select count(*) as n, sum(x.confirms) as c, sum(x.flags) as f
  from public.reports x
  where r.reporter_id is not null and x.reporter_id = r.reporter_id
) s on true
where r.flags < 3 or r.flags <= r.confirms;
grant select on public.reports_public to anon, authenticated;

-- 6. Voting: one vote per phone, and nobody can confirm or flag their own report.
drop function if exists public.vote_report(uuid, text);
create or replace function public.vote_report(rid uuid, kind text, voter uuid default null) returns text
language plpgsql security definer set search_path = public as $$
declare owner uuid;
begin
  if kind not in ('confirm', 'flag') then return 'bad'; end if;
  select reporter_id into owner from reports where id = rid;
  if not found then return 'missing'; end if;
  if voter is not null and owner is not null and voter = owner then return 'own'; end if;
  if voter is not null then
    insert into votes (report_id, voter_id, kind) values (rid, voter, kind) on conflict do nothing;
    if not found then return 'dup'; end if;
  end if;
  update reports
     set confirms = confirms + (kind = 'confirm')::int,
         flags    = flags    + (kind = 'flag')::int
   where id = rid;
  return 'ok';
end $$;
revoke all on function public.vote_report(uuid, text, uuid) from public;
grant execute on function public.vote_report(uuid, text, uuid) to anon, authenticated;

-- 7. Flood guard: whole app max 30 reports/minute, one phone max 5 reports/hour.
create or replace function public.flood_guard() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.reports where created_at > now() - interval '1 minute') >= 30 then
    raise exception 'Too many reports right now, try again in a minute';
  end if;
  if new.reporter_id is not null and
     (select count(*) from public.reports where reporter_id = new.reporter_id and created_at > now() - interval '1 hour') >= 5 then
    raise exception 'Limit reached: 5 reports per hour from one phone. Please wait a bit.';
  end if;
  return new;
end $$;
