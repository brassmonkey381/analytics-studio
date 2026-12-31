// First-time-use (FTUE) person builder for the weekly Michi new-user report (ANA-018).
//
// Ported from Triage's 2026-12-28 study (triage-studio/state/ftue/2026-12-28: build_users.js,
// check/patch_users.js, DEFINITIONS.md). Same rules, with three deliberate changes, each because
// this version reads the database directly instead of a 30-day export:
//   1. Days are PACIFIC days (house rule, studio.mjs REPORT_TZ). The study used UTC days.
//   2. "New" is checked against ALL history: a person is new in a week only if no linked id had a
//      session before the week and the earliest linked user row was created inside it. The study
//      could only see 30 days back and had no created-at field.
//   3. The corrections from check/patch_users.js are built in (similarity found in the card
//      browser; cards the wizard or collector builder put in).
// Everything else (visits, stitching, features, exits) follows build_users.js line for line.

import { isoDate, startOfDay } from "./studio.mjs";

export const GAP_MS = 30 * 60 * 1000;
const DAY = 86400000;
const iso = (ms) => (ms == null ? null : new Date(ms).toISOString());
/** Pacific day number (days since 1970-01-01 of the Pacific calendar date). */
export const pday = (ms) => Date.parse(isoDate(new Date(ms)) + "T00:00:00Z") / DAY;
const dayStr = (n) => new Date(n * DAY).toISOString().slice(0, 10);

// Events the app fires by itself (something was SHOWN), as opposed to something the person did.
export const AUTO_EVENTS = new Set(["session.start", "page.leave", "holiday.popup_shown", "walkthrough.shown", "walkthrough.step", "walkthrough.celebration",
  "signin.perk_shown", "prompt.shown", "puzzle.offer_shown", "wizard.shown", "cap.gate_shown", "returned_binder.shown", "wishlist.shown",
  "feedback.shown", "taste.used", "auth.link_exists", "auth.callback_failed", "save_error.shown", "account.created", "auth.login", "wizard.cap_ask", "csv.analyzed", "app.error", "net.fail", "signup.landing"]);
export const NOT_DOING = new Set([...AUTO_EVENTS, "page.view", "landing.cta", "landing.skip", "auth.sheet_open"]);

export const normRoute = (r) => {
  if (!r) return null;
  let p = String(r).split("?")[0];
  p = p.replace(/^\/binder\/(ex-|rel-)[^/]+/, "/binder/:example");
  p = p.replace(/^\/binder\/[^/]+/, "/binder/:id");
  p = p.replace(/^\/@.+/, "/@:handle").replace(/^\/u\/.+/, "/u/:handle");
  return p;
};

const FEATURE_KEYS = [
  "events", "pageViews",
  "similarity", "similarityBlocked", "themeWords", "themeDice", "theme", "themeBlocked", "color", "colorPaid", "colorTriDemo",
  "otherSearch", "setBrowse", "artSearch",
  "fillSimilar", "fillTheme", "fillColor", "fillOther",
  "cardAddEvents", "cardsAdded", "cardsPicked", "cardsFilled", "cardsDuplicated", "cardsSeeded", "cardSwaps",
  "bindersCreated", "bindersSeeded", "bindersDeleted", "pagesAdded",
  "wizardShown", "wizardKind", "wizardCreate", "wizardCreateFailed", "wizardCapAsk",
  "walkthroughShown", "walkthroughSteps", "walkthroughDone", "walkthroughDismissed", "walkthroughPlaced", "walkthroughCelebration",
  "arrange", "arrangeApplied", "complete", "completePick", "autofillOpen", "autofillRun",
  "artPockets", "artEdits", "printPreview", "puzzle", "puzzleGuesses", "share", "csv",
  "pocketMoves", "pocketClears", "undo", "trayMoves",
  "capGates", "capGateDialogs", "signinWalls", "tasteUsed", "errors", "saveErrors", "csvFailed", "authCallbackFailed", "checkoutFailed",
  "oauthStart", "accountCreated", "authLogin", "linkExists", "landingCta", "landingSkip", "holidayPopup", "plansViews", "checkoutStart",
  // corrections (check/patch_users.js)
  "similarityInBrowser", "cardsAddedFromSimilar", "cardsFromWizard", "cardsFromCollector",
];
const zero = () => Object.fromEntries(FEATURE_KEYS.map((k) => [k, 0]));
const num = (v) => (typeof v === "number" && isFinite(v) ? v : 1);
const isSeed = (p) => p.kind === "seed" || p.via === "seed" || p.source === "seed";

