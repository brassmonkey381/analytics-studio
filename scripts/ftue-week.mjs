// Weekly Michi new-user report (ANA-018): where new people leave, one Monday-to-Sunday Pacific week at a
// time, next to the week before, plus trend lines over every stored week. Read-only on the Michi
// database; website sessions only.
//
//   node scripts/ftue-week.mjs                 # the latest full week (Mon-Sun) + the trend charts
//   node scripts/ftue-week.mjs --weeks 24      # backfill: the last 24 full weeks, then the trends
//   node scripts/ftue-week.mjs --week 2026-12-21   # the week containing that date
//   node scripts/ftue-week.mjs --no-charts     # numbers only
//
// Writes, all under state/ftue-week/ (gitignored):
//   weeks/<monday>.json        one numbers file per week (counts only; no ids, names or emails)
//   <monday>_<sunday>/         the latest week: numbers.json, findings.md, 7 comparison PNGs
//   trends/all/, trends/last8/ line charts redrawn from every stored week file, plus trends.json
// Each run stores the weeks it computed and redraws the trends from everything stored, so a Monday
// run adds one point.
//
// Definitions follow Triage's 2026-12-28 study (triage-studio/state/ftue/2026-12-28/DEFINITIONS.md);
// scripts/lib/ftue.mjs lists the three places this version differs and why. Short version:
//   - new user = first seen in the week, no session before it, user row created in it, not an account
//     from before (all history checked), and has events.
//   - a day is a Pacific day; "came back within 1 day" = a later visit starting on the next Pacific
//     day, counted only for people whose next day is fully over.
//   - sign-up = account.created before the week ends.
//   - every rate carries its count and base; a base under 15 people is marked small.
//   - a metric is not computed for a week its events were not yet tracked in; the week tracking
//     started is marked partial. Weeks before the first stored session are marked missing.
// Site and tracking changes to mark on the trend lines: config/ftue-changes.json.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { ROOT, loadEnv, runSql, exclusionCte, isoDate, startOfDay, parseTs, sqlStr } from "./lib/studio.mjs";
import { buildPeople, DEPTHS, pday } from "./lib/ftue.mjs";

const REF = "piikwvntldytjejxmcla"; // Michi's Supabase project (shared with tcgscan; rows filtered by app)
const MICHI_REPO = "C:/Users/Brian/source/repos/tcgscan/michi-maker";
const SMALL = 15;
const DAY = 86400000;

// ---------- args ----------
const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
const addDays = (d, n) => new Date(Date.parse(d + "T00:00:00Z") + n * DAY).toISOString().slice(0, 10);
const today = isoDate(new Date());
const mondayOf = (d) => addDays(d, -((new Date(d + "T00:00:00Z").getUTCDay() + 6) % 7));
const lastFull = arg("--week") ? mondayOf(arg("--week")) : addDays(mondayOf(today), -7);
if (addDays(lastFull, 6) >= today) throw new Error(`week ${lastFull} is not over yet`);
const nWeeks = Math.max(1, parseInt(arg("--weeks") || "1", 10));
const weekOf = (mon) => ({ monday: mon, from: mon, to: addDays(mon, 6), start: startOfDay(mon), end: startOfDay(addDays(mon, 7)) });
const targets = Array.from({ length: nWeeks }, (_, i) => weekOf(addDays(lastFull, -7 * (nWeeks - 1 - i))));
const W = weekOf(lastFull), P = weekOf(addDays(lastFull, -7));
const from = W.from, to = W.to, prevFrom = P.from, prevTo = P.to;
const BASE = join(ROOT, "state", "ftue-week");
const OUT = join(BASE, `${from}_${to}`);
const floorDay = addDays(targets[0].monday, -7);

loadEnv();
const ro = (sql) => runSql(REF, `set transaction read only; with ${exclusionCte("michi-maker")} ${sql}`);
const floorIso = new Date(startOfDay(floorDay)).toISOString();
const now = Date.now();

// ---------- fetch ----------
console.log(`weeks ${targets[0].from}..${to} (${nWeeks}, Mon-Sun Pacific); fetching from ${floorIso}`);
const webSessions = `select s.id from public.analytics_sessions s
  where s.app = 'michi' and s.platform = 'web' and (s.user_id is null or s.user_id not in (select id from excluded_users))`;
const sessRows = await ro(`
  select s.id, s.user_id, s.is_guest, to_jsonb(s)->>'landing_route' as landing, s.app_version, s.started_at, s.last_seen_at
  from public.analytics_sessions s
  where s.app = 'michi' and s.platform = 'web' and s.user_id is not null
    and s.user_id not in (select id from excluded_users)
    and (s.started_at >= ${sqlStr(floorIso)}
         or exists (select 1 from public.analytics_events e where e.session_id = s.id and e.ts >= ${sqlStr(floorIso)}))`);
