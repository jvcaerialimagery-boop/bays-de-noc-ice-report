-- Bays De Noc Ice Report v2.7 update: reporter reputation, fair voting, on-site check, posting limit.
-- Paste all of this into Supabase > SQL Editor > New query and press Run. Safe to run again.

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