function countFeatures(events) {
  const f = zero();
  const words = events.filter((e) => e.name === "similar_words.searched").map((e) => e.t);
  for (const e of events) {
    const p = e.props || {};
    if (e.name !== "page.leave") f.events++;
    switch (e.name) {
      case "page.view": f.pageViews++; if (normRoute(p.route) === "/plans") f.plansViews++; break;
      case "card.search":
        if (p.kind === "similar") f.similarity++;
        else if (p.kind === "color") { f.color++; if (p.paid === true) f.colorPaid++; }
        else { f.otherSearch++; f.setBrowse++; }
        break;
      case "similar_words.searched": f.themeWords++; f.theme++; break;
      case "demo.theme_search":
        f.themeDice++;
        // the dice press runs a theme query that usually also logs similar_words.searched: count the pair once
        if (!words.some((w) => w >= e.t - 1000 && w - e.t < 10000)) f.theme++;
        break;
      case "demo.tricolor_search": f.colorTriDemo++; f.color++; break;
      case "art.search": f.artSearch++; f.otherSearch++; break;
      case "cap.gate_shown":
        f.capGates++;
        if (p.as === "dialog") f.capGateDialogs++;
        if (p.limit === "findSimilar") f.similarityBlocked++;
        if (p.limit === "themeSearch") f.themeBlocked++;
        break;
      case "autofill.run":
        f.autofillRun++;
        if (p.method === "similar" || p.method === "moreLikeThis") f.fillSimilar++;
        else if (p.method === "theme") f.fillTheme++;
        else if (p.method === "palette") f.fillColor++;
        else f.fillOther++;
        break;
      case "autofill.open": f.autofillOpen++; break;
      case "complete_open": f.complete++; break;
      case "complete_pick": f.completePick++; break;
      case "arrange_open": f.arrange++; break;
      case "arrange_pick": f.arrangeApplied++; break;
      case "card.add": {
        const c = num(p.count);
        if (isSeed(p)) { f.cardsSeeded += c; break; }
        f.cardAddEvents++; f.cardsAdded += c;
        if (p.via === "fill") f.cardsFilled += c;
        else if (p.via === "duplicate") f.cardsDuplicated += c;
        else f.cardsPicked += c;
        if (p.kind === "swap") f.cardSwaps++;
        if (p.via === "browse_similar") f.cardsAddedFromSimilar += c;
        break;
      }
      case "binder.add": f.bindersCreated++; if (p.seeded) f.bindersSeeded++; break;
      case "binder.delete": f.bindersDeleted++; break;
      case "page.add": f.pagesAdded++; break;
      case "wizard.shown": f.wizardShown++; break;
      case "wizard.kind": f.wizardKind++; break;
      case "wizard.create":
        if (p.ok === false) f.wizardCreateFailed++;
        else { f.wizardCreate++; if (p.kind !== "three" && typeof p.cards === "number") f.cardsFromWizard += p.cards; }
        break;
      case "wizard.cap_ask": f.wizardCapAsk++; break;
      case "walkthrough.shown": f.walkthroughShown++; break;
      case "walkthrough.step": f.walkthroughSteps++; break;
      case "walkthrough.done": f.walkthroughDone++; if (p.via === "placed") f.walkthroughPlaced++; else f.walkthroughDismissed++; break;
      case "walkthrough.celebration": if (p.action === "shown") f.walkthroughCelebration++; break;
      case "pocket.art": f.artPockets++; break;
      case "pocket.art_edit": f.artEdits++; break;
      case "print.preview": f.printPreview++; break;
      case "puzzle.opened": f.puzzle++; break;
      case "puzzle.guess_submitted": f.puzzleGuesses++; break;
      case "binder.public": if (p.public) f.share++; break;
      case "page.picture": case "share.hires": case "card.picture": f.share++; break;
      case "csv.analyzed": case "csv.import": case "demo.csv_import": case "csv.import_started": f.csv++; break;
      case "collector.binder": if (typeof p.pockets === "number") f.cardsFromCollector += p.pockets; break;
      case "pocket.move": f.pocketMoves++; break;
      case "pocket.clear": f.pocketClears++; break;
      case "pocket.tray": f.trayMoves++; break;
      case "editor.undo": f.undo++; break;
      case "signin.perk_shown": f.signinWalls++; break;
      case "taste.used": f.tasteUsed++; if (p.feature === "findSimilar" && p.surface === "browser") f.similarityInBrowser++; break;
      case "save_error.shown": f.saveErrors++; f.errors++; break;
      case "csv.import_failed": f.csvFailed++; f.errors++; break;
      case "auth.callback_failed": f.authCallbackFailed++; f.errors++; break;
      case "offer.checkout_failed": f.checkoutFailed++; f.errors++; break;
      case "auth.oauth_start": f.oauthStart++; break;
      case "account.created": f.accountCreated++; break;
      case "auth.login": f.authLogin++; break;
      case "auth.link_exists": f.linkExists++; break;
      case "landing.cta": f.landingCta++; break;
      case "landing.skip": f.landingSkip++; break;
      case "holiday.popup_shown": f.holidayPopup++; break;
      case "offer.checkout_start": f.checkoutStart++; break;
      default: break;
    }
  }
  return f;
}

