// Doggle area requests (DOG-054): when a real new Doggle account is somewhere with almost no
// mapped places, ask Doggle's daily ingest job (~11:30 AM Pacific) to load that area.
//
//   node scripts/coverage-requests.mjs                      dry run: list what would be filed
//   node scripts/coverage-requests.mjs --examples           dry run, plus fixed covered/uncovered points
//   node scripts/coverage-requests.mjs --since 2026-10-01   dry run over past sign-ups (never with --file)
//   node scripts/coverage-requests.mjs --file               LIVE: calls queue_place_coverage
//
// THIS IS THE ONE LANE THAT CAN WRITE TO AN APP'S DATABASE. A filed request pushes to Doggle's
// admins, and the user gets a push when the area is ready. So it is off by default, twice:
// --file must be passed AND config/coverage-requests.json must carry a liveSince date, which is
// set only after Brian says yes. Every query except the live call runs in a read-only transaction.
//
// Who qualifies: accounts created at or after liveSince that newuser-geo.mjs also calls real
// (not ours, QA, fake, automated or guest) with a US location. People often set a location
// days after signing up, so every run rechecks all of them, not just yesterday's. Anyone
// already waiting on a request is skipped, so one person is filed at most once.
//
// The decision mirrors doggle's _file_place_coverage (migration 0458), which has the final say.

import { loadEnv, readConfig, runSql, parseTs } from "./lib/studio.mjs";
import { doggleLocationCtes } from "./lib/doggle-location.mjs";

loadEnv();
const args = process.argv.slice(2);
const FILE = args.includes("--file");
const EXAMPLES = args.includes("--examples");
const sinceArg = args.includes("--since") ? args[args.indexOf("--since") + 1] ?? "" : null;
const fail = (msg) => { console.error(`FAILED: ${msg}`); process.exit(1); };

const cfg = readConfig("coverage-requests.json");
const instant = (v, name) => {
  const t = Date.parse(v);
  if (Number.isNaN(t)) fail(`${name} is not a date`);
  return new Date(t).toISOString();
};
const liveSince = cfg.liveSince ? instant(cfg.liveSince, "liveSince in config/coverage-requests.json") : null;
if (FILE && (sinceArg !== null || EXAMPLES)) fail("--file cannot be combined with --since or --examples");
if (FILE && !liveSince) fail("not approved yet: liveSince in config/coverage-requests.json is null");
if (FILE && !(Number.isInteger(cfg.maxPerRun) && cfg.maxPerRun > 0)) fail("maxPerRun must be a positive whole number");
if (!process.env.SUPABASE_ACCESS_TOKEN) fail("no SUPABASE_ACCESS_TOKEN in .env");
const ref = readConfig("apps.json").apps.find((a) => a.id === "doggle")?.projectRef;
if (!ref) fail("no doggle projectRef in config/apps.json");

// Not live yet: "now" is the honest start date, so a plain dry run lists nobody.
const since = sinceArg !== null ? instant(sinceArg, "--since") : liveSince ?? new Date().toISOString();

const COVERED_AT = 5; // mapped places within 10 miles
const JOIN_MI = 15;
const MAX_CITY_MI = 25; // farther than this from any US city: not treated as a US location
const readOnly = (sql) => runSql(ref, `set transaction read only; ${sql}`);

const miles = (a, b) => {
  const r = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * r) / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(((b.lng - a.lng) * r) / 2) ** 2;
  return 3958.8 * 2 * Math.asin(Math.sqrt(h));
};

// Adds the nearest US city, the mapped-place count and any request nearby to rows of (key, lat, lng).
const enrichSql = (from) => `
  select x.key, x.lat, x.lng, c.city, public._place_coverage_count(x.lat, x.lng) as places,
    exists (select 1 from public.place_coverage_requests r where r.status in ('pending', 'running')
      and public._miles_between(x.lat, x.lng, r.lat, r.lng) <= ${JOIN_MI}) as open_request,
    exists (select 1 from public.place_coverage_requests r where r.status = 'done' and r.done_at > now() - interval '7 days'
      and public._miles_between(x.lat, x.lng, r.lat, r.lng) <= ${JOIN_MI}) as tried
  from ${from} cross join lateral (select public.nearest_us_city(x.lat, x.lng) as city) c`;