const events = [];
const days = []; for (let d = floorDay; d <= today; d = addDays(d, 1)) days.push(d);
for (let i = 0; i < days.length; i += 6) {
  const batch = await Promise.all(days.slice(i, i + 6).map((d) => {
    const a = new Date(startOfDay(d)).toISOString(), b = new Date(startOfDay(addDays(d, 1))).toISOString();
    return ro(`select e.session_id, e.name, e.props, e.ts from public.analytics_events e
      where e.app = 'michi' and e.ts >= ${sqlStr(a)} and e.ts < ${sqlStr(b)} and e.session_id in (${webSessions})`);
  }));
  for (const rows of batch) events.push(...rows);
  if (days.length > 20) process.stdout.write(`\r  events through ${days[Math.min(i + 5, days.length - 1)]}: ${events.length}`);
}
if (days.length > 20) process.stdout.write("\n");
const userIds = [...new Set(sessRows.map((r) => r.user_id))];
const meta = new Map();
for (let i = 0; i < userIds.length; i += 500) {
  const chunk = userIds.slice(i, i + 500).map(sqlStr).join(",");
  const rows = await ro(`select u.id, u.created_at, coalesce(u.is_anonymous, false) as anon,
      exists (select 1 from public.analytics_sessions s where s.user_id = u.id and s.app = 'michi' and s.started_at < ${sqlStr(floorIso)}) as before
    from auth.users u where u.id in (${chunk})`);
  for (const r of rows) meta.set(r.id, { createdAt: r.created_at ? parseTs(r.created_at).getTime() : null, isAnonymous: r.anon, sessionBefore: r.before });
}
console.log(`fetched ${sessRows.length} sessions, ${events.length} events, ${meta.size} user rows`);

// ---------- people ----------
const bySess = new Map(sessRows.map((r) => [r.id, {
  id: r.id, userId: r.user_id, guest: r.is_guest, landing: r.landing, appVersion: r.app_version,
  startedAt: parseTs(r.started_at).getTime(), lastSeenAt: parseTs(r.last_seen_at).getTime(), events: [],
}]));
for (const e of events) { const s = bySess.get(e.session_id); if (s) s.events.push({ name: e.name, props: e.props || {}, t: parseTs(e.ts).getTime() }); }
const people = buildPeople([...bySess.values()], meta, now);

const isNewIn = (p, w) => p.hasEvents && p.firstSeen >= w.start && p.firstSeen < w.end
  && p.earliestSessionStart >= w.start - 60000 && !p.sessionBeforeFloor
  && (p.earliestCreated == null || p.earliestCreated >= w.start - GAP_TOL)
  && !(p.priorAccount);
const GAP_TOL = 30 * 60 * 1000;

