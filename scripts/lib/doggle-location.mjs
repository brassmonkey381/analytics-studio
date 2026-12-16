// Who counts as a real new Doggle user, and where they are: the ONE definition, shared by the
// new-user geography lane (which reports it) and the coverage-request lane (which acts on it).
// Two copies would let the email name an area that the request lane then skips.

import { exclusionCte } from "./studio.mjs";

// Doggle's 0158 column default. A profile sitting exactly here never chose a location.
const DOGGLE_DEFAULT = { city: "alameda", state: "CA", lat: 37.7652, lng: -122.2416 };

/**
 * The CTE chain ending in `per`: one row per real new account (not ours/QA/automated, not a
 * guest, has a profile) with src/lat/lng from the saved home, else the last place search, else
 * a device fix. `createdWhere` is a SQL predicate over `u` (auth.users).
 */
export function doggleLocationCtes({ createdWhere, activeDays = 14 }) {
  return `with ${exclusionCte("doggle")},
nu as (
  select u.id, u.created_at, u.is_anonymous, p.city, p.state, p.lat, p.lng, p.last_place_search, null::timestamptz as deleted_at, (p.id is null) as no_profile
  from auth.users u left join public.profiles p on p.id = u.id
  where ${createdWhere}
),
t as (select n.*, (n.id in (select id from excluded_users)) as ex from nu n),
real as (select * from t where not ex and not coalesce(is_anonymous,false) and deleted_at is null and not no_profile),
gps as (
  select distinct on (user_id) user_id, lat, lng from (
    select profile_id as user_id, fix_lat lat, fix_lng lng, created_at at from public.dog_place_checkins where fix_lat is not null
    union all select profile_id, start_lat, start_lng, started_at from public.walks where start_lat is not null
    union all select profile_id, lat, lng, at from public.gps_debug_events where lat is not null and kind in ('fix','checkin','passive_tick','walk_eval')
  ) x where user_id in (select id from real) order by user_id, at desc
),
per as (
  select r.id, r.created_at,
    case
      when r.lat is not null and not (r.lat = ${DOGGLE_DEFAULT.lat} and r.lng = ${DOGGLE_DEFAULT.lng} and lower(r.city) = '${DOGGLE_DEFAULT.city}' and r.state = '${DOGGLE_DEFAULT.state}') then 'home'
      when (r.last_place_search->>'lat') is not null then 'last_place_search'
      when g.lat is not null then 'device_gps'
    end as src,
    case
      when r.lat is not null and not (r.lat = ${DOGGLE_DEFAULT.lat} and r.lng = ${DOGGLE_DEFAULT.lng} and lower(r.city) = '${DOGGLE_DEFAULT.city}' and r.state = '${DOGGLE_DEFAULT.state}') then r.lat
      when (r.last_place_search->>'lat') is not null then (r.last_place_search->>'lat')::float8
      else g.lat end as lat,
    case
      when r.lat is not null and not (r.lat = ${DOGGLE_DEFAULT.lat} and r.lng = ${DOGGLE_DEFAULT.lng} and lower(r.city) = '${DOGGLE_DEFAULT.city}' and r.state = '${DOGGLE_DEFAULT.state}') then r.lng
      when (r.last_place_search->>'lng') is not null then (r.last_place_search->>'lng')::float8
      else g.lng end as lng,
    exists (select 1 from public.analytics_sessions s where s.user_id = r.id and s.started_at >= now() - interval '${activeDays} days') as active,
    (select platform from public.analytics_sessions s where s.user_id = r.id order by started_at limit 1) as platform
  from real r left join gps g on g.user_id = r.id
)`;
}