/** One decision per row, in order: a later row near an earlier new request joins it. */
function decide(rows) {
  const filed = [];
  return rows.map((r) => {
    const c = typeof r.city === "string" ? JSON.parse(r.city) : r.city;
    const label = c ? `${c.city}, ${c.state}` : null;
    let action;
    if (r.waiting) action = "skip: already waiting on a request";
    else if (!c || miles(r, c) > MAX_CITY_MI) action = "skip: not a US location";
    else if (r.places >= COVERED_AT) action = "covered";
    else if (r.open_request || filed.some((f) => miles(f, r) <= JOIN_MI)) action = "JOIN";
    else if (r.tried) action = "skip: loaded in the last 7 days";
    else { action = "FILE"; filed.push(r); }
    return { ...r, label, action };
  });
}
const line = (r) => `  ${r.action.padEnd(10)} ${r.name} | ${r.label ?? "no US city near"} | ${r.places} mapped places within 10 mi`;

// ---------- run ----------

console.log(`Doggle area requests: ${FILE ? "LIVE" : "DRY RUN, nothing is written"}`);
console.log(`Sign-ups since ${since}${sinceArg !== null ? " (--since preview; the live run never looks before liveSince)" : liveSince ? "" : " (not live yet, so this starts now)"}`);

if (EXAMPLES) {
  const points = [["Alameda", 37.7652, -122.2416], ["Novato", 38.1074, -122.5697], ["Casper", 42.85, -106.32], ["8 mi from Casper", 42.85, -106.16], ["London", 51.5, -0.12]];
  const rows = await readOnly(enrichSql(`(values ${points.map(([n, a, b]) => `('${n}', ${a}::float8, ${b}::float8)`).join(", ")}) x(key, lat, lng)`));
  const byKey = new Map(rows.map((r) => [r.key, r]));
  console.log("Examples (fixed points, not people):");
  for (const r of decide(points.map(([n]) => ({ ...byKey.get(n), name: n })))) console.log(line(r));
}

// Coordinates are rounded to 2 decimals (under a mile): enough for a 10-mile test, and the
// request row then does not hold anyone's exact position.
const ctes = doggleLocationCtes({ createdWhere: `u.created_at >= '${since}'::timestamptz` });
const [agg] = await readOnly(`
${ctes},
spot as (select id::text as key, round(lat::numeric, 2)::float8 as lat, round(lng::numeric, 2)::float8 as lng from per where lat is not null and lng is not null),
info as (${enrichSql("spot x")})
select
  (select count(*)::int from nu) as total,
  (select count(*)::int from t where ex) as excluded,
  (select count(*)::int from t where not ex and coalesce(is_anonymous, false)) as guests,
  (select count(*)::int from t where not ex and not coalesce(is_anonymous, false) and no_profile) as no_profile,
  (select count(*)::int from real) as real,
  (select coalesce(json_agg(json_build_object('key', i.key, 'lat', i.lat, 'lng', i.lng, 'city', i.city, 'places', i.places,
     'open_request', i.open_request, 'tried', i.tried, 'created_at', p.created_at,
     'waiting', exists (select 1 from public.place_coverage_waiters w where w.profile_id = p.id)) order by p.created_at), '[]'::json)
   from info i join per p on p.id::text = i.key) as rows`);

const people = decide(agg.rows.map((r) => ({ ...r, name: `user ${r.key.slice(0, 8)} (signed up ${parseTs(r.created_at).toISOString().slice(0, 10)} UTC)` })));
console.log(`Accounts: ${agg.total} new, ${agg.excluded} ours/QA, ${agg.guests} guests, ${agg.no_profile} without a profile, ${agg.real} real, ${agg.real - people.length} of those with no location`);
for (const r of people) console.log(line(r));
const todo = people.filter((r) => r.action === "FILE" || r.action === "JOIN");
console.log(`${FILE ? "To send" : "Would send"}: ${todo.filter((r) => r.action === "FILE").length} new area(s), ${todo.filter((r) => r.action === "JOIN").length} joining one`);

if (FILE) {
  let failed = 0;
  for (const r of todo.slice(0, cfg.maxPerRun)) {
    try {
      const label = `'${r.label.replace(/'/g, "''")}'`;
      const [res] = await runSql(ref, `select public.queue_place_coverage(${Number(r.lat)}, ${Number(r.lng)}, ${label}, 'install', '${r.key}'::uuid) as result`);
      const out = typeof res.result === "string" ? JSON.parse(res.result) : res.result;
      console.log(`  sent ${r.name}: ${out.status}${out.already ? " (joined an open request)" : ""}`);
    } catch (e) {
      failed++;
      console.error(`  FAILED ${r.name}: ${e.message}`);
    }
  }
  if (todo.length > cfg.maxPerRun) console.log(`  ${todo.length - cfg.maxPerRun} left for the next run (maxPerRun ${cfg.maxPerRun})`);
  if (failed) process.exitCode = 1;
}