// ---------- numbers ----------
const rate = (k, n) => ({ count: k, n, pct: n ? Math.round((1000 * k) / n) / 10 : null, ...(n < SMALL ? { small: true } : {}) });
const median = (a) => { if (!a.length) return null; const s = [...a].sort((x, y) => x - y); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const ROUTE_NAMES = { "/binder/:id": "Binder editor", "/": "Home", "/discover": "Discover", "/new-binder": "New-binder wizard", "/michi-method": "Michi Method",
  "/my-binders": "My Binders", "/browse": "Browse cards", "/auth-callback": "Sign-in return", "/plans": "Plans", "/learn": "Learn", "/binder/:example": "Example binder" };

function measure(w) {
  const nu = people.filter((p) => isNewIn(p, w));
  const signedUp = (p) => p.signedUp && p.signupMs < w.end;
  const su = nu.filter(signedUp), guests = nu.filter((p) => !signedUp(p));
  const N = nu.length;
  const out = { window: `${w.from}..${w.to}`, newUsers: N, guestOnly: guests.length, signedUp: su.length,
    looksAutomated: nu.filter((p) => p.looksAutomated).length };
  // device x account
  out.byDevice = {};
  for (const d of ["desktop", "phone", "tablet", null]) {
    const g = nu.filter((p) => p.device === d);
    out.byDevice[d ?? "unknown"] = { all: g.length, guest: g.filter((p) => !signedUp(p)).length, signedUp: g.filter(signedUp).length };
  }
  // how far in the first visit
  out.howFar = Object.fromEntries(DEPTHS.map(([k]) => [k, rate(nu.filter((p) => p.first.depth === k).length, N)]));
  // where one-visit people ended: had their next day fully over and no other visit by the end of it
  const oneVisit = nu.filter((p) => p.eligible_d1 && !p.visitStarts.slice(1).some((t) => pday(t) <= pday(p.firstSeen) + 1));
  const ends = {};
  for (const p of oneVisit) { const r = p.first.lastEventRoute || "(no page)"; ends[r] = (ends[r] || 0) + 1; }
  out.onlyVisitEnded = { n: oneVisit.length, routes: Object.entries(ends).sort((a, b) => b[1] - a[1]).map(([route, k]) => ({ route, label: ROUTE_NAMES[route] || route, ...rate(k, oneVisit.length) })) };
  // start-a-binder funnel (pressed a landing "enter_" button; steps anywhere in the first visit)
  const hero = nu.filter((p) => p.first.landingCtaEnter);
  const hf = (fn) => rate(hero.filter((p) => fn(p.first)).length, hero.length);
  out.startABinderFunnel = { n: hero.length,
    openedWizard: hf((f) => f.wizardShown > 0), pickedKind: hf((f) => f.wizardKind > 0), createdBinder: hf((f) => f.wizardCreate > 0),
    placedByHand: hf((f) => f.cardsAdded > 0), placed5: hf((f) => f.cardsAdded >= 5) };
  // all new users: wizard and first card, whatever the entry
  out.firstVisitSteps = { n: N, landingButton: rate(nu.filter((p) => p.first.landingCta > 0).length, N), wizardShown: rate(nu.filter((p) => p.first.wizardShown > 0).length, N),
    wizardCreate: rate(nu.filter((p) => p.first.wizardCreate > 0).length, N), firstCardByHand: rate(nu.filter((p) => p.first.cardsAdded > 0).length, N),
    openedABinder: rate(nu.filter((p) => p.first.reachedEditor).length, N) };
  // cards placed by hand
  const buckets = [["0", (c) => c === 0], ["1-4", (c) => c >= 1 && c <= 4], ["5-8", (c) => c >= 5 && c <= 8], ["9-17", (c) => c >= 9 && c <= 17], ["18+", (c) => c >= 18]];
  const hist = (g, sc) => Object.fromEntries(buckets.map(([k, fn]) => [k, rate(g.filter((p) => fn(p[sc].cardsAdded)).length, g.length)]));
  out.cardsPlaced = { guestsFirstVisit: hist(guests, "first"), signedUpSignupVisit: hist(su.filter((p) => p.signupVisit), "signupVisit"),
    newUsersMedianFirstVisit: median(nu.map((p) => p.first.cardsAdded)), cardsInBindersAnyWayNone: rate(nu.filter((p) => !p.first.hasCardsAnyWay).length, N) };
  // searches
  const srch = (g, sc) => { const h = g.filter((p) => p[sc]); const n = h.length; const c = (k) => rate(h.filter((p) => p[sc][k]).length, n);
    return { n, similarity: c("usedSimilarity"), theme: c("usedTheme"), color: c("usedColor"), any: c("usedAnySearch3") }; };
  out.search = { newUsersFirstVisit: srch(nu, "first"), guestsFirstVisit: srch(guests, "first"),
    openedABinderFirstVisit: srch(nu.filter((p) => p.first.reachedEditor), "first"), signedUpSignupVisit: srch(su, "signupVisit") };
  // come back within 1 day
  const d1 = (g, pre = "") => { const el = g.filter((p) => p[`eligible_${pre}d1`]); return rate(el.filter((p) => p[`returned_${pre}d1`]).length, el.length); };
  out.cameBackD1 = { newUsers: d1(nu), guests: d1(guests), signedUpFromSignupDay: d1(su, "after_signup_") };
  // sign-ups
  out.signups = { ...rate(su.length, N), inFirstVisit: su.filter((p) => p.signedUpInFirstVisit).length,
    viaOauth: su.filter((p) => p.signupVia === "oauth").length, viaGuestUpgrade: su.filter((p) => p.signupVia === "guest_upgrade").length,
    medianSecsToSignup: median(su.map((p) => Math.round((p.signupMs - p.firstSeen) / 1000))) };
  out.medianActiveSecsFirstVisit = median(nu.map((p) => p.first.activeSecs));
  return out;
}

// save errors (MIC-100): every web member and guest, not just new users
function saveErrors(w) {
  const rows = [];
  for (const s of bySess.values()) for (const e of s.events) if (e.name.startsWith("save_error.") && e.t >= w.start && e.t < w.end) rows.push({ ...e, userId: s.userId });
  const by = {}; for (const r of rows) by[r.name] = (by[r.name] || 0) + 1;
  const shown = rows.filter((r) => r.name === "save_error.shown");
  const ppl = new Set(shown.map((r) => r.userId));
  const anon = [...ppl].filter((id) => meta.get(id)?.isAnonymous).length;
  const cls = {}; for (const r of shown) { const k = `${r.props.edit || "?"} / ${r.props.error_class || "?"}`; cls[k] = (cls[k] || 0) + 1; }
  const pb = rows.filter((r) => r.name === "save_error.put_back");
  const left = rows.filter((r) => r.name === "save_error.checked").reduce((m, r) => ({ cards: m.cards + (r.props.cards || 0), art: m.art + (r.props.art || 0), other: m.other + (r.props.other || 0) }), { cards: 0, art: 0, other: 0 });
  return { events: by, incidents: shown.length, people: ppl.size, guests: anon, members: ppl.size - anon, causes: cls, leftBehind: left,
    putBack: { tried: pb.length, restoredAll: pb.filter((r) => (r.props.failed || 0) === 0 && (r.props.restored || 0) >= (r.props.tried || 0)).length },
    note: "Website only, live from 2026-12-24 ~20:20 PT. Zero before that date means not tracked. Losses with no banner are not visible." };
}

// changes in the Michi repo during the window (commit dates, not deploy times)
function changes(w) {
  const since = new Date(w.start).toISOString(), until = new Date(w.end).toISOString();
  const git = (...a) => execFileSync("git", ["-C", MICHI_REPO, ...a], { encoding: "utf8", maxBuffer: 1 << 26 });
  let log;
  try { log = git("log", `--since=${since}`, `--until=${until}`, "--format=%h%x09%ad%x09%s", "--date=format-local:%m-%d %H:%M"); }
  catch (e) { return { error: e.message.split("\n")[0] }; }
  const commits = log.trim() ? log.trim().split("\n").map((l) => { const [sha, at, subject] = l.split("\t"); return { sha, at, subject }; }) : [];
  const touching = (re) => new Set(git("log", `--since=${since}`, `--until=${until}`, "--format=@@%h", "--name-only").split("@@")
    .map((b) => b.trim().split("\n").map((x) => x.trim()).filter(Boolean)).filter((ls) => ls.slice(1).some((f) => re.test(f))).map((ls) => ls[0]));
  const tracking = touching(/analytics|Tracking\.ts|saveErrorTracking/i);
  const tracked = new Set(git("log", `--since=${since}`, `--until=${until}`, "--format=%h", "-G", "track\\(").split("\n").filter(Boolean));
  const firstRun = touching(/landing|app\/index\.tsx|new-binder|walkthrough|HolidayPopup|onboarding|welcome|discover/i);
  return { commits: commits.length,
    trackingChanges: commits.filter((c) => tracking.has(c.sha) || tracked.has(c.sha)),
    firstRunChanges: commits.filter((c) => firstRun.has(c.sha) && !(tracking.has(c.sha) || tracked.has(c.sha))),
    note: "Commit times (Pacific), not deploy times. Anything listed here can make this week unfair to compare with the week before." };
}

// landing button "enter_" flag lives on the first-visit events; add it to the scope after the fact
for (const p of people) if (p.first) p.first.landingCtaEnter = false;
{
  const byPersonFirst = new Map();
  for (const p of people) if (p.first) byPersonFirst.set(p, [Date.parse(p.first.startTs), Date.parse(p.first.endTs)]);
  const owner = new Map(); for (const p of people) for (const id of p.ids) owner.set(id, p);
  for (const s of bySess.values()) for (const e of s.events) {
    if (e.name !== "landing.cta" || !/^enter_/.test(e.props.cta || "")) continue;
    const p = owner.get(s.userId); const w = p && byPersonFirst.get(p);
    if (w && e.t >= w[0] && e.t <= w[1] + GAP_TOL) p.first.landingCtaEnter = true;
  }
}

// ---------- tracking coverage: when each event the metrics read first appeared ----------
// A stray test event must not make a metric look tracked (one landing press on 09-26 did): tracking
// starts on the first day that opens a 7-day run with 5 or more events. Rare events (save errors) take
// their start from config/ftue-changes.json "trackingStarts", which also overrides anything else.
const dayCounts = await ro(`
  select k, to_char(ts at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as d, count(*)::int as n from (
    select case
      when name = 'landing.cta' and props->>'cta' like 'enter\\_%' then 'landing.cta:enter_'
      when name = 'card.search' then 'card.search:' || coalesce(props->>'kind', '')
      else name end as k, ts
    from public.analytics_events where app = 'michi' and ts > '2026-01-01'
      and name in ('session.start','page.view','card.add','account.created','landing.cta','wizard.shown','wizard.create','card.search',
                   'taste.used','demo.theme_search','similar_words.searched','save_error.shown','holiday.popup_shown')
    union all select 'from_uid', ts from public.analytics_events where app = 'michi' and ts > '2026-01-01' and props ? 'from_uid'
    union all select 'viewport_w', ts from public.analytics_events where app = 'michi' and ts > '2026-01-01' and name = 'session.start' and props ? 'viewport_w'
  ) x group by 1, 2`);
const FIRST = {};
{
  const by = {}; for (const r of dayCounts) (by[r.k] = by[r.k] || []).push(r);
  for (const [k, rows] of Object.entries(by)) {
    rows.sort((x, y) => (x.d < y.d ? -1 : 1));
    for (const r of rows) { const end = addDays(r.d, 7); const n = rows.filter((x) => x.d >= r.d && x.d < end).reduce((a, x) => a + x.n, 0); if (n >= 5) { FIRST[k] = r.d; break; } }
  }
  const over = JSON.parse((await import("node:fs")).readFileSync(join(ROOT, "config", "ftue-changes.json"), "utf8")).trackingStarts || {};
  for (const [k, v] of Object.entries(over)) if (!k.startsWith("_")) FIRST[k] = v;
}
const firstSession = (await ro(`select to_char(min(started_at) at time zone 'America/Los_Angeles', 'YYYY-MM-DD') as d
  from public.analytics_sessions where app = 'michi' and platform = 'web'`))[0].d;

function weekRecord(w) {
  const rec = { report: "Michi weekly new-user numbers (ANA-018)", week: w.monday, from: w.from, to: w.to, collectedAt: new Date(now).toISOString(),
    dayTz: "America/Los_Angeles", trackingFirstSeen: FIRST, firstStoredSession: firstSession };
  if (!firstSession || w.to < firstSession) return { ...rec, status: "missing", why: `no Michi website sessions are stored before ${firstSession}` };
  rec.status = w.from < firstSession ? "partial" : "complete";
  if (rec.status === "partial") rec.why = `sessions and events start ${firstSession}, mid-week`;
  rec.metrics = measure(w);
  rec.saveErrors = saveErrors(w);
  rec.changes = changes(w);
  return rec;
}
const stored = [];
mkdirSync(join(BASE, "weeks"), { recursive: true });
for (const w of [...new Map([P, ...targets].map((x) => [x.monday, x])).values()]) {
  const rec = weekRecord(w);
  writeFileSync(join(BASE, "weeks", `${w.monday}.json`), JSON.stringify(rec, null, 1));
  stored.push(`${w.monday} ${rec.status}${rec.metrics ? ` (${rec.metrics.newUsers} new)` : ""}`);
}
console.log(`stored ${stored.length} week files: ${stored.join(", ")}`);

const thisWeek = measure(W), weekBefore = measure(P);
const numbers = {
  report: "Michi weekly new-user report (ANA-018)", collectedAt: new Date(now).toISOString(), dayTz: "America/Los_Angeles",
  window: { from, to }, compareWith: { from: prevFrom, to: prevTo }, smallBase: `a base under ${SMALL} people carries small: true and is too small to read`,
  definitions: "triage-studio/state/ftue/2026-12-28/DEFINITIONS.md, with the differences listed in analytics-studio/scripts/lib/ftue.mjs",
  thisWeek, weekBefore,
  saveErrors: { thisWeek: saveErrors(W), weekBefore: saveErrors(P) },
  changesInWindow: changes(W),
  caveats: [
    "Website only. Our own, QA, seeded and automated accounts are excluded before counting.",
    `${thisWeek.looksAutomated} new users this week (${weekBefore.looksAutomated} the week before) have an 800x600 window, which usually means a bot; they are counted, as in the 12-28 study.`,
    "Came back within 1 day is only counted for people whose next Pacific day is over, so people first seen on the last day of the window are left out of it.",
    "Theme = mostly the random Theme button. Color = the press that opens the sheet (an energy-type filter for free accounts). Typing a card name logs nothing.",
    "Cards placed by hand leaves out cards the wizard or a starter binder put in; cardsInBindersAnyWayNone counts people who ended with no cards at all.",
    "A guest who switches browser or clears cookies becomes a new guest, so guest return rates are a floor.",
  ],
};

// ---------- findings (plain words, from the numbers) ----------
const T = thisWeek, B = weekBefore;
const pc = (r) => (r.n ? `${r.pct}% (${r.count} of ${r.n})${r.small ? ", too few to read" : ""}` : "none");
const findings = [];
findings.push(`${T.newUsers} new people this week, against ${B.newUsers} the week before; ${T.signedUp} signed up (${pc(T.signups)}), against ${B.signedUp} (${pc(B.signups)}).`);
const left = rateSum(T.howFar, ["saw_one_page", "pages_only"]), leftB = rateSum(B.howFar, ["saw_one_page", "pages_only"]);
findings.push(`${left.pct}% (${left.count} of ${T.newUsers}) only looked at pages on their first visit and did nothing (week before ${leftB.pct}%, ${leftB.count} of ${B.newUsers}). ${pc(T.firstVisitSteps.firstCardByHand)} placed a card by hand (week before ${pc(B.firstVisitSteps.firstCardByHand)}).`);
findings.push(`Start a binder: of ${T.startABinderFunnel.n} who pressed the landing button, ${pc(T.startABinderFunnel.openedWizard)} opened the wizard, ${pc(T.startABinderFunnel.createdBinder)} made a binder and ${pc(T.startABinderFunnel.placedByHand)} placed a card by hand (week before: ${B.startABinderFunnel.n} pressed, ${pc(B.startABinderFunnel.createdBinder)} made a binder).`);
findings.push(`Came back the next day: ${pc(T.cameBackD1.newUsers)} of new users with the chance (week before ${pc(B.cameBackD1.newUsers)}); signed-up ${pc(T.cameBackD1.signedUpFromSignupDay)}.`);
const se = numbers.saveErrors.thisWeek;
findings.push(`Save errors: ${se.incidents} banner${se.incidents === 1 ? "" : "s"} for ${se.people} ${se.people === 1 ? "person" : "people"} (${se.members} member${se.members === 1 ? "" : "s"}, ${se.guests} guest${se.guests === 1 ? "" : "s"}); "put them back" tried ${se.putBack.tried} times. Tracking only started on 12-24.`);
function rateSum(h, keys) { const count = keys.reduce((a, k) => a + h[k].count, 0); const n = h[keys[0]].n; return { count, pct: n ? Math.round((1000 * count) / n) / 10 : null }; }
numbers.findings = findings;

// ---------- charts ----------
const two = (lab, a, b) => [`This week (${a.n ?? a})`, `Week before (${b.n ?? b})`];
const pt = (label, r) => ({ label, value: r.pct ?? 0, n: r.n, count: r.count });
const charts = [];
{
  const [sa, sb] = two(0, T.newUsers, B.newUsers);
  charts.push({ id: "churn-how-far-first-visit", takeaway: findings[1], data: { title: "How far new users get in their first visit", kind: "bar", x_label: "Furthest point reached", y_label: "Percent of new users",
    series: [{ name: sa, points: DEPTHS.map(([k, l]) => pt(`${l} (${T.howFar[k].count} vs ${B.howFar[k].count})`, T.howFar[k])) }, { name: sb, points: DEPTHS.map(([k, l]) => pt(`${l} (${T.howFar[k].count} vs ${B.howFar[k].count})`, B.howFar[k])) }],
    note: `Bars are percents of each week's new users; the labels give this week's count vs the week before. ${T.looksAutomated} this week look automated (800x600 window) and sit mostly in "saw one page".` } });
}
{
  const keys = [...new Set([...T.onlyVisitEnded.routes.slice(0, 7), ...B.onlyVisitEnded.routes.slice(0, 3)].map((r) => r.route))].slice(0, 8);
  const get = (m, k) => m.onlyVisitEnded.routes.find((r) => r.route === k) || { count: 0, n: m.onlyVisitEnded.n, pct: 0 };
  const lab = (k) => `${ROUTE_NAMES[k] || k} (${get(T, k).count} vs ${get(B, k).count})`;
  charts.push({ id: "churn-where-only-visit-ended", takeaway: `Where people were when they left and did not come back the next day: ${T.onlyVisitEnded.n} people this week, ${B.onlyVisitEnded.n} the week before.`,
    data: { title: "The screen people were on when they left and did not come back the next day", kind: "bar", x_label: "Last screen of the visit", y_label: "Percent of those people",
      series: [{ name: `This week (${T.onlyVisitEnded.n})`, points: keys.map((k) => pt(lab(k), get(T, k))) }, { name: `Week before (${B.onlyVisitEnded.n})`, points: keys.map((k) => pt(lab(k), get(B, k))) }],
      note: "People whose next Pacific day is over and who had no other visit by the end of it. The editor includes looking at someone else's shared binder." } });
}
{
  const steps = [["Pressed \"Start a binder\"", null], ["Opened the new-binder wizard", "openedWizard"], ["Picked a binder kind", "pickedKind"], ["Created the binder", "createdBinder"], ["Placed a card by hand", "placedByHand"], ["Placed 5+ cards by hand", "placed5"]];
  const ser = (m) => steps.map(([l, k]) => { const r = k ? m.startABinderFunnel[k] : { count: m.startABinderFunnel.n, n: m.startABinderFunnel.n }; return { label: `${l} (${(k ? T.startABinderFunnel[k].count : T.startABinderFunnel.n)} vs ${(k ? B.startABinderFunnel[k].count : B.startABinderFunnel.n)})`, value: r.count, n: r.n }; });
  charts.push({ id: "churn-start-a-binder-funnel", takeaway: findings[2], data: { title: "What happens after someone presses \"Start a binder\" on the landing page", kind: "funnel", x_label: "Step in the first visit", y_label: "People",
    series: [{ name: `This week (${T.startABinderFunnel.n})`, points: ser(T) }, { name: `Week before (${B.startABinderFunnel.n})`, points: ser(B) }],
    note: `The button opens Home, not the wizard. Steps counted anywhere in the first visit.${T.startABinderFunnel.n < SMALL ? " This week's group is under 15 people: too small to read." : ""}` } });
}
{
  const ks = ["0", "1-4", "5-8", "9-17", "18+"]; const names = { "0": "0", "1-4": "1-4", "5-8": "5-8", "9-17": "9-17 (one full page)", "18+": "18+ (two pages or more)" };
  const g = T.cardsPlaced.guestsFirstVisit, gb = B.cardsPlaced.guestsFirstVisit, s = T.cardsPlaced.signedUpSignupVisit, sb = B.cardsPlaced.signedUpSignupVisit;
  const lab = (k) => `${names[k]} (${g[k].count} / ${gb[k].count} / ${s[k].count} / ${sb[k].count} people)`;
  const ser = (name, h) => ({ name: `${name} (${h["0"].n})`, points: ks.map((k) => pt(lab(k), h[k])) });
  charts.push({ id: "cards-placed-first-visit", takeaway: `Guests who placed no card by hand on their first visit: ${pc(g["0"])} this week, ${pc(gb["0"])} the week before.`,
    data: { title: "Cards people placed themselves in their first visit", kind: "histogram", x_label: "Cards placed (picked one by one or by a fill)", y_label: "Percent of the group",
      series: [ser("Guests, this week", g), ser("Guests, week before", gb), ser("Signed up, this week (signup visit)", s), ser("Signed up, week before (signup visit)", sb)],
      note: `Row labels give the people in each panel, left to right. Cards the wizard or a starter binder put in are not counted. ${s["0"].n < SMALL ? "Signed-up groups under 15 people are too small to read." : ""}` } });
}
{
  const grp = [["New users, first visit", "newUsersFirstVisit"], ["Opened a binder, first visit", "openedABinderFirstVisit"]];
  const kinds = [["Similarity", "similarity"], ["Theme button", "theme"], ["Color button", "color"], ["Any of the three", "any"]];
  const cats = grp.flatMap(([gl, gk]) => kinds.map(([kl, kk]) => [`${kl}: ${gl}`, gk, kk]));
  const ser = (m) => cats.map(([l, gk, kk]) => pt(`${l} (${T.search[gk][kk].count} vs ${B.search[gk][kk].count})`, m.search[gk][kk]));
  charts.push({ id: "search-adoption-by-group", takeaway: `Any of the three searches on a first visit: ${pc(T.search.newUsersFirstVisit.any)} of new users this week, ${pc(B.search.newUsersFirstVisit.any)} the week before.`,
    data: { title: "Who tries the three searches on their first visit", kind: "bar", x_label: "Search and group", y_label: "Percent of people in the group",
      series: [{ name: `This week (${T.newUsers} new, ${T.search.openedABinderFirstVisit.n} opened a binder)`, points: ser(T) }, { name: `Week before (${B.newUsers} new, ${B.search.openedABinderFirstVisit.n} opened a binder)`, points: ser(B) }],
      note: "Similarity includes Find similar inside the card browser. Theme is almost always the random Theme button; Color is the press that opens the sheet. Typing a card name logs nothing." } });
}
{
  const rows = [["New users", "newUsers"], ["Guests", "guests"], ["Signed up (from signup day)", "signedUpFromSignupDay"]];
  const ser = (m) => rows.map(([l, k]) => pt(`${l} (${T.cameBackD1[k].count}/${T.cameBackD1[k].n} vs ${B.cameBackD1[k].count}/${B.cameBackD1[k].n})`, m.cameBackD1[k]));
  charts.push({ id: "churn-came-back-next-day", takeaway: findings[3], data: { title: "Who came back the next day", kind: "bar", x_label: "Group", y_label: "Came back within 1 day (%)",
    series: [{ name: "This week", points: ser(T) }, { name: "Week before", points: ser(B) }],
    note: "Only people whose next Pacific day is over are counted. Guests on a new browser count as new guests, so guest rates are a floor." } });
}
{
  const cats = [["Desktop", "desktop"], ["Phone", "phone"], ["Tablet", "tablet"]];
  const ser = (m, key) => cats.map(([l, k]) => ({ label: `${l} ${key === "guest" ? "guests" : "sign-ups"} (${T.byDevice[k][key]} vs ${B.byDevice[k][key]})`, value: m.byDevice[k][key], n: m.newUsers }));
  charts.push({ id: "new-users-by-device", takeaway: findings[0], data: { title: "New people by device and account", kind: "bar", x_label: "Device and account", y_label: "People",
    series: [{ name: `This week (${T.newUsers})`, points: [...ser(T, "guest"), ...ser(T, "signedUp")] }, { name: `Week before (${B.newUsers})`, points: [...ser(B, "guest"), ...ser(B, "signedUp")] }],
    note: "Device = browser window width at the first visit: phone under 600, tablet 600-1023, desktop 1024 and up. A narrow desktop window counts as a phone." } });
}
numbers.charts = charts.map((c) => c.id);

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "numbers.json"), JSON.stringify(numbers, null, 1));
for (const c of charts) writeFileSync(join(OUT, `${c.id}.json`), JSON.stringify(c.data, null, 1));
const md = [`# Michi new users, ${from} to ${to} (Pacific), against ${prevFrom} to ${prevTo}`, "", ...findings.map((f, i) => `${i + 1}. ${f}`), "",
  "## Changes in the window that make the comparison unfair", "",
  ...(numbers.changesInWindow.trackingChanges || []).map((c) => `- tracking: ${c.at} ${c.sha} ${c.subject}`),
  ...(numbers.changesInWindow.firstRunChanges || []).map((c) => `- first-run screens: ${c.at} ${c.sha} ${c.subject}`),
  "", `Numbers: numbers.json. Charts: ${charts.map((c) => c.id + ".png").join(", ")}.`, ""].join("\n");