export function scopeSummary(events, opts = {}) {
  if (!events || !events.length) return null;
  const core = events.filter((e) => e.name !== "page.leave");
  const f = countFeatures(events);
  const start = opts.startMs != null ? opts.startMs : (core[0] || events[0]).t;
  const lastCore = core[core.length - 1] || null;
  const end = lastCore ? lastCore.t : start;
  let active = 0;
  for (let i = 1; i < core.length; i++) { const g = core[i].t - core[i - 1].t; if (g <= GAP_MS) active += g; }
  let visible = 0;
  for (const e of events) if (e.name === "page.leave" && e.props && typeof e.props.visible_ms === "number") visible += e.props.visible_ms;
  const firstAdd = events.find((e) => e.name === "card.add" && !isSeed(e.props || {}));
  let lastRoute = null;
  for (const e of events) { if (e.name === "page.view" && (!lastCore || e.t <= lastCore.t)) lastRoute = normRoute((e.props || {}).route); }
  const routes = [...new Set(events.filter((e) => e.name === "page.view").map((e) => normRoute((e.props || {}).route)))];
  const acts = core.filter((e) => !AUTO_EVENTS.has(e.name));
  const did = events.filter((e) => !NOT_DOING.has(e.name)).length;
  const usedSimilarity = f.similarity > 0 || f.similarityInBrowser > 0 || f.cardsAddedFromSimilar > 0;
  const cardsAnyWay = f.cardsAdded + f.cardsSeeded + f.cardsFromWizard + f.cardsFromCollector;
  return {
    startTs: iso(start), endTs: iso(end),
    durationSecs: Math.round((end - start) / 1000), activeSecs: Math.round(active / 1000), visibleSecs: Math.round(visible / 1000),
    ...f,
    did,
    usedSimilarity, usedTheme: f.theme > 0, usedColor: f.color > 0,
    usedAnySearch3: usedSimilarity || f.theme > 0 || f.color > 0,
    usedAnyFill3: f.fillSimilar > 0 || f.fillTheme > 0 || f.fillColor > 0,
    cardsAnyWay, hasCardsAnyWay: cardsAnyWay > 0,
    secsToFirstCard: firstAdd ? Math.round((firstAdd.t - start) / 1000) : null,
    reachedEditor: routes.includes("/binder/:id"),
    routesSeen: routes,
    lastEventName: lastCore ? lastCore.name : null,
    lastEventRoute: lastRoute,
    lastActionName: acts.length ? acts[acts.length - 1].name : null,
  };
}

/** The 7 "how far" stages of churn/02_analyze.js, in order. */
export const DEPTHS = [
  ["saw_one_page", "Saw one page, left"],
  ["pages_only", "Looked at pages only"],
  ["did_something_no_binder", "Did something, never opened a binder"],
  ["binder_no_cards", "Opened a binder, got no cards"],
  ["ready_made_only", "Ready-made cards only, placed none by hand"],
  ["placed_1_4", "Placed 1-4 cards by hand"],
  ["placed_5_plus", "Placed 5+ cards by hand"],
];
export function depthOf(f) {
  if (f.pageViews <= 1 && f.did === 0) return "saw_one_page";
  if (f.did === 0) return "pages_only";
  if (!f.reachedEditor) return "did_something_no_binder";
  if (!f.hasCardsAnyWay) return "binder_no_cards";
  if (f.cardsAdded === 0) return "ready_made_only";
  if (f.cardsAdded < 5) return "placed_1_4";
  return "placed_5_plus";
}

const deviceBucket = (w) => (w == null ? null : w < 600 ? "phone" : w < 1024 ? "tablet" : "desktop");

/**
 * Build one row per person.
 * sessions: [{ id, userId (full uuid), guest, landing, startedAt (ms), lastSeenAt (ms), appVersion, events: [{name, props, t}] }]
 * userMeta: Map userId -> { createdAt (ms|null), sessionBefore: bool (a session before the fetch floor) }
 * now: ms of collection.
 */
