// Events lane: ingest public.analytics_sessions + public.analytics_events from
// the shared michi/tcgscan project, and turn them into (a) per-session user
// journeys and (b) aggregate funnels, cohorts and instrumentation coverage.
//
// The stream is instrumented by the sister repo (tcgscan/michi-maker migration
// 20260805100000_analytics_events.sql). Both apps write to the same two tables
// and are told apart by the `app` column.
//
// Volume is deliberately pulled raw rather than aggregated in SQL: the whole
// point of a journey view is the ordered detail, and there is a hard row cap so
// a runaway table can never blow up the run. Everything else is derived in JS,
// which keeps the questions in config/events.json instead of in SQL strings.
//
// Two outputs, split by whether they can be committed:
//   data/events.json   — counts and rates only. No emails, no user ids. Committed.
//   data/journeys.json — journeys with account emails. Gitignored.

import { writeFileSync, mkdirSync, readFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";

import { ROOT, loadEnv, readConfig, runSql, isoDate, dayOf, exclusionCte } from "./lib/studio.mjs";

const CFG = readConfig("events.json");
const DATA_FILE = join(ROOT, "data", "events.json");
const JOURNEYS_FILE = join(ROOT, "data", "journeys.json");

loadEnv();

const WINDOW_DAYS = CFG.windowDays ?? 30;
// NEWEST rows first. The cap used to cut the newest rows (ascending order, limit): on
// 2026-11-03 and 11-04, with Reddit traffic pushing michi past 60k events in 30 days, the
// last two and a half days fell off, the 24h window had sessions but no events, and the
// digest said every account "opened it, nothing else". Descending order makes the cut fall
// on the OLDEST days instead, so 24h and 7d stay exact and only the far end of 30d is a
// floor. The rows are reversed after the fetch so everything downstream still sees time
// order, and the truncation is recorded in data/events.json (truncation) for the report
// and the digest to state.
const ROW_CAP = 50_000;

// Apps live on more than one Supabase project now: michi/tcgscan share CFG.projectRef, while
// doggle and pickleague each carry their own spine (per-app `projectRef` override). Every app on
// one project is fetched in one query pair, so all of a project's windows still cut from the
// same "now".
const PROJECT_GROUPS = new Map();
for (const app of CFG.apps) {
  const ref = app.projectRef ?? CFG.projectRef;
  if (!PROJECT_GROUPS.has(ref)) PROJECT_GROUPS.set(ref, []);
  PROJECT_GROUPS.get(ref).push(app);
}

if (!process.env.SUPABASE_ACCESS_TOKEN) {
  console.error("No SUPABASE_ACCESS_TOKEN in .env — the events lane needs Management API access.");
  process.exit(1);
}

// ---------- fetch ----------

// One exclusion CTE per studio app id on the project, unioned: a user excluded
// for either app on a shared project is excluded from the whole stream. The
// lists are currently identical, but they are allowed to diverge and this
// keeps working.
function excludedUnionCte(apps) {
  const ids = apps.map((a) => a.id);
  const parts = ids.map((id, i) => exclusionCte(id).replace(/^excluded_users as \(/, `ex_${i} as (`));
  const union = ids.map((_, i) => `select id from ex_${i}`).join("\n  union\n  ");
  return [...parts, `excluded_users as (\n  ${union}\n)`].join(",\n");
}

// Sessions carry the identity. `excluded` rides along rather than filtering in
// SQL so the report can state how much was dropped instead of silently shrinking.
//
// Per-project differences are absorbed here rather than leaked downstream:
//   - profiles name columns differ (michi: username/display_name; doggle has only
//     display_name; pickleague: username/full_name) — per-app `profile` config maps them.
//   - device_id / landing_route are read through to_jsonb so a project whose
//     migration has not landed yet returns null instead of erroring the lane.
function sessionsSqlFor(apps) {
  const prof = apps.find((a) => a.profile)?.profile ?? { username: "username", displayName: "display_name" };
  const userCol = prof.username ? `pr.${prof.username}` : "null::text";
  const dispCol = prof.displayName ? `pr.${prof.displayName}` : "null::text";
  return `
with ${excludedUnionCte(apps)}
select
  s.id, s.user_id, s.app, s.is_guest, s.platform, s.app_version,
  s.started_at, s.last_seen_at, s.upgraded_at,
  to_jsonb(s)->>'device_id' as device_id,
  to_jsonb(s)->>'landing_route' as landing_route,
  u.email, coalesce(u.is_anonymous, false) as anon, u.created_at as user_created_at,
  u.raw_app_meta_data->>'provider' as provider,
  ${userCol} as username, ${dispCol} as display_name,
  (s.user_id in (select id from excluded_users)) as excluded
from public.analytics_sessions s
left join auth.users u on u.id = s.user_id
left join public.profiles pr on pr.id = s.user_id
where s.started_at >= now() - interval '${WINDOW_DAYS} days'
order by s.started_at desc
limit ${ROW_CAP}`;
}

function eventsSqlFor(apps) {
  return `
with ${excludedUnionCte(apps)}
select
  e.id, e.user_id, e.session_id, e.app, e.name, e.props, e.ts,
  (e.user_id in (select id from excluded_users)) as excluded
from public.analytics_events e
where e.ts >= now() - interval '${WINDOW_DAYS} days'
  -- deploy.live is an ops marker written by michi's promote-to-production.ps1 with no session and no user; it cuts before/after reads and must never count as behaviour.
  and e.name <> 'deploy.live'
order by e.ts desc
limit ${ROW_CAP}`;
}

// Ground truth for the monetization stages. Read over ALL time, not the window:
// a trial started before instrumentation existed is still a trial, and the
// event stream has no way to know about it.
function truthSql(kind, apps) {
  const keys = new Set(apps.map((a) => a.key));
  const specs = (CFG.truth?.[kind] ?? []).filter((s) => keys.has(s.app));
  if (!specs.length) return null;
  const parts = specs.map((s) => {
    const where = s.filter ? ` where ${s.filter}` : "";
    return `select '${s.app}'::text as app, t.${s.userCol} as user_id, t.${s.tsCol} as ts from public.${s.table} t${where}`;
  });
  return `
with ${excludedUnionCte(apps)},
rows as (
${parts.join("\nunion all\n")}
)
select r.app, r.user_id, r.ts, u.email,
  (r.user_id in (select id from excluded_users)) as excluded
from rows r left join auth.users u on u.id = r.user_id
order by r.ts`;
}

// ---------- helpers ----------

const TAX = CFG.taxonomy ?? {};
// The visit itself, not a doing: a session holding only these did nothing. page.leave (michi
// 2026-11-05) fires for every page a person leaves, so without this every bounce would read as
// an action the day it landed.
const VISIT_EVENTS = new Set(["session.start", "page.leave"]);
const ROUTES = CFG.routes ?? {};
const pricingRoutes = new Set(
  Object.entries(ROUTES).filter(([, v]) => v.intent === "pricing").map(([k]) => k),
);

// A trial.start that began a holiday trial (MIC-073): either it says so (via 'holiday'), or it is a
// Stripe checkout trial started inside the holiday window, when every checkout trial ends Jan 1
// (go-live 2026-11-27; from Dec 30 they fall back to 3 days). Hoisted
// because computeWindow runs before the HOLIDAY_TRIAL_ENDS block further down.
// Per michi (stripe-checkout index.ts:1010-1018, 2026-11-27): a holiday checkout writes the usual
// trial.start via 'stripe'; new ones from ship 334e36a add props.holiday = true. Bundle keys
// (bundle_pro*) and the tcgscan app never get the holiday trial.
function isHolidayTrialStart(e) {
  if (e.props?.holiday === true || e.props?.via === "holiday") return true;
  if (e.app !== "michi" || e.props?.via !== "stripe") return false;
  if (String(e.props?.lookup_key ?? "").startsWith("bundle_pro")) return false;
  const t = Date.parse(String(e.ts).replace(" ", "T").replace(/([+-]\d{2})$/, "$1:00"));
  return t >= Date.parse("2026-11-27T00:00:00Z") && t < Date.parse("2026-12-30T08:00:00Z");
}

function labelFor(name) {
  return TAX[name]?.label ?? name;
}

// Dynamic route segments (/binder/<uuid>) are collapsed so route counts group.
function normalizeRoute(route) {
  if (typeof route !== "string" || !route) return null;
  return route
    .split("/")
    .map((seg) =>
      /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(seg)
        ? ":id"
        : /^\d+$/.test(seg)
          ? ":n"
          : seg,
    )
    .join("/");
}

// WHERE SIGN-UPS START (MIC-132). The account sheet records the page and the
// button that opened it (auth.sheet_open) and the sign-up start carries the same
// pair (auth.signup_start), so the signup funnel can be read per entry point.
// An account.created is credited to the pair of that person's LAST sign-up start
// before it. Button is a UI label, not a closed set, so rows are capped and the
// tail folds into one "other" row; an email-shaped label is masked because this
// lands in a committed counts file.
const SPLIT_ROWS = 12;
const cleanLabel = (s) =>
  String(s ?? "").replace(/[\u0000-\u001f]/g, " ").replace(/[^\s@]+@[^\s@]+/g, "[email]").trim().slice(0, 60) || "(none)";
function signupSplit(f, events, rosters, identity) {
  const rows = new Map();
  const row = (page, button) => {
    const k = `${page}|${button}`;
    if (!rows.has(k)) rows.set(k, { page, button, opened: new Set(), started: new Set(), made: new Set() });
    return rows.get(k);
  };
  const pairOf = (e) => [normalizeRoute(e.props?.page) ?? "(none)", cleanLabel(e.props?.button)];
  const lastStart = new Map();
  const sorted = [...events].sort((a, b) => Date.parse(a.ts) - Date.parse(b.ts));
  for (const e of sorted) {
    if (e.name === "auth.sheet_open") row(...pairOf(e)).opened.add(e.user_id);
    else if (e.name === "auth.signup_start") {
      const pr = pairOf(e);
      row(...pr).started.add(e.user_id);
      lastStart.set(e.user_id, pr);
    } else if (e.name === "account.created" && lastStart.has(e.user_id)) {
      row(...lastStart.get(e.user_id)).made.add(e.user_id);
    }
  }
  const all = [...rows.values()].sort(
    (a, b) => b.opened.size - a.opened.size || b.started.size - a.started.size || a.page.localeCompare(b.page),
  );
  let shown = all.slice(0, SPLIT_ROWS);
  const rest = all.slice(SPLIT_ROWS);
  if (rest.length) {
    const o = { page: "(other)", button: `${rest.length} more`, opened: new Set(), started: new Set(), made: new Set() };
    for (const r of rest) for (const s of ["opened", "started", "made"]) for (const id of r[s]) o[s].add(id);
    shown = [...shown, o];
  }
  const out = shown.map((r, i) => {
    for (const s of ["opened", "started", "made"]) rosters.funnels[`${f.id}|split|${i}|${s}`] = roster(r[s], identity);
    return { page: r.page, button: r.button, opened: r.opened.size, started: r.started.size, made: r.made.size };
  });
  return { title: f.split.title, since: f.split.since ?? null, note: f.split.note ?? null, rows: out };
}

function pct(n, d) {
  return d > 0 ? Math.round((n / d) * 1000) / 10 : null;
}

// How a person is named in a hover roster. @username first — that is what the
// apps show and what Brian asked to see; the rest are fallbacks so a row is
// never anonymous-by-accident. Guests genuinely have no name, so they are
// numbered by a short id stub rather than collapsed into one "(guest)" entry,
// which would make four guests look like one person.
function userLabel(u) {
  if (u.username) return `@${u.username}`;
  if (u.displayName) return u.displayName;
  // Synthetic person keys (identity-less visits on doggle/pickleague): "visitor", never "guest"
  // — a guest is a minted anonymous ACCOUNT (michi), a visitor is a browser we can only group by
  // device. The stub keeps four visitors from reading as one person.
  if (typeof u.id === "string" && /^(dev|sess|ev):/.test(u.id)) {
    return `visitor ${u.id.slice(u.id.indexOf(":") + 1, u.id.indexOf(":") + 9)}`;
  }
  if (u.anon) return `guest ${u.id.slice(0, 8)}`;
  // A phone-number signup has no email to be named by. Say what it is rather than printing
  // a bare id stub that reads like a bug (owner, 2026-10-17).
  if (!u.email && u.provider === "phone") return `phone signup ${u.id.slice(0, 8)}`;
  return u.email ?? u.id.slice(0, 8);
}

// Rosters are stored capped: a 30-day window on a healthy app is thousands of
// people, and nobody reads past the first screen of a tooltip. The true count
// travels alongside so the report can say "+N more" honestly instead of
// implying the cap is the total.
const ROSTER_STORE_CAP = 60;

// Deduped: callers pass raw id lists (one per session, one per event) as often
// as they pass user sets, and a roster is always a list of people.
function roster(ids, identity) {
  const names = [...new Set(ids)]
    .map((id) => userLabel(identity.get(id) ?? { id }))
    .sort((a, b) => a.localeCompare(b));
  return { total: names.length, names: names.slice(0, ROSTER_STORE_CAP) };
}

// ---------- main ----------

// Survey responses, read over ALL time like the truth tables and for the same
// reason: a survey answered before instrumentation shipped is still an answer.
// Config-driven (CFG.feedback.specs) so a second app is one config line and no
// code — the responses table already carries its own `app` column.
//
// Two halves, split by what may be committed. The NUMBERS (nps, the 1-5 aspect
// ratings, how many questions came back) go in data/events.json. The PROSE does
// not: free text is identity-adjacent no matter who wrote it — people name
// themselves, their binders and their email addresses inside it — and a
// committed file may never carry that. It goes to the gitignored sidecar.
function feedbackSql(apps) {
  const keys = new Set(apps.map((a) => a.key));
  const specs = (CFG.feedback?.specs ?? []).filter((s) => keys.has(s.app));
  if (!specs.length) return null;
  const parts = specs.map((s) => {
    const where = s.filter ? ` where ${s.filter}` : "";
    return `select '${s.app}'::text as app, f.${s.userCol} as user_id, f.${s.tsCol} as ts,
       f.survey_id, f.survey_version, f.was_guest, f.nps, f.answers, f.context,
       f.contact_email, f.contact_ok
     from public.${s.table} f${where}`;
  });
  return `
with ${excludedUnionCte(apps)},
rows as (
${parts.join("\nunion all\n")}
)
select r.*, (r.user_id in (select id from excluded_users)) as excluded
from rows r order by r.ts`;
}

// Trials that are RUNNING RIGHT NOW, with their end dates. Distinct from
// truth.trial, which counts everyone who ever started one and keeps no expiry -
// "11 people have trialed" and "3 people are on a trial that ends Thursday" are
// different questions and only the second one can be acted on.
//
// `now()` is evaluated by the database, not here, so "active" is decided in one
// place no matter when the lane runs or what timezone the machine is in.
function activeTrialsSql(apps) {
  const keys = new Set(apps.map((a) => a.key));
  const specs = (CFG.trials?.specs ?? []).filter((s) => keys.has(s.app));
  if (!specs.length) return null;
  const parts = specs.map(
    (s) => `select '${s.app}'::text as app, t.${s.userCol} as user_id,
       t.${s.startCol} as started_at, t.${s.endCol} as expires_at
     from public.${s.table} t where t.${s.endCol} > now()`,
  );
  return `
with ${excludedUnionCte(apps)},
rows as (
${parts.join("\nunion all\n")}
)
select r.*, (r.user_id in (select id from excluded_users)) as excluded
from rows r order by r.expires_at`;
}

// puzzle id -> publish day, from the play rows (a guess needs a play, so every puzzle
// anyone guessed at has a row here). Filled after the plays are read.
const puzzleDayOf = new Map();
// The stream's guesses for one app, grouped by puzzle id, OUR OWN EXCLUDED:
//   Map<puzzleId, { tries, wrong, people: Map<userId, { tries, wrong }> }>
function guessesByPuzzle(appKey) {
  const out = new Map();
  for (const e of eventRows) {
    if (e.name !== "puzzle.guess_submitted" || e.excluded || e.app !== appKey) continue;
    const pid = e.props?.puzzle;
    if (!pid) continue;
    const g = out.get(pid) ?? { tries: 0, wrong: 0, people: new Map() };
    const t = g.people.get(e.user_id) ?? { tries: 0, wrong: 0 };
    g.tries += 1; t.tries += 1;
    if (e.props?.hit === false) { g.wrong += 1; t.wrong += 1; }
    g.people.set(e.user_id, t);
    out.set(pid, g);
  }
  return out;
}

// Who opened the puzzle, who answered, who got it right - from puzzle_plays,
// not from the stream. See CFG.puzzle._doc for why ground truth wins here.
function puzzlePlaysSql(apps) {
  const keys = new Set(apps.map((a) => a.key));
  const specs = (CFG.puzzle?.specs ?? []).filter((s) => keys.has(s.app));
  if (!specs.length) return null;
  const parts = specs.map(
    (s) => `select '${s.app}'::text as app, pl.${s.userCol} as user_id, pz.publish_on, pz.id as puzzle_id,
       pl.seen_at, pl.answered_at, pl.correct, pl.matched
     from public.${s.table} pl join public.${s.puzzleTable} pz on pz.id = pl.puzzle_id`,
  );
  return `
with ${excludedUnionCte(apps)},
rows as (
${parts.join("\nunion all\n")}
)
select r.*, (r.user_id in (select id from excluded_users)) as excluded
from rows r order by r.publish_on desc, r.seen_at`;
}

// What was bought, by whom. truth.paid counts these same rows; this carries the
// product and the provider so the email can say what the money was for.
function purchasesSql(apps) {
  const keys = new Set(apps.map((a) => a.key));
  const specs = (CFG.purchases?.specs ?? []).filter((s) => keys.has(s.app));
  if (!specs.length) return null;
  const parts = specs.map((s) => {
    const where = s.filter ? ` where ${s.filter}` : "";
    // The three price columns are read through to_jsonb so a project whose
    // 20261012120000_entitlement_price migration has not landed still returns rows
    // (with NULL prices) instead of failing the whole purchases read.
    return `select '${s.app}'::text as app, e.${s.userCol} as user_id, e.${s.tsCol} as ts,
       e.product, e.source, e.interval, e.expires_at, e.term_print_allocation,
       to_jsonb(e)->>'price_lookup_key' as price_lookup_key,
       (to_jsonb(e)->>'unit_amount_minor')::int as unit_amount_minor,
       to_jsonb(e)->>'currency' as currency,
       to_jsonb(e)->>'cancelled_at' as cancelled_at
     from public.${s.table} e${where}`;
  });
  return `
with ${excludedUnionCte(apps)},
rows as (
${parts.join("\nunion all\n")}
)
select r.*, (r.user_id in (select id from excluded_users)) as excluded
from rows r order by r.ts desc`;
}

const purchaseRows = [];
const puzzlePlayRows = [];
const activeTrialRows = [];
const feedbackRows = [];

// WHICH GROUND-TRUTH READS FAILED, by kind and project. The catches below used to warn
// on the console and move on, and the builders then wrote `available: true` over an empty
// array - so the email said "nobody bought anything" on a morning the table could not be
// read. A zero has two meanings; this set is how the builders tell them apart.
const unavailable = new Set();
const refOfKey = new Map();
for (const [ref, apps] of PROJECT_GROUPS) for (const a of apps) refOfKey.set(a.key, ref);
const readable = (kind, key) => !unavailable.has(`${kind}|${refOfKey.get(key)}`);
const sessionRows = [];
const eventRows = [];
const capHits = [];
const truth = {};
for (const kind of Object.keys(CFG.truth ?? {})) truth[kind] = [];
const skippedApps = new Set();
for (const [ref, apps] of PROJECT_GROUPS) {
  try {
    const [s, e] = await Promise.all([
      runSql(ref, sessionsSqlFor(apps)),
      runSql(ref, eventsSqlFor(apps)),
    ]);
    // Fetched newest-first (see ROW_CAP); restore time order for everything downstream.
    sessionRows.push(...s.reverse());
    eventRows.push(...e.reverse());
    // The cap applies per project query, so the cut is per project too; after the reverse
    // the first row is the oldest kept.
    capHits.push({ project: ref, apps: apps.map((a) => a.id), sessions: s.length >= ROW_CAP, events: e.length >= ROW_CAP,
      oldestSessionKept: s[0]?.started_at ?? null, oldestEventKept: e[0]?.ts ?? null });
  } catch (err) {
    // A project whose spine migration has not landed yet must not kill the whole
    // lane — but it must be LOUD, because a skipped app renders as absent, and
    // absent must never be mistaken for "no traffic".
    if (String(err).includes("does not exist")) {
      console.warn(
        `WARNING: ${apps.map((a) => a.id).join("/")} skipped — analytics tables not on project ${ref} yet ` +
          `(apply the spine migration; see the app repo). These apps will be missing from the report, not zero.`,
      );
      for (const a of apps) skippedApps.add(a.key);
      continue;
    }
    throw err;
  }
  for (const kind of Object.keys(CFG.truth ?? {})) {
    const sql = truthSql(kind, apps);
    if (sql) truth[kind].push(...(await runSql(ref, sql)));
  }
  const buySql = purchasesSql(apps);
  if (buySql) {
    try {
      purchaseRows.push(...(await runSql(ref, buySql)));
    } catch (err) {
      if (!String(err).includes("does not exist")) throw err;
      unavailable.add(`purchases|${ref}`);
      console.warn(`WARNING: entitlements missing on project ${ref} - purchases reported as "not available", not 0.`);
    }
  }
  const pzSql = puzzlePlaysSql(apps);
  if (pzSql) {
    try {
      puzzlePlayRows.push(...(await runSql(ref, pzSql)));
      for (const r of puzzlePlayRows) if (r.puzzle_id) puzzleDayOf.set(r.puzzle_id, r.publish_on);
    } catch (err) {
      if (!String(err).includes("does not exist")) throw err;
      unavailable.add(`puzzle|${ref}`);
      console.warn(`WARNING: puzzle tables missing on project ${ref} - reported as "not available", not 0.`);
    }
  }
  const trSql = activeTrialsSql(apps);
  if (trSql) {
    try {
      activeTrialRows.push(...(await runSql(ref, trSql)));
    } catch (err) {
      if (!String(err).includes("does not exist")) throw err;
      unavailable.add(`trials|${ref}`);
      console.warn(`WARNING: trial ledger missing on project ${ref} - those apps report "not available", not 0.`);
    }
  }
  const fbSql = feedbackSql(apps);
  if (fbSql) {
    try {
      feedbackRows.push(...(await runSql(ref, fbSql)));
    } catch (err) {
      // Same rule as a missing spine: absent must never render as zero. An app
      // whose feedback table has not landed is stated, not silently emptied.
      if (!String(err).includes("does not exist")) throw err;
      unavailable.add(`feedback|${ref}`);
      console.warn(
        `WARNING: feedback table missing on project ${ref} - those apps report "not available", not 0.`,
      );
    }
  }
}

// Identity-less rows (doggle/pickleague record signed-out visits with user_id null; michi never
// does — it mints anon auth users instead). Synthesize a PERSON key so the rest of the lane has
// one: the device id when the client sent one (all sessions from one browser/install group into
// one visitor), else the session id (one visitor per session — the honest floor). These are
// VISITORS, not users: a device is not a person (one family iPad = several people; a phone + a
// laptop = one person twice). Events recorded signed-out resolve through their session; a
// claimed session (user_id filled in on sign-in/sign-up) already carries the real uid from the
// fetch, which is exactly the join campaign attribution needs.
for (const s of sessionRows) {
  if (!s.user_id) {
    s.user_id = s.device_id ? `dev:${s.device_id}` : `sess:${s.id}`;
    s.anon = true; // an identity-less visitor is a guest by definition
  }
}
{
  const sessionOf = new Map(sessionRows.map((s) => [s.id, s]));
  for (const e of eventRows) {
    if (e.user_id) continue;
    const s = e.session_id ? sessionOf.get(e.session_id) : null;
    e.user_id = s ? s.user_id : `ev:${e.id}`;
    // An event that inherits its session's IDENTITY must inherit its EXCLUSION with it.
    // Found 2026-08-16: the doggle/pickleague emitters write some events with user_id null
    // even on a signed-in session (the insert lands before the client has the uid). SQL
    // computes `excluded` as `e.user_id in (select ...)`, and NULL in (...) is NULL, not
    // false — so those rows passed the !e.excluded filter, then picked up the session
    // owner's identity here. Two of our own accounts were reappearing in every doggle
    // roster and count that way, from 16 events across one day. Michi/tcgscan were never
    // affected: their events always carry auth.uid().
    if (s?.excluded) e.excluded = true;
  }
}

// The cap cuts the OLDEST rows (newest-first fetch), so the windows that fit inside the kept
// span are exact and the wider ones are floors from oldestKept onwards. Recorded in the
// output so a report or the digest can say which, instead of a warning only the log sees.
const hit = capHits.filter((h) => h.sessions || h.events);
const latest = (xs) => (xs.length ? xs.reduce((m, x) => (x > m ? x : m)) : null);
const truncation = {
  rowCap: ROW_CAP,
  sessions: hit.some((h) => h.sessions),
  events: hit.some((h) => h.events),
  // The newest "oldest kept" across the truncated projects: everything before it is a floor.
  oldestSessionKept: latest(hit.filter((h) => h.sessions).map((h) => h.oldestSessionKept)),
  oldestEventKept: latest(hit.filter((h) => h.events).map((h) => h.oldestEventKept)),
  projects: capHits,
};
if (truncation.sessions || truncation.events) {
  console.warn(`WARNING: hit the ${ROW_CAP}-row cap on ${hit.map((h) => h.apps.join("/")).join(", ")} - the oldest rows were dropped; windows reaching back past ${truncation.oldestEventKept ?? truncation.oldestSessionKept} are floors.`);
}

const collectedAt = new Date().toISOString();
// Every window is cut from the SAME fetch. Four round trips would be four
// slightly different "now"s, and the 24h number would disagree with the 30d
// one about what happened in the last minute.
const WINDOWS = CFG.windows ?? [1, 7, 14, 30];
const NOW = Date.now();
const out = { collectedAt, windowDays: WINDOW_DAYS, windows: WINDOWS, truncation, apps: {} };
const journeys = { collectedAt, windowDays: WINDOW_DAYS, windows: WINDOWS, apps: {} };

// One computation, run once per window. Returns the aggregates (safe to commit)
// and a parallel rosters object (identity-bearing, gitignored) whose keys match
// the aggregates one-for-one, so every number on the page has a "who" behind it.
function computeWindow(key, allSessionsIn, allEventsIn, days, identity) {
  const cutoff = NOW - days * 86400_000;
  const inWin = (ts) => Date.parse(ts) >= cutoff;
  const allSessions = allSessionsIn.filter((s) => inWin(s.started_at));
  const allEvents = allEventsIn.filter((e) => inWin(e.ts));
  const sessions = allSessions.filter((s) => !s.excluded);
  const events = allEvents.filter((e) => !e.excluded);
  const rosters = { funnels: {}, events: {}, routes: {}, tiles: {}, asks: {} };

  // --- events per session, and the ordered journey ---
  const bySession = new Map();
  for (const s of sessions) bySession.set(s.id, { session: s, events: [] });
  let orphanEvents = 0;
  for (const e of events) {
    const bucket = e.session_id ? bySession.get(e.session_id) : null;
    if (bucket) bucket.events.push(e);
    else orphanEvents++;
  }

  // --- per-user rollup ---
  // Seeded from BOTH sessions and events in the window. On a short window a
  // session can have started before the cutoff while its events land inside it;
  // seeding from sessions alone would drop those people entirely.
  const byUser = new Map();
  const userOf = (id) => {
    if (!byUser.has(id)) {
      const ident = identity.get(id) ?? {};
      // wasGuest falls back to anon for someone seeded from events alone: still
      // anonymous with no session row we can see is still a guest. Synthetic
      // person keys (dev:/sess:/ev: — identity-less visits) are guests by
      // definition, even when seeded from an orphan event with no session row.
      const synthetic = /^(dev|sess|ev):/.test(String(id));
      byUser.set(id, {
        id,
        anon: !!ident.anon || synthetic,
        wasGuest: !!ident.wasGuest || !!ident.anon || synthetic,
        converted: !!ident.wasGuest && !ident.anon,
        names: new Set(),
        routes: new Set(),
        sessions: [],
        views: 0,
      });
    }
    return byUser.get(id);
  };
  for (const s of sessions) userOf(s.user_id).sessions.push(s.id);
  for (const e of events) {
    const u = userOf(e.user_id);
    u.names.add(e.name);
    if (e.name === "page.view") {
      u.views++;
      const r = normalizeRoute(e.props?.route);
      if (r) u.routes.add(r);
    }
  }

  // --- ground truth, per user ---
  // Read over ALL history on purpose, never windowed. The question a funnel is
  // asking is "of the people active in this period, how many hold a trial",
  // not "how many started one in the last 24 hours" — and a trial predating
  // instrumentation is still a trial.
  const truthUsers = {};
  for (const [kind, rows] of Object.entries(truth)) {
    truthUsers[kind] = new Set(rows.filter((r) => r.app === key && !r.excluded).map((r) => r.user_id));
  }

  // --- funnels ---
  // A stage counts a user only if they cleared every earlier stage, so the
  // difference between two rows is a genuine drop-off rather than two
  // independent populations that happen to be printed next to each other.
  const funnels = [];
  for (const f of (CFG.funnels ?? []).filter((f) => (f.apps ?? []).includes(key))) {
    let carried = new Set(byUser.keys());
    // A funnel whose first stage names a POPULATION scopes the denominator to it
    // rather than counting the rest as a drop-off. "Was shown the PRO offer"
    // falling from 299 to 16 read as a 95% leak when 284 of those 299 were
    // guests, for whom the offer does not exist: useTrial returns 'ineligible'
    // when there is no session, so TrialCta renders null and can never emit.
    // Printing a structural impossibility as a funnel step is the same error as
    // printing an unmeasured zero — see `scope` below, which states the size of
    // what was set aside so the population is never silently narrowed.
    let scope = null;
    if (f.stages[0]?.match === "guest") {
      carried = new Set([...byUser.values()].filter((u) => u.wasGuest).map((u) => u.id));
    } else if (f.stages[0]?.match === "account") {
      const all = byUser.size;
      carried = new Set([...byUser.values()].filter((u) => !u.anon).map((u) => u.id));
      scope = { setAside: all - carried.size, of: all, note: f.scopeNote ?? null };
    }
    const stages = [];
    const denom = carried.size;
    for (const st of f.stages) {
      let next;
      if (st.match === "guest") {
        // "was a guest", not "is anonymous now". Matching on the current flag
        // drops everyone who converted — the successes — out of the denominator
        // of the very funnel that measures conversion, so the stage that counts
        // signups could only ever count the ones that did NOT complete.
        next = new Set([...carried].filter((id) => byUser.get(id).wasGuest));
      } else if (st.match === "account") {
        // "is a signed-in account NOW" — the opposite tense to `guest` above,
        // and the only population an entitlement, a tier or a trial can attach
        // to. A guest who converted mid-window belongs here, which is why this
        // reads `anon` (what they are) and not `wasGuest` (what they were).
        next = new Set([...carried].filter((id) => !byUser.get(id).anon));
      } else if (st.match === "converted") {
        // Ground truth for the upgrade, and it disagrees with the event on
        // purpose. account.created fires the moment updateUser() returns, but
        // the account is not real until the email is confirmed — an unconfirmed
        // upgrade leaves is_anonymous true forever. Reading the event alone
        // counts abandoned signups as conversions.
        next = new Set([...carried].filter((id) => byUser.get(id).converted));
      } else if (st.match === "route") {
        const want = new Set(st.routes.map(normalizeRoute));
        next = new Set([...carried].filter((id) => [...byUser.get(id).routes].some((r) => want.has(r))));
      } else if (st.match === "truth") {
        const t = truthUsers[st.truth] ?? new Set();
        next = new Set([...carried].filter((id) => t.has(id)));
      } else {
        const want = new Set(st.names);
        next = new Set([...carried].filter((id) => [...byUser.get(id).names].some((n) => want.has(n))));
      }
      stages.push({
        id: st.id,
        label: st.label,
        users: next.size,
        ofPrev: pct(next.size, carried.size),
        ofTop: pct(next.size, denom),
        caveat: st.caveat ?? null,
      });
      rosters.funnels[`${f.id}|${st.id}`] = roster(next, identity);
      carried = next;
    }
    const split = f.split && (f.split.apps ?? f.apps ?? []).includes(key) ? signupSplit(f, events, rosters, identity) : null;
    funnels.push({ id: f.id, title: f.title, question: f.question, stages, scope, split });
  }

  // --- event / route / day rollups ---
  const byName = {};
  for (const e of events) {
    const b = (byName[e.name] ??= { name: e.name, label: labelFor(e.name), stage: TAX[e.name]?.stage ?? null, count: 0, users: new Set(), known: e.name in TAX });
    b.count++;
    b.users.add(e.user_id);
    // trial.start splits by kind of trial, in DISTINCT PEOPLE: a holiday trial (MIC-073, ends
    // Jan 1) or a 3-day trial. The holiday checkout's own row says via 'stripe' (michi
    // payments-webhook as of 2026-11-27), and a backfilled or newer one says via 'holiday', so one
    // person can carry both; counting people keeps that one trial.
    if (e.name === "trial.start") {
      const via = isHolidayTrialStart(e) ? "holiday" : "standard";
      ((b.byVia ??= { holiday: new Set(), standard: new Set() })[via]).add(e.user_id);
    }
  }
  const eventsByName = Object.values(byName)
    .map((b) => {
      rosters.events[b.name] = roster(b.users, identity);
      const byVia = b.byVia ? { holiday: b.byVia.holiday.size, standard: [...b.byVia.standard].filter((u) => !b.byVia.holiday.has(u)).length } : undefined;
      return { ...b, users: b.users.size, ...(byVia ? { byVia } : {}) };
    })
    .sort((a, b) => b.count - a.count);

  const byRoute = {};
  for (const e of events.filter((e) => e.name === "page.view")) {
    const r = normalizeRoute(e.props?.route);
    if (!r) continue;
    const b = (byRoute[r] ??= { route: r, label: ROUTES[r]?.label ?? null, intent: ROUTES[r]?.intent ?? null, count: 0, users: new Set() });
    b.count++;
    b.users.add(e.user_id);
  }
  const routes = Object.values(byRoute)
    .map((b) => {
      rosters.routes[b.route] = roster(b.users, identity);
      return { ...b, users: b.users.size };
    })
    .sort((a, b) => b.count - a.count);

  // --- what the product ASKED of people ---
  // The interruptions: every moment the app stopped someone and wanted something
  // back. Rolled up from props, which nothing else in this lane does — the name
  // alone says a wall was hit, and the whole question is WHICH wall, shown HOW,
  // offering WHAT, and what came back.
  //
  // Every bucket is keyed on a value the emitter declares as a fixed union, so an
  // unexpected one is a contract change and must be visible rather than folded
  // into an "other" that hides it. `null` is kept as its own bucket for the same
  // reason: cap.gate_shown rows recorded before 2026-08-27 carry no `as`, and
  // "not collected then" must not read as a fourth way of showing a gate.
  const bucket = (m, k) => (m[k ?? "—"] ??= { count: 0, users: new Set() });
  const countInto = (m, k, uid) => {
    const b = bucket(m, k);
    b.count++;
    b.users.add(uid);
  };
  const flatten = (m) =>
    Object.fromEntries(Object.entries(m).map(([k, v]) => [k, { count: v.count, users: v.users.size }]));

  const gateRows = {};
  const promptRows = {};
  const offerRows = { shown: new Set(), declined: new Set(), clicked: new Set() };
  const offerSurfaces = {};
  let offerShownCount = 0;
  let offerDeclinedCount = 0;
  let offerClickedCount = 0;

  // Two indexes over the same ts-ordered stream, both needed to say WHERE an
  // offer appeared rather than merely that it did.
  //
  //   viewsBySession — every page.view, so an offer can name the page under it.
  //     `surface` is a fixed enum chosen at the call site and a sheet surface
  //     like print_gate can open over several routes, so the route is the half
  //     of the answer the enum cannot carry.
  //   offersBySurface — offers keyed (session, surface), so a cap gate can be
  //     asked whether the offer it is supposed to render actually rendered.
  //     The emitter is under instruction to spell `surface` identically on
  //     cap.gate_shown and pro.offer_shown precisely so this is a join and not
  //     a guess (see CapSurface in michi-maker/src/lib/analytics.ts).
  const viewsBySession = new Map();
  const offersBySurface = new Map();
  for (const e of events) {
    if (e.name === "page.view") {
      const r = normalizeRoute(e.props?.route);
      if (!r) continue;
      const arr = viewsBySession.get(e.session_id) ?? [];
      arr.push({ t: Date.parse(e.ts), route: r });
      viewsBySession.set(e.session_id, arr);
    } else if (e.name === "pro.offer_shown") {
      const k = `${e.session_id}|${e.props?.surface ?? "—"}`;
      const arr = offersBySurface.get(k) ?? [];
      arr.push(Date.parse(e.ts));
      offersBySurface.set(k, arr);
    }
  }

  // The NEAREST page.view either side, not the most recent one before. An offer
  // fires from a mount effect and can beat its own screen's page.view to the
  // wire: two of michi's plans impressions landed 0.04s BEFORE the /plans view
  // and would otherwise be attributed to whatever page the user came from. Real
  // dwell is never that short — the observed races are ≤0.05s to the next view
  // while genuine reads sit ≥0.35s away — so proximity separates them cleanly
  // where recency does not.
  const routeAt = (sessionId, ts) => {
    const arr = viewsBySession.get(sessionId);
    if (!arr?.length) return null;
    const t = Date.parse(ts);
    let best = null;
    let bestGap = Infinity;
    for (const v of arr) {
      const gap = Math.abs(v.t - t);
      if (gap < bestGap) ((bestGap = gap), (best = v.route));
    }
    return best;
  };

  // Did the offer this wall is meant to carry actually render on it? Same
  // session, same surface string, within a minute of the gate.
  const OFFER_JOIN_MS = 60_000;
  const offerFollowed = (sessionId, surface, ts) => {
    const arr = offersBySurface.get(`${sessionId}|${surface ?? "—"}`);
    if (!arr?.length) return false;
    const t = Date.parse(ts);
    return arr.some((o) => o >= t && o - t <= OFFER_JOIN_MS);
  };

  for (const e of events) {
    const p = e.props ?? {};
    if (e.name === "cap.gate_shown" || e.name === "cap.gate_dismissed") {
      // One row per WALL, which is (limit, surface) — the same pair the emitter is
      // told to keep spelling-identical with pro.offer_shown so the two can join.
      const key = `${p.limit ?? "—"}|${p.surface ?? "—"}`;
      const g = (gateRows[key] ??= {
        limit: String(p.limit ?? "—"),
        surface: String(p.surface ?? "—"),
        shown: 0,
        people: new Set(),
        as: {},
        offer: {},
        guests: new Set(),
        guestKnown: 0,
        dismissed: 0,
        via: {},
        offerHere: 0,
        offered: new Set(),
      });
      if (e.name === "cap.gate_shown") {
        g.shown++;
        g.people.add(e.user_id);
        if (offerFollowed(e.session_id, p.surface, e.ts)) {
          g.offerHere++;
          g.offered.add(e.user_id);
        }
        countInto(g.as, p.as == null ? null : String(p.as), e.user_id);
        countInto(g.offer, p.offer == null ? null : String(p.offer), e.user_id);
        // Counted separately from the guests themselves, so the report can tell
        // "no guest hit this wall" from "the gate did not say". Without it a row
        // whose people are ALL anonymous still prints 0 guests, because is_guest
        // did not exist before 2026-08-27 — a zero that means the opposite of
        // what it reads as. Deliberately the PROP and not the analytics identity:
        // this records what the product believed at the moment it drew the wall,
        // which is what decided whether they were shown a plan or a free account.
        if (typeof p.is_guest === "boolean") {
          g.guestKnown++;
          if (p.is_guest) g.guests.add(e.user_id);
        }
      } else {
        g.dismissed++;
        countInto(g.via, p.via == null ? null : String(p.via), e.user_id);
      }
    } else if (e.name === "prompt.shown" || e.name === "prompt.answered") {
      const key = String(p.prompt ?? "—");
      const r = (promptRows[key] ??= {
        prompt: key,
        shown: 0,
        people: new Set(),
        surfaces: {},
        answered: 0,
        response: {},
      });
      if (e.name === "prompt.shown") {
        r.shown++;
        r.people.add(e.user_id);
        countInto(r.surfaces, p.surface == null ? null : String(p.surface), e.user_id);
      } else {
        r.answered++;
        countInto(r.response, p.response == null ? null : String(p.response), e.user_id);
      }
    } else if (e.name === "pro.offer_shown" || e.name === "pro.offer_declined" || e.name === "trial.start_click") {
      // One row per SURFACE, the attribution key the emitter is built around.
      // A decline or a press carries the same string as the impression it
      // answers, so the three columns of a row are the same offer's lifecycle
      // rather than three unrelated populations printed side by side.
      const key = String(p.surface ?? "—");
      const s = (offerSurfaces[key] ??= {
        surface: key,
        shown: 0,
        people: new Set(),
        routes: {},
        declined: 0,
        declinedPeople: new Set(),
        clicked: 0,
        clickedPeople: new Set(),
      });
      if (e.name === "pro.offer_shown") {
        offerShownCount++;
        offerRows.shown.add(e.user_id);
        s.shown++;
        s.people.add(e.user_id);
        countInto(s.routes, routeAt(e.session_id, e.ts), e.user_id);
      } else if (e.name === "pro.offer_declined") {
        offerDeclinedCount++;
        offerRows.declined.add(e.user_id);
        s.declined++;
        s.declinedPeople.add(e.user_id);
      } else {
        offerClickedCount++;
        offerRows.clicked.add(e.user_id);
        s.clicked++;
        s.clickedPeople.add(e.user_id);
      }
    }
  }

  const gates = Object.values(gateRows)
    .map((g) => {
      const k = `${g.limit}|${g.surface}`;
      rosters.asks[`gate|${k}`] = roster(g.people, identity);
      rosters.asks[`gateGuests|${k}`] = roster(g.guests, identity);
      rosters.asks[`gateOffered|${k}`] = roster(g.offered, identity);
      for (const [v, b] of Object.entries(g.via)) rosters.asks[`gateVia|${k}|${v}`] = roster(b.users, identity);
      for (const [v, b] of Object.entries(g.offer)) rosters.asks[`gateOffer|${k}|${v}`] = roster(b.users, identity);
      return {
        limit: g.limit,
        surface: g.surface,
        shown: g.shown,
        people: g.people.size,
        guests: g.guests.size,
        guestKnown: g.guestKnown,
        as: flatten(g.as),
        offer: flatten(g.offer),
        dismissed: g.dismissed,
        via: flatten(g.via),
        // Gate impressions that were actually followed by the trial offer on
        // this same surface. `offer` above is what the wall SAID it would draw;
        // this is what the stream saw render.
        offerHere: g.offerHere,
        offeredPeople: g.offered.size,
      };
    })
    .sort((a, b) => b.shown - a.shown || a.limit.localeCompare(b.limit));

  const prompts = Object.values(promptRows)
    .map((r) => {
      rosters.asks[`prompt|${r.prompt}`] = roster(r.people, identity);
      for (const [v, b] of Object.entries(r.response)) rosters.asks[`promptR|${r.prompt}|${v}`] = roster(b.users, identity);
      return {
        prompt: r.prompt,
        shown: r.shown,
        people: r.people.size,
        surfaces: flatten(r.surfaces),
        answered: r.answered,
        response: flatten(r.response),
        // Shown, then the page went away before anything came back. NOT a lost
        // event and NOT an unanswered question — it is a CLOSED TAB, and it is a
        // finding in its own right: they left rather than read it.
        //
        // The first one of these (2026-08-28, @xurdebr, one-second session) is
        // what proved the abandon path was incomplete: it hung off a React
        // unmount cleanup, which does not run when a tab closes. michi now fires
        // a keepalive beacon on `pagehide`, so most of these become an explicit
        // `abandoned` from here on. What stays unpaired is the residue that
        // cannot be caught without inventing abandons for people who merely
        // switched tabs: a mobile tab killed after the browser froze it.
        unpaired: Math.max(0, r.shown - r.answered),
      };
    })
    .sort((a, b) => b.shown - a.shown || a.prompt.localeCompare(b.prompt));

  // WHICH ONE WAS IT. Event rosters are keyed by name alone, so "Was shown a
  // prompt" cannot say which prompt and "Opted in or out" cannot say which way.
  // These key the same people by the single prop that tells them apart, so a
  // reader gets the answer instead of the category.
  //
  // One entry per event, and the prop must be a CLOSED set - a prompt id, a
  // choice, a state. Never a free value: this becomes a roster key and then an
  // email line, and an unbounded prop would produce one row per distinct value.
  const QUALIFIERS = {
    "walkthrough.step": "step",
    "walkthrough.done": "via",
    "walkthrough.celebration": "action",
    "wizard.kind": "kind",
    "wizard.create": "kind",
    "wizard.cap_ask": "chosen",
    "similar_words.searched": "game",
    "auth.callback_failed": "stage",
    "auth.signup_start": "method",
    "page.picture": "via",
    "card.picture": "via",
    "prompt.shown": "prompt",
    "prompt.answered": "response",
    "puzzle.choice": "choice",
    "puzzle.opened": "state",
    "puzzle.offer_shown": "asking",
    "puzzle.guess_submitted": "correct",
    "cap.gate_shown": "limit",
    "cap.gate_dismissed": "via",
    "feedback.failed": "reason",
    "offer.checkout_start": "surface",
    "offer.checkout_failed": "surface",
    "push.permission_result": "result",
    "location.permission_result": "result",
    "checkin.create": "source",
    "walk.end": "duration",
    "discover.tab": "tab",
  };
  const qual = {};
  for (const e of events) {
    const prop = QUALIFIERS[e.name];
    if (!prop) continue;
    const raw = e.props?.[prop];
    if (raw == null) continue;
    (qual[`${e.name}|${String(raw)}`] ??= new Set()).add(e.user_id);
  }
  for (const [k, ids] of Object.entries(qual)) rosters.asks[`which|${k}`] = roster(ids, identity);

  rosters.asks["offerShown"] = roster(offerRows.shown, identity);
  rosters.asks["offerDeclined"] = roster(offerRows.declined, identity);
  rosters.asks["offerClicked"] = roster(offerRows.clicked, identity);

  const offerBySurface = Object.values(offerSurfaces)
    .map((s) => {
      rosters.asks[`offerSurface|${s.surface}`] = roster(s.people, identity);
      rosters.asks[`offerSurfaceDeclined|${s.surface}`] = roster(s.declinedPeople, identity);
      rosters.asks[`offerSurfaceClicked|${s.surface}`] = roster(s.clickedPeople, identity);
      for (const [r, b] of Object.entries(s.routes)) {
        rosters.asks[`offerRoute|${s.surface}|${r}`] = roster(b.users, identity);
      }
      return {
        surface: s.surface,
        shown: s.shown,
        people: s.people.size,
        routes: flatten(s.routes),
        declined: s.declined,
        declinedPeople: s.declinedPeople.size,
        clicked: s.clicked,
        clickedPeople: s.clickedPeople.size,
      };
    })
    .sort((a, b) => b.shown - a.shown || a.surface.localeCompare(b.surface));

  const asks = {
    gates,
    prompts,
    offer: {
      shown: offerShownCount,
      shownPeople: offerRows.shown.size,
      declined: offerDeclinedCount,
      declinedPeople: offerRows.declined.size,
      clicked: offerClickedCount,
      clickedPeople: offerRows.clicked.size,
      bySurface: offerBySurface,
    },
  };

  const byDay = {};
  for (let i = days - 1; i >= 0; i--) {
    byDay[isoDate(new Date(Date.now() - i * 86400_000))] = { sessions: 0, events: 0, users: new Set() };
  }
  for (const s of sessions) {
    const d = dayOf(s.started_at);
    if (byDay[d]) byDay[d].sessions++;
  }
  for (const e of events) {
    const d = dayOf(e.ts);
    if (byDay[d]) { byDay[d].events++; byDay[d].users.add(e.user_id); }
  }
  const daily = Object.entries(byDay).map(([day, v]) => ({ day, sessions: v.sessions, events: v.events, users: v.users.size }));

  // --- session shape ---
  const durations = sessions.map((s) => Math.max(0, (Date.parse(s.last_seen_at) - Date.parse(s.started_at)) / 1000));
  durations.sort((a, b) => a - b);
  const median = durations.length ? durations[Math.floor(durations.length / 2)] : null;
  const platforms = {};
  for (const s of sessions) platforms[s.platform ?? "unknown"] = (platforms[s.platform ?? "unknown"] ?? 0) + 1;

  const bounced = [...bySession.values()].filter((b) => b.events.filter((e) => !VISIT_EVENTS.has(e.name)).length === 0).length;

  const realIds = [...byUser.values()].filter((u) => !u.anon).map((u) => u.id);
  const guestIds = [...byUser.values()].filter((u) => u.anon).map((u) => u.id);
  // The population a conversion question is actually about: everyone who ever
  // showed up as a guest, split by whether they got out. everGuest is the only
  // one of the three that does not move when someone signs up.
  const everGuestIds = [...byUser.values()].filter((u) => u.wasGuest).map((u) => u.id);
  const convertedIds = [...byUser.values()].filter((u) => u.converted).map((u) => u.id);
  rosters.tiles.users = roster(byUser.keys(), identity);
  rosters.tiles.realUsers = roster(realIds, identity);
  rosters.tiles.guestUsers = roster(guestIds, identity);
  rosters.tiles.everGuestUsers = roster(everGuestIds, identity);
  rosters.tiles.convertedUsers = roster(convertedIds, identity);
  rosters.tiles.sessions = roster(sessions.map((s) => s.user_id), identity);
  rosters.tiles.events = roster(events.map((e) => e.user_id), identity);
  rosters.tiles.bounced = roster(
    [...bySession.values()].filter((b) => b.events.filter((e) => !VISIT_EVENTS.has(e.name)).length === 0).map((b) => b.session.user_id),
    identity,
  );

  // --- what guests actually do past the open ---
  // "Did anything at all" is one funnel bar hiding four very different people:
  // someone who opened and left, someone who read, someone who wandered, and
  // someone who BUILT something. Only the last is an activation, and lumping
  // them makes a healthy make-rate look like idle traffic. Split explicitly.
  const MAKE = new Set(CFG.guestDepth?.makeEvents ?? []);
  const guestPeople = [...byUser.values()].filter((u) => u.wasGuest);
  const depthOf = (u) => {
    if ([...u.names].some((n) => MAKE.has(n))) return "made";
    if (u.views >= 3) return "explored";
    if ([...u.names].some((n) => !VISIT_EVENTS.has(n))) return "looked";
    return "openOnly";
  };
  const byDepth = { openOnly: [], looked: [], explored: [], made: [] };
  for (const u of guestPeople) byDepth[depthOf(u)].push(u.id);
  for (const [k, ids] of Object.entries(byDepth)) rosters.tiles[`guestDepth_${k}`] = roster(ids, identity);

  // What guests fire, and what they reach. Counted per PERSON, not per fire —
  // one guest reloading a page ten times is one person who saw it.
  const guestSet = new Set(guestPeople.map((u) => u.id));
  const guestEvents = events.filter((e) => guestSet.has(e.user_id));
  const tally = (rows, keyOf) => {
    const people = new Map();
    const fires = new Map();
    for (const r of rows) {
      const k = keyOf(r);
      if (k == null) continue;
      fires.set(k, (fires.get(k) ?? 0) + 1);
      if (!people.has(k)) people.set(k, new Set());
      people.get(k).add(r.user_id);
    }
    return [...people.entries()]
      .map(([k, s]) => ({ key: k, people: s.size, fires: fires.get(k), ids: [...s] }))
      .sort((a, b) => b.people - a.people || b.fires - a.fires);
  };
  const guestActions = tally(guestEvents.filter((e) => e.name !== "page.view"), (e) => e.name);
  const guestRoutes = tally(guestEvents.filter((e) => e.name === "page.view"), (e) => normalizeRoute(e.props?.route));
  for (const a of guestActions) rosters.events[`guestAction_${a.key}`] = roster(a.ids, identity);
  for (const r of guestRoutes) rosters.routes[`guestRoute_${r.key}`] = roster(r.ids, identity);

  const madeIds = new Set(byDepth.made);
  const guests = {
    people: guestPeople.length,
    sessions: sessions.filter((s) => s.is_guest).length,
    depth: {
      openOnly: byDepth.openOnly.length,
      looked: byDepth.looked.length,
      explored: byDepth.explored.length,
      made: byDepth.made.length,
    },
    converted: guestPeople.filter((u) => u.converted).length,
    // The rate that matters: of the guests who built something, how many stayed.
    convertedOfMade: guestPeople.filter((u) => u.converted && madeIds.has(u.id)).length,
    actions: guestActions.map(({ key, people, fires }) => ({ name: key, label: labelFor(key), people, fires })),
    routes: guestRoutes.slice(0, 20).map(({ key, people, fires }) => ({ route: key, people, fires })),
  };

  // Demand for pricing vs offers actually shown, guests only. These two numbers
  // are computed the same way and are meant to be read against each other: a
  // guest who walks to the pricing page is asking the question, and if the
  // offer count beneath it is zero then nothing answered. Derived rather than
  // written down, so it cannot go stale when the routes or the gating change.
  const pricingRouteSet = new Set(
    Object.entries(CFG.routes ?? {}).filter(([, v]) => v.intent === "pricing").map(([r]) => r),
  );
  const askedIds = new Set(
    guestEvents.filter((e) => e.name === "page.view" && pricingRouteSet.has(normalizeRoute(e.props?.route))).map((e) => e.user_id),
  );
  const offeredIds = new Set(guestEvents.filter((e) => e.name === "pro.offer_shown").map((e) => e.user_id));
  guests.pricing = { asked: askedIds.size, offered: offeredIds.size };
  rosters.tiles.guestAskedPricing = roster([...askedIds], identity);
  rosters.tiles.guestOffered = roster([...offeredIds], identity);

  // --- print/QR campaign attribution ---
  // A campaign session announces itself in landing_route's query part (the emitters append the
  // allowlisted ?code=..&utm_.. of the printed URL — see the marketing-studio request,
  // requests/2026-08-14-print-campaign-attribution.md). Grouped by code, with the three numbers
  // marketing actually asked for: who arrived, who converted mid-session, who SIGNED UP carrying
  // the code (account.created props.code — survives a reload, so it can attribute a signup whose
  // landing session fell outside the window).
  const campaignOf = (s) => {
    const route = s.landing_route ?? "";
    const q = route.indexOf("?");
    if (q < 0) return null;
    try {
      const p = new URLSearchParams(route.slice(q + 1));
      const code = p.get("code") ?? p.get("utm_campaign");
      // Our codes are short labels (letters/digits/underscore). A UUID here is the OAuth callback's
      // `?code=`, which michi recorded as a campaign until 2026-10-29 - same filter as campaigns.mjs.
      if (!code || !/^[a-z0-9_]{1,64}$/i.test(code)) return null;
      return { code, source: p.get("utm_source"), medium: p.get("utm_medium") };
    } catch {
      return null;
    }
  };
  const byCampaign = new Map();
  const campaignBucket = (code) => {
    if (!byCampaign.has(code)) {
      byCampaign.set(code, { code, source: null, medium: null, sessions: 0, people: new Set(), converted: new Set(), signups: new Set() });
    }
    return byCampaign.get(code);
  };
  for (const s of sessions) {
    const c = campaignOf(s);
    if (!c) continue;
    const b = campaignBucket(c.code);
    b.source ??= c.source;
    b.medium ??= c.medium;
    b.sessions++;
    b.people.add(s.user_id);
    if (s.upgraded_at || byUser.get(s.user_id)?.converted) b.converted.add(s.user_id);
  }
  for (const e of events) {
    if (e.name !== "account.created" || !e.props?.code) continue;
    const b = campaignBucket(String(e.props.code));
    b.people.add(e.user_id);
    b.signups.add(e.user_id);
  }
  const campaigns = [...byCampaign.values()]
    .map((b) => {
      rosters.tiles[`campaign_${b.code}`] = roster([...b.people], identity);
      return { code: b.code, source: b.source, medium: b.medium, sessions: b.sessions, people: b.people.size, converted: b.converted.size, signups: b.signups.size };
    })
    .sort((a, b) => b.people - a.people);

  // Where the event stream and the ground truth disagree. The stream can only
  // know about things that happened after instrumentation shipped, so a truth
  // row with no matching event is expected for old rows and a real miss for new
  // ones — the report shows both counts rather than picking one.
  const truthCheck = {};
  for (const [kind, rows] of Object.entries(truth)) {
    const mine = rows.filter((r) => r.app === key && !r.excluded);
    const evName = kind === "trial" ? "trial.start" : null;
    const withEvent = evName ? new Set(events.filter((e) => e.name === evName).map((e) => e.user_id)) : new Set();
    truthCheck[kind] = {
      users: new Set(mine.map((r) => r.user_id)).size,
      excludedUsers: new Set(rows.filter((r) => r.app === key && r.excluded).map((r) => r.user_id)).size,
      untracked: evName ? mine.filter((r) => !withEvent.has(r.user_id)).length : null,
      earliest: mine.length ? mine[0].ts : null,
    };
  }

  return {
    result: {
      windowDays: days,
      totals: {
        sessions: sessions.length,
        events: events.length,
        users: byUser.size,
        realUsers: realIds.length,
        guestUsers: guestIds.length,
        everGuestUsers: everGuestIds.length,
        convertedUsers: convertedIds.length,
        guestSessions: sessions.filter((s) => s.is_guest).length,
        upgradeSessions: sessions.filter((s) => s.upgraded_at).length,
        excludedSessions: allSessions.length - sessions.length,
        excludedEvents: allEvents.length - events.length,
        orphanEvents,
        bouncedSessions: bounced,
        medianSessionSecs: median,
        platforms,
        firstEventAt: events.length ? events[0].ts : null,
      },
      daily,
      eventsByName,
      routes,
      asks,
      funnels,
      guests,
      campaigns,
      truth: truthCheck,
    },
    rosters,
  };
}

for (const app of CFG.apps) {
  const key = app.key;
  if (skippedApps.has(key)) continue; // absent, not zero — warned above
  const appSessions = sessionRows.filter((s) => s.app === key);
  const appEvents = eventRows.filter((e) => e.app === key);

  // Identity is built from the FULL fetch, never per window: a person who
  // appears in the 24h slice must still resolve to a name even if the session
  // that carries their profile row started three weeks ago.
  // Guest-ness has two different tenses and they must not be confused.
  //   anon        — is_anonymous on auth.users, i.e. what they are NOW.
  //   wasGuest    — they opened at least one session as a guest. Stamped on the
  //                 session row at the time and never rewritten, so it survives
  //                 the upgrade. This is history and it is the honest one.
  //   convertedAt — the session that carried them across (upgraded_at).
  // Both apps upgrade a guest IN PLACE (updateUser/linkIdentity keep the same
  // uid), so a converted person's guest-era rows already carry their user_id —
  // the journey is joined for free. What is NOT free is the tense: reading anon
  // alone retro-labels a converted guest as "never was one" and deletes them
  // from every guest population, which is exactly backwards.
  const identity = new Map();
  for (const s of appSessions) {
    if (!identity.has(s.user_id)) {
      identity.set(s.user_id, {
        id: s.user_id,
        email: s.email,
        username: s.username,
        displayName: s.display_name,
        provider: s.provider ?? null,
        anon: !!s.anon,
        wasGuest: false,
        convertedAt: null,
      });
    }
    const ident = identity.get(s.user_id);
    if (s.is_guest) ident.wasGuest = true;
    if (s.upgraded_at && (!ident.convertedAt || s.upgraded_at < ident.convertedAt)) {
      ident.convertedAt = s.upgraded_at;
    }
  }

  const windows = {};
  const windowRosters = {};
  for (const days of WINDOWS) {
    const { result, rosters } = computeWindow(key, appSessions, appEvents, days, identity);
    windows[days] = result;
    windowRosters[days] = rosters;
  }
  const widest = windows[Math.max(...WINDOWS)];

  // --- instrumentation coverage ---
  // Window-independent on purpose. Whether a track() call site can fire is a
  // property of the code, so asking it of the last 24 hours would report every
  // rarely-used path as broken. Computed over ALL traffic, excluded accounts
  // included, for the same reason: our own QA pass is what proves a call site
  // works. `neverFiredReal` keeps the behavioural view separate.
  // `planned` names are specced but not built yet. They are kept out of the
  // "never fired" list, which is a bug signal — an event nobody has written
  // cannot have a broken call site, and mixing the two hides the real ones.
  const declaredAll = Object.entries(TAX).filter(([, v]) => (v.apps ?? []).includes(key));
  const declared = declaredAll.filter(([, v]) => !v.planned).map(([n]) => n);
  const planned = declaredAll.filter(([, v]) => v.planned).map(([n]) => n);
  const seenAny = new Set(appEvents.map((e) => e.name));
  const seenReal = new Set(appEvents.filter((e) => !e.excluded).map((e) => e.name));
  const neverFired = declared.filter((n) => !seenAny.has(n));
  const neverFiredReal = declared.filter((n) => seenAny.has(n) && !seenReal.has(n));
  // A planned event that has started firing has shipped — say so, so the gap
  // list and the data cannot disagree about what is done.
  const plannedLanded = planned.filter((n) => seenAny.has(n));
  const unrecognised = [...seenAny].filter((n) => !(n in TAX));

  out.apps[app.id] = {
    name: app.name,
    eventKey: key,
    windows,
    coverage: {
      declared: declared.length,
      fired: declared.length - neverFired.length,
      neverFired,
      neverFiredReal,
      planned,
      plannedLanded,
      unrecognised,
    },
  };

  // Journeys: identity-bearing, gitignored. Newest session first — that is the
  // order anyone actually reads them in. Not windowed: the report filters these
  // client-side by timestamp when the toggle moves, so one copy serves all four.
  const sessions = appSessions.filter((s) => !s.excluded);
  const events = appEvents.filter((e) => !e.excluded);
  const bySession = new Map();
  for (const s of sessions) bySession.set(s.id, { session: s, events: [] });
  for (const e of events) bySession.get(e.session_id)?.events.push(e);

  journeys.apps[app.id] = {
    name: app.name,
    rosters: windowRosters,
    sessions: [...bySession.values()]
      .sort((a, b) => (a.session.started_at < b.session.started_at ? 1 : -1))
      .map(({ session: s, events: evs }) => ({
        id: s.id,
        user: userLabel(identity.get(s.user_id) ?? { id: s.user_id }),
        email: s.email ?? null,
        userId: s.user_id.slice(0, 8),
        // Started as a guest. Stays true on the session that upgraded — that is
        // the point: the row records what they were when they walked in, and
        // upgradedAt records when that stopped being true.
        guest: s.anon || s.is_guest,
        landing: s.landing_route ?? null,
        upgradedAt: s.upgraded_at ?? null,
        converted: !!identity.get(s.user_id)?.convertedAt,
        platform: s.platform,
        appVersion: s.app_version,
        startedAt: s.started_at,
        lastSeenAt: s.last_seen_at,
        durationSecs: Math.max(0, Math.round((Date.parse(s.last_seen_at) - Date.parse(s.started_at)) / 1000)),
        events: evs.map((e) => ({
          name: e.name,
          label: labelFor(e.name),
          milestone: TAX[e.name]?.milestone === true,
          pricing: e.name === "page.view" && pricingRoutes.has(normalizeRoute(e.props?.route)),
          ts: e.ts,
          props: e.props && Object.keys(e.props).length ? e.props : null,
        })),
      })),
  };

  const t = widest.totals;
  const short = windows[Math.min(...WINDOWS)].totals;
  console.log(
    `${app.name.padEnd(12)} ${String(t.sessions).padStart(4)} sessions  ${String(t.events).padStart(5)} events  ` +
      `${t.realUsers} account${t.realUsers === 1 ? "" : "s"} + ${t.guestUsers} guest${t.guestUsers === 1 ? "" : "s"}  ` +
      `(${Math.min(...WINDOWS) * 24}h: ${short.sessions} sess / ${short.events} ev` +
      ` · excluded: ${t.excludedSessions} sessions / ${t.excludedEvents} events)`,
  );
}

// History: keep prior days' rollups so the lane accumulates a record even
// though the source tables are read live each run.
let store = { history: {} };
if (existsSync(DATA_FILE)) {
  try { store = JSON.parse(readFileSync(DATA_FILE, "utf8")); } catch { /* start fresh on a corrupt file */ }
}
// ---------- feedback ----------
// One block per app, all-time, exclusions applied but STATED. Numbers only here;
// the written answers are handed to the sidecar below.
//
// `available` is the load-bearing field. A zero response count means nobody has
// answered yet; a missing table means we cannot see. Those are different facts
// and the digest prints different sentences for them, so the flag travels with
// the numbers rather than being inferred from a zero at the far end.
const FREE_TEXT = new Set(["one_thing", "broken", "want_other", "nps_why_low", "nps_why_mid", "nps_why_high"]);

// Prose must never reach the committed counts file, so the test cannot be a fixed
// list alone. Every "Other" box in the survey writes `<question>_other` (toPayload
// keeps it only while Other is picked), and a free-text answer that is not
// recognised as one falls through to `choices` below and gets counted as if it
// were an option id - which is how a typed sentence ends up in data/events.json.
// The suffix rule means a new Other box is safe the day it ships, with no edit here.
const isFreeText = (k) => FREE_TEXT.has(k) || k.endsWith("_other");

function buildFeedback(appKey) {
  const specced = (CFG.feedback?.specs ?? []).some((f) => f.app === appKey);
  if (!specced) return null;
  const mine = feedbackRows.filter((r) => r.app === appKey);
  const kept = mine.filter((r) => !r.excluded);
  const scores = kept.map((r) => r.nps).filter((n) => typeof n === "number");

  // Promoters minus detractors, the standard bands. Printed only with the counts
  // beside it: an NPS off four answers is a number, not a measurement, and the
  // digest is told the n so it can say so.
  const promoters = scores.filter((n) => n >= 9).length;
  const detractors = scores.filter((n) => n <= 6).length;

  // Every choice answer, counted. Which questions exist is the survey's business,
  // not this lane's - reading the keys off what arrived means a new question
  // appears here the day it is first answered, with no config to update.
  const choices = {};
  const ratings = {};
  for (const r of kept) {
    const a = r.answers ?? {};
    for (const [k, v] of Object.entries(a)) {
      if (isFreeText(k)) continue;
      if (typeof v === "number") {
        (ratings[k] ??= []).push(v);
      } else if (typeof v === "string") {
        ((choices[k] ??= {})[v] ??= 0), (choices[k][v] += 1);
      } else if (Array.isArray(v)) {
        for (const one of v) if (typeof one === "string") ((choices[k] ??= {})[one] ??= 0), (choices[k][one] += 1);
      }
    }
  }
  const avg = (xs) => (xs.length ? Math.round((xs.reduce((t, n) => t + n, 0) / xs.length) * 10) / 10 : null);

  return {
    available: readable("feedback", appKey),
    responses: kept.length,
    people: new Set(kept.map((r) => r.user_id)).size,
    guests: kept.filter((r) => r.was_guest).length,
    excluded: mine.length - kept.length,
    first: kept[0]?.ts ?? null,
    last: kept[kept.length - 1]?.ts ?? null,
    contactable: kept.filter((r) => r.contact_ok && r.contact_email).length,
    nps: {
      answered: scores.length,
      promoters,
      passives: scores.length - promoters - detractors,
      detractors,
      score: scores.length ? Math.round(((promoters - detractors) / scores.length) * 100) : null,
      average: avg(scores),
    },
    ratings: Object.fromEntries(Object.entries(ratings).map(([k, xs]) => [k, { n: xs.length, avg: avg(xs) }])),
    choices,
    withText: kept.filter((r) => Object.entries(r.answers ?? {}).some(([k, v]) => isFreeText(k) && typeof v === "string" && v.trim())).length,
  };
}

store.collectedAt = out.collectedAt;
store.truncation = out.truncation;
store.windowDays = out.windowDays;
store.windows = out.windows;
store.apps = out.apps;
/**
 * Is this entitlement MONEY yet?
 *
 * The database cannot answer directly - it stores no subscription status - so the period does it.
 * michi's stripe-checkout carries an in-app trial onto the Stripe subscription with `trial_end`,
 * and Stripe then opens the subscription on a $0 invoice for exactly that long. The entitlement
 * that lands says source 'stripe' and interval 'month' while covering three days, which is not a
 * month anybody paid for.
 *
 * So a row whose first period is far shorter than its own billing interval is a subscription in
 * its trial window: real, card attached, and worth nothing until it renews. Called `trialing`,
 * counted apart from `paid`, and never added to revenue.
 *
 * This matters because it already misled us. On 2026-09-29 the email announced the first paying
 * customer off a $0.00 invoice - the second time a trial-shaped row has been read as revenue,
 * after the tier_pro rows that trials grant directly.
 *
 * `manual` is ours by hand and is neither.
 */
const PERIOD_FLOOR_DAYS = { month: 20, year: 300 };
// ONLY A PAYMENT PROVIDER CAN MAKE A ROW "PAID". The test used to be "source is not
// 'manual'", and on 2026-10-12 that read two contest prizes (source
// 'contest-first-annual', a year of PRO for each winner) as revenue and would have put
// "2 paying" in the email for an app with no paying customers. Every source that is not
// one of these is a grant: revenue-shaped, not revenue, and named by its source.
const PAYMENT_PROVIDERS = new Set(["stripe", "apple"]);
// A one-off sale: a full-binder PDF bought through Checkout in payment mode. Not a
// subscription, so none of the term logic below applies, and it must not count as a
// paying subscriber - it is revenue once, not a run-rate.
const isOneOff = (r) => String(r.product ?? "").startsWith("pdf_binder:");
// A HOLIDAY TRIAL (michi MIC-073, live 2026-11-27): Stripe checkout trials that all end on one
// fixed instant, 2027-01-01T08:00:00Z, instead of after 3 days. A monthly one runs about 35 days,
// longer than its own interval, so the period-floor test below read it as PAID - on 2026-11-27 the
// one live holiday trialist was counted as a paying subscriber. Same rule as michi's own
// MoneyPanel kindOf (michi be51e0b): source 'stripe' and expires_at within an hour of the fixed
// end. After the Jan 1 charge the term ends Feb 1, so the row reads as paid again on its own.
// Holiday trials write no pro_trials row, so they never appear among the free-days trials.
const HOLIDAY_TRIAL_ENDS = ["2027-01-01T08:00:00Z"].map((t) => Date.parse(t));
const isHolidayTrial = (r) =>
  r.source === "stripe" && !!r.expires_at && HOLIDAY_TRIAL_ENDS.some((t) => Math.abs(Date.parse(r.expires_at) - t) < 3_600_000);
// A FREE-DAYS ROW THAT OUTLIVED ITS CHECKOUT. Cancelling a holiday trial ends PRO at once (the
// webhook ends the Stripe row at the moment of cancelling) but leaves pro_trials.expires_at on
// Jan 1. Caught 2026-11-29: @gabe started a holiday trial at 23:28 UTC on Nov 27, cancelled at
// 23:36, and the email listed them both "In trial, 33 days left" and "Lapsed". A running trial
// row whose owner has a Stripe row granted within a day of the trial start, cancelled, and already
// ended is that trial, over. Dropped from the running trials; the Lapsed line carries it.
{
  const endedEarly = purchaseRows.filter(
    (r) => r.source === "stripe" && r.cancelled_at && r.expires_at && Date.parse(r.expires_at) < Date.now(),
  );
  for (let i = activeTrialRows.length - 1; i >= 0; i--) {
    const t = activeTrialRows[i];
    const start = Date.parse(t.started_at);
    if (endedEarly.some((r) => r.app === t.app && r.user_id === t.user_id && Math.abs(Date.parse(r.ts) - start) < 86_400_000)) {
      activeTrialRows.splice(i, 1);
    }
  }
}
function purchaseKind(r) {
  if (!PAYMENT_PROVIDERS.has(r.source ?? "")) return "comped";
  if (isOneOff(r)) return "oneoff";
  if (isHolidayTrial(r) && Date.parse(r.expires_at) >= Date.now()) return "trialing";
  // A subscription whose term has already ended is not inside anything - not a
  // trial, not paying. It lapsed. (A $0 Stripe trial that was never charged.)
  if (r.expires_at && Date.parse(r.expires_at) < Date.now()) return "lapsed";
  // No end date is a perpetual grant, which is as paid as it gets.
  if (!r.expires_at) return "paid";
  const floor = PERIOD_FLOOR_DAYS[r.interval ?? ""];
  if (!floor) return "paid"; // unknown cadence: do not invent a trial
  const days = (Date.parse(r.expires_at) - Date.parse(r.ts)) / DAY_MS_T;
  return days < floor ? "trialing" : "paid";
}

const DAY_MS_T = 86_400_000;
const daysLeft = (iso) => Math.max(0, Math.ceil((Date.parse(iso) - Date.now()) / DAY_MS_T));

for (const [id, a] of Object.entries(store.apps)) {
  const key = CFG.apps.find((x) => x.id === id)?.key;
  if (!key) continue;
  const fb = buildFeedback(key);
  if (fb) a.feedback = fb;
  if ((CFG.purchases?.specs ?? []).some((b) => b.app === key)) {
    const mine = purchaseRows.filter((r) => r.app === key && !r.excluded);
    for (const r of mine) r.kind = purchaseKind(r);
    // `manual` is a grant WE made. Revenue-shaped, and not revenue. Counted
    // apart rather than filtered out, because a comped account quietly dropped
    // is how a fleet forgets it comped anyone.
    const bought = mine.filter((r) => r.kind === "paid");
    // Monthly run-rate from the stamped prices: a yearly amount is spread over 12.
    // A bundle price stamps the same amount on each product row it grants, so the
    // sum is over distinct (user, lookup key), not over rows. Rows with no price
    // are COUNTED as unpriced rather than summed as $0 - "price not recorded" is a
    // different sentence from "free".
    const seenPrice = new Set();
    let mrrMinor = 0, priced = 0, unpriced = 0, currency = null;
    for (const r of bought) {
      if (r.unit_amount_minor == null) { unpriced += 1; continue; }
      const k = `${r.user_id}|${r.price_lookup_key ?? r.product}`;
      if (seenPrice.has(k)) continue;
      seenPrice.add(k);
      priced += 1;
      currency ??= r.currency ?? null;
      mrrMinor += r.interval === "year" ? Math.round(r.unit_amount_minor / 12) : r.unit_amount_minor;
    }
    // One-off sales (PDF binders): how many, and the sum of the ones with a price.
    const oneOffs = mine.filter((r) => r.kind === "oneoff");
    const oneOffMinor = oneOffs.reduce((n, r) => n + (r.unit_amount_minor ?? 0), 0);
    a.purchases = {
      available: readable("purchases", key),
      oneOff: oneOffs.length,
      oneOffMinor,
      oneOffUnpriced: oneOffs.filter((r) => r.unit_amount_minor == null).length,
      oneOffLast24h: oneOffs.filter((r) => Date.now() - Date.parse(r.ts) < DAY_MS_T).length,
      mrrMinor,
      priced,
      unpriced,
      currency,
      count: bought.length,
      trialing: mine.filter((r) => r.kind === "trialing").length,
      // Of those, holiday trials (fixed Jan 1 end); the rest are 3-day checkout trials.
      holidayTrialing: mine.filter((r) => r.kind === "trialing" && isHolidayTrial(r)).length,
      // Holiday trials ever seen in the ledger: running, or ended uncharged. A converted one
      // renews to Feb 1 and leaves this count, so read it as "on or past a holiday trial, unpaid".
      holidayTrials: mine.filter((r) => isHolidayTrial(r)).length,
      lapsed: mine.filter((r) => r.kind === "lapsed").length,
      // Renewal turned off but the term is still running: a paid row that will not renew, or a
      // $0 trial nobody is going to be charged for. Read from the entitlements.cancelled_at
      // column (michi migration 20261014120000); rows written before it carry NULL, which reads
      // as "renews" - the honest default, since every live subscription event re-stamps it.
      cancelled: mine.filter((r) => (r.kind === "paid" || r.kind === "trialing") && r.cancelled_at).length,
      comped: mine.filter((r) => r.kind === "comped").length,
      excluded: purchaseRows.filter((r) => r.app === key && r.excluded).length,
      newestAt: bought[0]?.ts ?? null,
    };
  }
  if ((CFG.puzzle?.specs ?? []).some((z) => z.app === key)) {
    const mine = puzzlePlayRows.filter((r) => r.app === key && !r.excluded);
    const byDay = {};
    for (const r of mine) {
      const d = (byDay[r.publish_on] ??= { day: r.publish_on, opened: 0, answered: 0, correct: 0, guesses: null });
      d.opened += 1;
      if (r.answered_at) d.answered += 1;
      if (r.correct) d.correct += 1;
    }
    // GUESSES COME FROM THE STREAM, AND ONLY THE STREAM. puzzle_plays keeps one row per
    // person per puzzle holding the guess that was ACCEPTED - every guess in that table is
    // right by construction, so "answered" and "correct" above can never differ and a wrong
    // guess is invisible to ground truth. puzzle.guess_submitted fires per attempt with
    // `hit`, joined to the puzzle by its id in props. Reported as stream data: it only
    // reaches back WINDOW_DAYS, and a page rewrite can drop the call site (it has before).
    for (const [pid, g] of guessesByPuzzle(key)) {
      const day = puzzleDayOf.get(pid);
      if (!day || !byDay[day]) continue;
      byDay[day].guesses = { tries: g.tries, wrong: g.wrong, people: g.people.size };
    }
    a.puzzle = {
      available: readable("puzzle", key),
      excluded: puzzlePlayRows.filter((r) => r.app === key && r.excluded).length,
      // Newest first, and capped - the email shows the last few days, not the
      // whole history, and the studio report has the rest.
      days: Object.values(byDay).sort((x, y) => (x.day < y.day ? 1 : -1)).slice(0, 7),
    };
  }
  if ((CFG.trials?.specs ?? []).some((t) => t.app === key)) {
    const mine = activeTrialRows.filter((r) => r.app === key);
    const kept = mine.filter((r) => !r.excluded);
    // Counts only here. WHO is on a trial is a list of named people and belongs
    // in the sidecar with every other roster.
    a.activeTrials = {
      available: readable("trials", key),
      count: kept.length,
      excluded: mine.length - kept.length,
      endingWithin3Days: kept.filter((r) => daysLeft(r.expires_at) <= 3).length,
      soonestEnd: kept[0]?.expires_at ?? null,
    };
  }
}
store.history ??= {};
for (const [id, a] of Object.entries(out.apps)) {
  for (const d of a.windows[Math.max(...WINDOWS)].daily) {
    if (d.sessions || d.events) ((store.history[id] ??= {})[d.day] = { sessions: d.sessions, events: d.events, users: d.users });
  }
}

mkdirSync(dirname(DATA_FILE), { recursive: true });
writeFileSync(DATA_FILE, JSON.stringify(store, null, 2));
console.log(`\nWrote ${DATA_FILE}`);
// A fleet-wide name lookup. The per-app `identity` map is built inside
// computeWindow and is long out of scope here, and a feedback row can come from
// somebody whose sessions all fell outside the 30-day fetch - they still get a
// name where one is known, and an id stub where it is not.
const identityAll = new Map();
for (const s of sessionRows) {
  if (!identityAll.has(s.user_id)) {
    identityAll.set(s.user_id, {
      id: s.user_id,
      email: s.email,
      username: s.username,
      displayName: s.display_name,
      provider: s.provider ?? null,
      anon: !!s.anon,
    });
  }
}

// Who bought what, newest first.
for (const [id, a] of Object.entries(journeys.apps)) {
  const key = CFG.apps.find((x) => x.id === id)?.key;
  if (!key || !(CFG.purchases?.specs ?? []).some((b) => b.app === key)) continue;
  a.purchases = purchaseRows
    .filter((r) => r.app === key && !r.excluded)
    .map((r) => ({
      user: userLabel(identityAll.get(r.user_id) ?? { id: r.user_id }),
      product: r.product,
      kind: purchaseKind(r),
      holiday: isHolidayTrial(r),
      source: r.source ?? "unknown",
      interval: r.interval ?? null,
      at: r.ts,
      expiresAt: r.expires_at ?? null,
      prints: r.term_print_allocation ?? null,
      amountMinor: r.unit_amount_minor ?? null,
      currency: r.currency ?? null,
      lookupKey: r.price_lookup_key ?? null,
      cancelledAt: r.cancelled_at ?? null,
    }));
}

// Who opened, who guessed (and how often), who got it right - named, newest puzzle first.
for (const [id, a] of Object.entries(journeys.apps)) {
  const key = CFG.apps.find((x) => x.id === id)?.key;
  if (!key || !(CFG.puzzle?.specs ?? []).some((z) => z.app === key)) continue;
  const byDay = {};
  for (const [pid, g] of guessesByPuzzle(key)) {
    const day = puzzleDayOf.get(pid);
    if (!day) continue;
    const d = (byDay[day] ??= { day, opened: [], answered: [], correct: [], guessers: [] });
    // One entry per person: "@name (4 tries, 3 wrong)" - the stream has the misses.
    for (const [uid, t] of g.people) {
      const who = userLabel(identityAll.get(uid) ?? { id: uid });
      d.guessers.push({ who, tries: t.tries, wrong: t.wrong });
    }
  }
  for (const r of puzzlePlayRows.filter((r) => r.app === key && !r.excluded)) {
    const d = (byDay[r.publish_on] ??= { day: r.publish_on, opened: [], answered: [], correct: [], guessers: [] });
    const who = userLabel(identityAll.get(r.user_id) ?? { id: r.user_id });
    d.opened.push(who);
    // Answered and correct are SUBSETS of opened, not separate populations: a
    // name appears in two lists on purpose, because "10 played, 3 correct" is
    // one group of ten with three outcomes, never thirteen people.
    if (r.answered_at) d.answered.push(who);
    if (r.correct) d.correct.push(who);
  }
  a.puzzle = Object.values(byDay).sort((x, y) => (x.day < y.day ? 1 : -1)).slice(0, 7);
}

// Who is mid-trial, soonest to expire first - the order it is acted on.
for (const [id, a] of Object.entries(journeys.apps)) {
  const key = CFG.apps.find((x) => x.id === id)?.key;
  if (!key || !(CFG.trials?.specs ?? []).some((t) => t.app === key)) continue;
  a.activeTrials = activeTrialRows
    .filter((r) => r.app === key && !r.excluded)
    .map((r) => ({
      user: userLabel(identityAll.get(r.user_id) ?? { id: r.user_id }),
      startedAt: r.started_at,
      expiresAt: r.expires_at,
      daysLeft: daysLeft(r.expires_at),
      // What they were actually granted, which is not always what today's copy
      // says: the michi trial went from 14 days to 3 on 2026-09-20, so a trial
      // opened before that is still running on the old length and a reader
      // comparing it to the current button would think it was wrong.
      grantedDays: Math.round((Date.parse(r.expires_at) - Date.parse(r.started_at)) / DAY_MS_T),
    }));
}

// The written answers, and the addresses of people who asked to be replied to.
// Sidecar ONLY - this is the half of feedback that can never be committed.
for (const [id, a] of Object.entries(journeys.apps)) {
  const key = CFG.apps.find((x) => x.id === id)?.key;
  if (!key || !(CFG.feedback?.specs ?? []).some((f) => f.app === key)) continue;
  a.feedback = feedbackRows
    .filter((r) => r.app === key && !r.excluded)
    .map((r) => ({
      at: r.ts,
      user: userLabel(identityAll.get(r.user_id) ?? { id: r.user_id, anon: r.was_guest }),
      nps: r.nps ?? null,
      text: Object.fromEntries(
        Object.entries(r.answers ?? {}).filter(([k, v]) => isFreeText(k) && typeof v === "string" && v.trim()),
      ),
      // THE WHOLE RESPONSE, not only its prose (owner, 2026-10-02). `text` above is
      // what someone wrote; this is everything they answered, which for the first
      // real response was all of it - nine numbers and not one sentence. The digest
      // used to show per-response detail only for responses carrying text, so that
      // response existed in the averages and nowhere else, and the owner could read
      // the section as "no detail available" when the detail was sitting right here.
      answers: r.answers ?? {},
      context: r.context ?? {},
      guest: !!r.was_guest,
      version: r.survey_version ?? null,
      // Only where they ticked the box. An address they did not offer is not ours to reprint.
      contact: r.contact_ok ? (r.contact_email ?? null) : null,
    }))
    .reverse();
}

writeFileSync(JOURNEYS_FILE, JSON.stringify(journeys, null, 2));
console.log(`Wrote ${JOURNEYS_FILE} (gitignored - contains emails)`);
