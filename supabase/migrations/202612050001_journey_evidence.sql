begin;

-- Only an authorised server-side adapter may populate these verified observations.
alter table public.occupancy_observations
  add column trip_key text,
  add column stop text references public.bus_stops(id),
  add column direction text;

create index occupancy_verified_journey
  on public.occupancy_observations(route, direction, stop, observed_at desc)
  where trip_key is not null and source = 'verified';

create table public.journey_feedback (
  day date not null,
  actor text not null check (length(actor) = 64),
  city text not null check (city in ('london', 'coventry', 'birmingham')),
  changed_bus boolean not null,
  primary key (day, actor, city)
);
alter table public.journey_feedback enable row level security;
revoke all on public.journey_feedback from anon, authenticated;

create function public.submit_journey_feedback(actor_key text, city_key text, changed boolean)
returns boolean language sql security definer set search_path = '' as $$
  with inserted as (
    insert into public.journey_feedback(day, actor, city, changed_bus)
    values ((now() at time zone 'Europe/London')::date, actor_key, city_key, changed)
    on conflict do nothing
    returning true
  ) select exists(select 1 from inserted);
$$;

create function public.journey_feedback_summary(start_day date, end_day date)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(t) order by city), '[]')
  from (
    select city, count(*) as responses, count(*) filter (where changed_bus) as changed
    from public.journey_feedback where day between start_day and end_day group by city
  ) t;
$$;

create function public.journey_seating_pattern(route_key text, direction_key text, board_stop text, downstream_stops text[])
returns jsonb language sql stable security definer set search_path = '' as $$
  with starts as (
    select distinct on (trip_key) trip_key, observed_at, occupancy
    from public.occupancy_observations
    where route = route_key and direction = direction_key and stop = board_stop
      and source = 'verified' and trip_key is not null and observed_at > now() - interval '30 days'
    order by trip_key, observed_at
  ), pairs as (
    select distinct on (s.trip_key, o.stop) s.trip_key, o.stop, s.observed_at, o.occupancy < s.occupancy as improved
    from starts s join public.occupancy_observations o on o.trip_key = s.trip_key
      and o.route = route_key and o.direction = direction_key and o.stop = any(downstream_stops)
      and o.source = 'verified' and o.observed_at > s.observed_at
      and o.observed_at <= s.observed_at + interval '90 minutes'
    order by s.trip_key, o.stop, o.observed_at
  )
  select coalesce(jsonb_agg(to_jsonb(t)), '[]')
  from (
    select stop, count(*) as samples
    from pairs group by stop
    having count(*) >= 5 and count(distinct (observed_at at time zone 'Europe/London')::date) >= 3
      and count(*) filter (where improved)::numeric / count(*) >= 0.8
  ) t;
$$;

create or replace function public.seatscout_retention() returns void language sql security definer set search_path = '' as $$
  delete from public.occupancy_reports where created_at < now() - interval '30 days';
  delete from public.anonymous_sessions s where created_at < now() - interval '30 days' and not exists(select 1 from public.occupancy_reports r where r.actor = s.id);
  delete from public.occupancy_predictions where calculated_at < now() - interval '30 days';
  delete from public.api_cache_metadata where refreshed_at < now() - interval '7 days';
  delete from public.journey_feedback where day < (now() at time zone 'Europe/London')::date - 30;
$$;

revoke all on function public.submit_journey_feedback(text,text,boolean), public.journey_feedback_summary(date,date), public.journey_seating_pattern(text,text,text,text[]) from public, anon, authenticated;
grant execute on function public.submit_journey_feedback(text,text,boolean), public.journey_feedback_summary(date,date), public.journey_seating_pattern(text,text,text,text[]) to service_role;
commit;