export function buildPeople(sessions, userMeta, now) {
  const parent = new Map();
  const find = (a) => { if (!parent.has(a)) parent.set(a, a); let r = a; while (parent.get(r) !== r) r = parent.get(r); let c = a; while (parent.get(c) !== r) { const n = parent.get(c); parent.set(c, r); c = n; } return r; };
  const union = (a, b) => { const ra = find(a), rb = find(b); if (ra !== rb) parent.set(ra, rb); };
  const owner = new Map(sessions.map((s) => [s.id, s.userId]));
  const known = new Set(sessions.map((s) => s.userId));
  const byStub = new Map();
  for (const id of known) { const st = id.slice(0, 8); if (!byStub.has(st)) byStub.set(st, []); byStub.get(st).push(id); }
  for (const s of sessions) {
    find(s.userId);
    for (const e of s.events) {
      const p = e.props || {};
      if (p.from_uid) {
        const full = known.has(p.from_uid) ? p.from_uid : (byStub.get(String(p.from_uid).slice(0, 8)) || []).length === 1 ? byStub.get(String(p.from_uid).slice(0, 8))[0] : null;
        if (full && full !== s.userId) union(full, s.userId);
      }
      if (p.from_session && owner.has(p.from_session)) { const o = owner.get(p.from_session); if (o !== s.userId) union(o, s.userId); }
    }
  }
  const groups = new Map();
  for (const s of sessions) { const r = find(s.userId); if (!groups.has(r)) groups.set(r, []); groups.get(r).push(s); }

  const eligible = (anchorDay, N) => startOfDay(dayStr(anchorDay + N + 1)) <= now;
  const people = [];
  for (const sess of groups.values()) {
    sess.sort((a, b) => a.startedAt - b.startedAt);
    const ids = [...new Set(sess.map((s) => s.userId))];
    const accountId = ids.find((id) => sess.some((s) => s.userId === id && !s.guest));
    const ev = []; let seq = 0;
    for (const s of sess) for (const e of s.events) ev.push({ ...e, sid: s.id, i: seq++ });
    ev.sort((a, b) => a.t - b.t || a.i - b.i);
    const core = ev.filter((e) => e.name !== "page.leave");
    const hasEvents = core.length > 0;
    const visits = []; let cur = null, lastT = null;
    for (const e of ev) {
      if (e.name === "page.leave") { if (cur) cur.push(e); continue; }
      if (!cur || e.t - lastT > GAP_MS) { cur = []; visits.push(cur); }
      cur.push(e); lastT = e.t;
    }
    const vStart = (v) => v.find((e) => e.name !== "page.leave").t;
    const firstSeen = hasEvents ? Math.min(core[0].t, sess[0].startedAt) : sess[0].startedAt;
    const firstDay = pday(firstSeen);
    const signupEv = ev.find((e) => e.name === "account.created") || null;
    const signupMs = signupEv ? signupEv.t : null;
    const anySignedInSession = sess.some((s) => !s.guest);
    const anyLogin = ev.some((e) => e.name === "auth.login");
    const metas = ids.map((id) => userMeta.get(id) || {});
    const created = metas.map((m) => m.createdAt).filter((x) => x != null);
    const firstStart = ev.find((e) => e.name === "session.start") || null;
    const sp = firstStart ? firstStart.props || {} : {};
    const ret = (anchor, N, afterMs) => visits.some((v) => { const d = pday(vStart(v)); return d > anchor && d <= anchor + N && (afterMs == null || vStart(v) > afterMs); });
    const row = {
      key: accountId || sess[0].userId,
      ids,
      hasEvents,
      firstSeen,
      firstDay: dayStr(firstDay),
      earliestCreated: created.length ? Math.min(...created) : null,
      sessionBeforeFloor: metas.some((m) => m.sessionBefore),
      earliestSessionStart: sess[0].startedAt,
      signedUp: !!signupEv,
      signupMs,
      signupVia: signupEv ? signupEv.props.via || null : null,
      signedUpInFirstVisit: !!signupEv && visits.length > 0 && visits[0].includes(signupEv),
      priorAccount: !signupEv && (anySignedInSession || anyLogin),
      device: deviceBucket(sp.viewport_w ?? null),
      looksAutomated: (sp.viewport_w === 800 && sp.viewport_h === 600),
      appVersion: sess[0].appVersion || null,
      visits: visits.length,
      visitStarts: visits.map(vStart),
      firstRoute: (ev.find((e) => e.name === "page.view") || { props: {} }).props.route ? normRoute(ev.find((e) => e.name === "page.view").props.route) : null,
      first: visits.length ? scopeSummary(visits[0]) : null,
    };
    row.first && (row.first.depth = depthOf(row.first));
    for (const N of [1, 3, 7]) { row[`eligible_d${N}`] = hasEvents && eligible(firstDay, N); row[`returned_d${N}`] = hasEvents && ret(firstDay, N, null); }
    const sDay = signupMs != null ? pday(signupMs) : null;
    row.eligible_after_signup_d1 = sDay != null && eligible(sDay, 1);
    row.returned_after_signup_d1 = sDay != null && ret(sDay, 1, signupMs);
    if (signupEv) {
      const v = visits.find((x) => x.includes(signupEv));
      row.signupVisit = scopeSummary(v);
      row.afterSignup = scopeSummary(v.slice(v.indexOf(signupEv)), { startMs: signupMs });
    }
    people.push(row);
  }
  return people;
}
