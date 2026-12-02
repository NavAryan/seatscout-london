begin;
create table public.anonymous_sessions (id text primary key check(length(id)=64), created_at timestamptz not null default now());
create table public.bus_routes (id text primary key, created_at timestamptz not null default now());
create table public.bus_stops (id text primary key, created_at timestamptz not null default now());
create table public.vehicle_configurations (id text primary key, decks smallint not null check(decks in(1,2)), seats integer check(seats>0), updated_at timestamptz not null default now());
create table public.occupancy_reports (
  id bigint generated always as identity primary key,
  actor text not null references public.anonymous_sessions(id) on delete cascade,
  traffic_key text not null check(length(traffic_key)=64),
  route text not null references public.bus_routes(id),
  stop text not null references public.bus_stops(id),
  arrival text not null, vehicle text, direction text,
  level smallint not null check(level between 0 and 4),
  upper_level smallint check(upper_level between 0 and 4),
  lower_level smallint check(lower_level between 0 and 4),
  onboard boolean, created_at timestamptz not null default now()
);
create index occupancy_stop_recent on public.occupancy_reports(stop,created_at desc);
create index occupancy_actor_recent on public.occupancy_reports(actor,created_at desc);
create index occupancy_traffic_recent on public.occupancy_reports(traffic_key,created_at desc);
create index occupancy_route_recent on public.occupancy_reports(route,created_at desc);
create index occupancy_vehicle_recent on public.occupancy_reports(route,vehicle,direction,created_at desc) where vehicle is not null;
create table public.occupancy_observations (id bigint generated always as identity primary key,route text references public.bus_routes(id), vehicle text, occupancy smallint not null check(occupancy between 0 and 4), source text not null check(source='verified'), observed_at timestamptz not null);
create table public.occupancy_predictions (id bigint generated always as identity primary key,route text references public.bus_routes(id),arrival text not null, level smallint check(level between 0 and 4), confidence text not null check(confidence in('Low','Moderate','High','Unavailable')), calculated_at timestamptz not null default now());
create table public.favourite_routes (user_id uuid references auth.users(id) on delete cascade, route text references public.bus_routes(id), created_at timestamptz not null default now(), primary key(user_id,route));
create table public.favourite_stops (user_id uuid references auth.users(id) on delete cascade, stop text references public.bus_stops(id), created_at timestamptz not null default now(), primary key(user_id,stop));
create table public.user_preferences (user_id uuid primary key references auth.users(id) on delete cascade, preference jsonb not null default '{}' check(jsonb_typeof(preference)='object'), updated_at timestamptz not null default now());
create table public.api_cache_metadata (cache_key text primary key, refreshed_at timestamptz not null, status integer check(status between 100 and 599));
create table public.aggregated_analytics (day date, route text references public.bus_routes(id), report_count integer not null check(report_count>=0), updated_at timestamptz not null default now(), primary key(day,route));

do $$
declare relation text;
begin
  foreach relation in array array['anonymous_sessions','bus_routes','bus_stops','vehicle_configurations','occupancy_reports','occupancy_observations','occupancy_predictions','favourite_routes','favourite_stops','user_preferences','api_cache_metadata','aggregated_analytics'] loop
    execute format('alter table public.%I enable row level security',relation);
    execute format('revoke all privileges on table public.%I from anon, authenticated',relation);
  end loop;
  foreach relation in array array['favourite_routes','favourite_stops','user_preferences'] loop
    execute format('grant select, insert, update, delete on public.%I to authenticated',relation);
    execute format('create policy owner_only on public.%I for all to authenticated using ((select auth.uid())=user_id) with check ((select auth.uid())=user_id)',relation);
  end loop;
end $$;