writeFileSync(join(OUT, "findings.md"), md);
console.log(md);
if (!process.argv.includes("--no-charts")) {
  const { renderCharts } = await import("./lib/ftue-render.mjs");
  const r = await renderCharts(charts, OUT);
  for (const d of r.done) console.log(`${d.issues.length ? "CHECK" : "ok   "} ${d.id}${d.issues.length ? " " + d.issues.slice(0, 3).join(" | ") : ""}`);
  for (const p of r.problems) console.log("PROBLEM " + p);
}
console.log(`wrote ${OUT}`);

// ---------- trends: redrawn from every stored week file ----------
{
  const { readdirSync, readFileSync } = await import("node:fs");
  const recs = readdirSync(join(BASE, "weeks")).filter((f) => /^\d{4}-\d{2}-\d{2}\.json$/.test(f)).sort()
    .map((f) => JSON.parse(readFileSync(join(BASE, "weeks", f), "utf8")));
  const first = recs[recs.length - 1].trackingFirstSeen || {};
  const cfg = JSON.parse(readFileSync(join(ROOT, "config", "ftue-changes.json"), "utf8")).changes;
  // Each trend: lines, the events each line needs, and how to read a point from a week's numbers.
  const R = (r) => (r ? { value: r.pct, count: r.count, n: r.n } : null);
  const sumRate = (h, ks) => { const count = ks.reduce((a, k) => a + h[k].count, 0), n = h[ks[0]].n; return { value: n ? Math.round((1000 * count) / n) / 10 : null, count, n }; };
  const TRENDS = [
    { id: "new-people", title: "New people per week", yLabel: "People", pct: false, marks: ["from_uid"],
      lines: [{ name: "New people", needs: ["page.view", "session.start"], get: (m) => ({ value: m.newUsers, count: m.newUsers, n: m.newUsers, noSmall: true }) }],
      note: "Website only; our own, QA and automated accounts excluded. Before guest-to-account linking, a guest who signed up can count twice." },
    { id: "signed-up", title: "New people who signed up in their first week", yLabel: "Percent of new people", pct: true, marks: ["from_uid"],
      lines: [{ name: "Signed up", needs: ["account.created"], get: (m) => R(m.signups) }] },
    { id: "only-looked", title: "New people who only looked at pages and did nothing", yLabel: "Percent of new people", pct: true,
      lines: [{ name: "Only looked", needs: ["page.view"], get: (m) => sumRate(m.howFar, ["saw_one_page", "pages_only"]) }],
      note: "First visit only. Pressing a landing-page button counts as arriving, not doing something." },
    { id: "no-cards", title: "New people who left their first visit with no cards at all", yLabel: "Percent of new people", pct: true,
      lines: [{ name: "No cards", needs: ["card.add"], get: (m) => R(m.cardsPlaced.cardsInBindersAnyWayNone) }],
      note: "Counts cards placed by hand, by a fill, by the wizard or in a starter binder." },
    { id: "placed-by-hand", title: "New people who placed a card themselves on their first visit", yLabel: "Percent of new people", pct: true,
      lines: [{ name: "Placed a card", needs: ["card.add"], get: (m) => R(m.firstVisitSteps.firstCardByHand) }] },
    { id: "start-a-binder", title: "\"Start a binder\" on the landing page: people at each step", yLabel: "People", pct: false,
      lines: [
        { name: "Pressed it", needs: ["landing.cta:enter_"], get: (m) => ({ value: m.startABinderFunnel.n, count: m.startABinderFunnel.n, n: m.startABinderFunnel.n }) },
        { name: "Opened wizard", needs: ["landing.cta:enter_", "wizard.shown"], get: (m) => ({ value: m.startABinderFunnel.openedWizard.count, count: m.startABinderFunnel.openedWizard.count, n: m.startABinderFunnel.n }) },
        { name: "Made a binder", needs: ["landing.cta:enter_", "wizard.create"], get: (m) => ({ value: m.startABinderFunnel.createdBinder.count, count: m.startABinderFunnel.createdBinder.count, n: m.startABinderFunnel.n }) },
        { name: "Placed a card", needs: ["landing.cta:enter_"], get: (m) => ({ value: m.startABinderFunnel.placedByHand.count, count: m.startABinderFunnel.placedByHand.count, n: m.startABinderFunnel.n }) },
      ], note: "Steps anywhere in the first visit. Made a binder = with the wizard. Before 2026-12-28 the button opened Home, not the wizard." },
    { id: "search-use", title: "New people who used each search on their first visit", yLabel: "Percent of new people", pct: true, marks: ["taste.used", "similar_words.searched"],
      lines: [
        { name: "Look-alike", needs: ["card.search:similar"], get: (m) => R(m.search.newUsersFirstVisit.similarity) },
        { name: "Theme", needs: ["demo.theme_search"], get: (m) => R(m.search.newUsersFirstVisit.theme) },
        { name: "Color", needs: ["card.search:color"], get: (m) => R(m.search.newUsersFirstVisit.color) },
      ], note: "Look-alike = Similar; also Find similar in the card browser once that was tracked. Theme = mostly the random Theme button. Color = the press that opens the sheet." },
    { id: "came-back-next-day", title: "New people who came back the next day", yLabel: "Percent of new people", pct: true,
      lines: [{ name: "Came back", needs: ["page.view"], get: (m) => R(m.cameBackD1.newUsers) }],
      note: "Only people whose next Pacific day is over. A guest on a new browser counts as a new guest, so this is a floor." },
    { id: "save-errors", title: "Save errors: \"A change didn't save\" banners", yLabel: "Count", pct: false, saveErrors: true,
      lines: [
        { name: "Banners", needs: ["save_error.shown"], get: (_, se) => ({ value: se.incidents, count: se.incidents, n: se.incidents, noSmall: true }) },
        { name: "People", needs: ["save_error.shown"], get: (_, se) => ({ value: se.people, count: se.people, n: se.people, noSmall: true }) },
      ], note: "Every website member and guest, not just new people. Tracked from 2026-12-24; losses with no banner are not visible." },
  ];
  const LABELS = { from_uid: "sign-in linking starts", "taste.used": "browser look-alike tracked", "similar_words.searched": "typed themes tracked",
    "landing.cta:enter_": "Start a binder tracked", "wizard.shown": "wizard tracked", "wizard.create": "wizard tracked", "card.search:similar": "look-alike tracked",
    "demo.theme_search": "Theme tracked", "card.search:color": "Color tracked", "save_error.shown": "save errors tracked", "account.created": "sign-ups tracked",
    "card.add": "cards tracked", "page.view": "pages tracked", "session.start": "visits tracked" };
  const trendsOut = { collectedAt: new Date(now).toISOString(), weeks: recs.map((r) => ({ week: r.week, status: r.status, why: r.why || null })), charts: {} };
  const items = [];
  for (const scope of ["all", "last8"]) {
    let use = recs.filter((r) => r.status !== "missing" || scope === "all");
    if (scope === "last8") use = use.slice(-8);
    else { const i = use.findIndex((r) => r.status !== "missing"); use = use.slice(Math.max(0, i)); }
    const weeks = use.map((r) => r.week);
    for (const t of TRENDS) {
      const series = t.lines.map((ln) => ({ name: ln.name, points: use.map((r) => {
        if (r.status === "missing" || !r.metrics) return { value: null, why: r.why };
        const starts = ln.needs.map((k) => first[k]);
        if (starts.some((d) => !d || d > r.to)) return { value: null, why: `not tracked yet (${ln.needs.filter((k) => !first[k] || first[k] > r.to).join(", ")})` };
        const p = ln.get(r.metrics, r.saveErrors || {});
        if (!p || p.value == null) return { value: null, why: "no base" };
        return { ...p, small: !p.noSmall && p.n < SMALL, partial: r.status === "partial" || starts.some((d) => d > r.from) };
      }) }));
      const markers = [];
      for (const c of cfg) if (c.charts === "all" || c.charts.includes(t.id)) markers.push({ week: mondayOf(c.date), label: c.label });
      for (const k of t.marks || []) if (first[k]) markers.push({ week: mondayOf(first[k]), label: LABELS[k] || `${k} tracked` });
      for (const k of new Set(t.lines.flatMap((l) => l.needs))) if (first[k] && weeks.indexOf(mondayOf(first[k])) > 0) markers.push({ week: mondayOf(first[k]), label: `${LABELS[k] || k + " tracked"} ${first[k].slice(5)}` });
      const keep = markers.filter((m, i, a) => weeks.includes(m.week) && a.findIndex((x) => x.week === m.week && x.label === m.label) === i);
      const bases = use.map((r, i) => { const p = series.map((x) => x.points[i]).find((q) => q.value != null); return t.pct ? (p ? p.n : null) : (r.metrics ? r.metrics.newUsers : null); });
      const lastP = series[0].points.filter((p) => p.value != null).slice(-1)[0];
      const spec = { title: t.title, yLabel: t.yLabel, pct: t.pct, weeks, bases, series, markers: keep,
        subtitle: scope === "last8" ? `Last 8 weeks, ${weeks[0]} to ${addDays(weeks[weeks.length - 1], 6)}` : `Every week with data, ${weeks[0]} to ${addDays(weeks[weeks.length - 1], 6)}`,
        note: t.note || "", baseNote: t.saveErrors ? "" : t.pct ? "n = people the week's rate is out of." : "n = new people that week." };
      if (t.saveErrors) spec.bases = null;
      items.push({ id: `${scope}/${t.id}`, spec });
      (trendsOut.charts[t.id] = trendsOut.charts[t.id] || {})[scope] = { weeks, series: series.map((s) => ({ name: s.name, points: s.points })), markers: keep };
    }
  }
  mkdirSync(join(BASE, "trends"), { recursive: true });
  writeFileSync(join(BASE, "trends", "trends.json"), JSON.stringify(trendsOut, null, 1));
  if (!process.argv.includes("--no-charts")) {
    const { renderTrends } = await import("./lib/ftue-trend.mjs");
    for (const scope of ["all", "last8"]) {
      const r = await renderTrends(items.filter((i) => i.id.startsWith(scope + "/")).map((i) => ({ ...i, id: i.id.split("/")[1] })), join(BASE, "trends", scope));
      for (const d of r) if (d.issues.length) console.log(`CHECK trends/${scope}/${d.id}: ${d.issues.slice(0, 3).join(" | ")}`);
    }
    console.log(`trends: ${items.length} charts in ${join(BASE, "trends")}`);
  }
}