create function public.submit_occupancy(actor text,traffic_key text,route_key text,stop_key text,arrival_key text,vehicle_key text,direction_key text,seat_level integer,upper_level integer,lower_level integer,is_onboard boolean)
returns text language plpgsql security definer set search_path='' as $$
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('seat-actor:'||actor,0));
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('seat-traffic:'||traffic_key,0));
  if exists(select 1 from public.occupancy_reports r where r.actor=$1 and r.created_at>now()-interval '5 minutes'
    and ((r.stop=$4 and r.arrival=$5) or ($6 is not null and $7 is not null and r.vehicle=$6 and r.route=$3 and r.direction=$7))) then
    return 'duplicate';
  end if;
  if (select count(*) from public.occupancy_reports r where r.actor=$1 and r.created_at>now()-interval '15 minutes')>=8
    or (select count(*) from public.occupancy_reports r where r.traffic_key=$2 and r.created_at>now()-interval '15 minutes')>=35 then
    return 'limited';
  end if;
  insert into public.anonymous_sessions(id) values($1) on conflict do nothing;
  insert into public.bus_routes(id) values($3) on conflict do nothing;
  insert into public.bus_stops(id) values($4) on conflict do nothing;
  insert into public.occupancy_reports(actor,traffic_key,route,stop,arrival,vehicle,direction,level,upper_level,lower_level,onboard)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11);
  return 'ok';
end $$;

create function public.recent_occupancy(target_stop text, targets jsonb default '[]')
returns jsonb language sql stable security definer set search_path='' as $$
  with latest as (
    select distinct on (t.id,r.actor) t.id, r.level,r.created_at,r.upper_level,r.lower_level,r.onboard
    from pg_catalog.jsonb_to_recordset(targets) t(id text,route text,vehicle text,direction text)
    join public.occupancy_reports r on (
      (r.stop=target_stop and r.arrival=t.id) or
      (t.vehicle is not null and t.direction is not null and r.vehicle=t.vehicle and r.route=t.route and r.direction=t.direction)
    )
    where r.created_at>now()-interval '15 minutes'
    order by t.id,r.actor,r.created_at desc
  ), grouped as (
    select id,jsonb_agg(jsonb_strip_nulls(jsonb_build_object('level',level,'at',floor(extract(epoch from created_at)*1000),'source','passenger','upper',upper_level,'lower',lower_level,'onboard',onboard)) order by created_at desc) as reports
    from latest group by id
  )
  select coalesce(jsonb_object_agg(id,reports),'{}') from grouped
$$;

create function public.seatscout_analytics(start_date date,end_date date,route_filter text)
returns jsonb language sql stable security definer set search_path='' as $$
  with base as (
    select * from public.occupancy_reports r where r.created_at >= start_date::timestamp at time zone 'Europe/London' and r.created_at < (end_date+1)::timestamp at time zone 'Europe/London' and (route_filter='' or r.route=route_filter)
  ), daily as (
    select (created_at at time zone 'Europe/London')::date as day,count(*) as reports,count(*) filter(where level>=3) as crowded from base group by 1
  ), routes as (
    select route,count(*) as reports,count(*) filter(where level>=3) as crowded from base group by 1
  ), hourly as (
    select extract(hour from created_at at time zone 'Europe/London') as hour,count(*) as reports from base group by 1
  ), conflicts as (
    select arrival,stop,date_bin('10 minutes',created_at,'2026-01-01 00:00:00+00'::timestamptz) as period from base group by 1,2,3 having max(level)-min(level)>=3
  )
  select jsonb_build_object('total',(select count(*) from base),'newest',(select max(created_at) from base),
  'conflicts',(select count(*) from conflicts),'missingVehicle',(select count(*) from base where vehicle is null),
  'daily',coalesce((select jsonb_agg(to_jsonb(daily) order by day) from daily),'[]'),
  'routes',coalesce((select jsonb_agg(to_jsonb(routes) order by crowded desc,route) from routes),'[]'),
  'hourly',coalesce((select jsonb_agg(to_jsonb(hourly) order by hour) from hourly),'[]'))
$$;

create function public.seatscout_retention() returns void language sql security definer set search_path='' as $$
  delete from public.occupancy_reports where created_at<now()-interval '30 days';
  delete from public.anonymous_sessions s where created_at<now()-interval '30 days' and not exists(select 1 from public.occupancy_reports r where r.actor=s.id);
  delete from public.occupancy_predictions where calculated_at<now()-interval '30 days';
  delete from public.api_cache_metadata where refreshed_at<now()-interval '7 days';
$$;
revoke all on function public.submit_occupancy(text,text,text,text,text,text,text,integer,integer,integer,boolean), public.recent_occupancy(text,jsonb), public.seatscout_analytics(date,date,text), public.seatscout_retention() from public,anon,authenticated;
grant execute on function public.submit_occupancy(text,text,text,text,text,text,text,integer,integer,integer,boolean), public.recent_occupancy(text,jsonb), public.seatscout_analytics(date,date,text), public.seatscout_retention() to service_role;
commit;
