// Weekly trend line charts for the Michi new-user report (ANA-018). Static 1600x900 PNGs.
// The SVG is built here in Node; Edge (via playwright-core borrowed from michi-maker) only screenshots it.
//
// Chart rules (owner asks + dataviz skill): one metric per chart, week on x, one y scale, gridlines at
// 0 / mid / max, 2px lines, 8px+ markers, each line named at its end (no colour-only identity), each
// week's base (n) printed under its tick, a point whose base is under 15 drawn grey, a point from a
// week where tracking started mid-week drawn hollow, and a dotted vertical line with a short label at
// each week where a tracking or site change makes the line unfair to read across.
// Palette: the dataviz default categorical slots 1-4 (validated on white; slot 2 and 4 are under 3:1,
// so every line also carries a direct end label).
import { createRequire } from "node:module";
import fs from "node:fs";
import path from "node:path";

const require = createRequire("file:///C:/Users/Brian/source/repos/tcgscan/michi-maker/package.json");
const PAL = ["#257de0", "#f47230", "#00b894", "#f2a600"];
const GREY = "#b8bec6", INK = "#191919", SUB = "#444444", MUT = "#666666", LINE = "#e6e6e6";
const W = 1600, H = 900, FONT = "'Segoe UI', Arial, sans-serif";
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

function niceMax(v, pct) {
  if (pct) return v <= 10 ? 10 : v <= 20 ? 20 : v <= 25 ? 25 : v <= 40 ? 40 : v <= 50 ? 50 : v <= 60 ? 60 : v <= 80 ? 80 : 100;
  if (v <= 5) return 5;
  const p = 10 ** Math.floor(Math.log10(v)); const m = v / p;
  return (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
}

/**
 * spec: { title, subtitle, yLabel, pct: bool, weeks: ['2026-12-21', ...] (Mondays),
 *   bases: [n|null per week] (printed under ticks; null = not computed),
 *   series: [{ name, points: [{ value|null, count, n, small, partial }] }],
 *   markers: [{ week, label }], note }
 */
export function trendSvg(spec) {
  const L = 110, R = 300, T = spec.subtitle ? 190 : 150, B = 150;
  const pw = W - L - R, ph = H - T - B;
  const nW = spec.weeks.length;
  const xs = (i) => L + (nW === 1 ? pw / 2 : (pw * i) / (nW - 1));
  const vals = spec.series.flatMap((s) => s.points.map((p) => p.value)).filter((v) => v != null);
  const ymax = niceMax(Math.max(0, ...vals), spec.pct);
  const ys = (v) => T + ph - (ph * v) / ymax;
  const fmtV = (v) => (spec.pct ? `${Math.round(v * 10) / 10}%` : String(Math.round(v * 10) / 10));
  const o = [];
  o.push(`<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}">`);
  o.push(`<rect width="${W}" height="${H}" fill="#fff"/>`);
  o.push(`<text x="50" y="62" font-size="38" font-weight="700" fill="${INK}">${esc(spec.title)}</text>`);
  if (spec.subtitle) o.push(`<text x="50" y="104" font-size="22" fill="${SUB}">${esc(spec.subtitle)}</text>`);
  // legend (also direct-labelled at line ends)
  if (spec.series.length > 1) {
    let lx = 50; const ly = spec.subtitle ? 142 : 104;
    for (const [i, s] of spec.series.entries()) {
      o.push(`<line x1="${lx}" y1="${ly - 7}" x2="${lx + 30}" y2="${ly - 7}" stroke="${PAL[i]}" stroke-width="3"/><circle cx="${lx + 15}" cy="${ly - 7}" r="5" fill="${PAL[i]}"/>`);
      o.push(`<text x="${lx + 40}" y="${ly}" font-size="20" fill="${SUB}">${esc(s.name)}</text>`);
      lx += 60 + s.name.length * 10.5;
    }
  }
  // grid 0 / mid / max
  for (const v of [0, ymax / 2, ymax]) {
    o.push(`<line x1="${L}" y1="${ys(v)}" x2="${L + pw}" y2="${ys(v)}" stroke="${v === 0 ? "#bbbbbb" : LINE}" stroke-width="1"/>`);
    o.push(`<text x="${L - 12}" y="${ys(v) + 6}" font-size="18" fill="${MUT}" text-anchor="end">${fmtV(v)}</text>`);
  }
  o.push(`<text x="40" y="${T + ph / 2}" font-size="18" fill="${MUT}" text-anchor="middle" transform="rotate(-90 40 ${T + ph / 2})">${esc(spec.yLabel)}</text>`);
  // x ticks: every week up to 10, else every other, newest always labelled
  const step = nW <= 10 ? 1 : 2;
  for (let i = 0; i < nW; i++) {
    if ((nW - 1 - i) % step !== 0) continue;
    const x = xs(i);
    o.push(`<line x1="${x}" y1="${T + ph}" x2="${x}" y2="${T + ph + 6}" stroke="#bbbbbb"/>`);
    o.push(`<text x="${x}" y="${T + ph + 28}" font-size="17" fill="${SUB}" text-anchor="middle">${spec.weeks[i].slice(5)}</text>`);
    if (!spec.bases) continue;
    const b = spec.bases[i];
    o.push(`<text x="${x}" y="${T + ph + 50}" font-size="15" fill="${b != null && b < 15 ? GREY : MUT}" text-anchor="middle">${b == null ? "–" : "n " + b}</text>`);
  }
  o.push(`<text x="${L}" y="${T + ph + 84}" font-size="17" fill="${MUT}">Week starting (Monday, Pacific). ${esc(spec.baseNote ?? "n = people the week's rate is out of.")}</text>`);
  // markers: each label goes on the first of 4 rows where it does not run into the label before it
  const rowEnd = [-1e9, -1e9, -1e9, -1e9, -1e9, -1e9];
  const ms = (spec.markers || []).map((m) => ({ ...m, i: spec.weeks.indexOf(m.week) })).filter((m) => m.i >= 0).sort((p, q) => p.i - q.i);
  for (const m of ms) {
    const x = xs(m.i), w = m.label.length * 8.2 + 10;
    const anchor = x > L + pw * 0.8 ? "end" : "start";
    const x0 = anchor === "start" ? x : x - w, x1 = anchor === "start" ? x + w : x;
    let row = anchor === "end" ? rowEnd.length - 1 - [...rowEnd].reverse().findIndex((e) => e < x0 - 6) : rowEnd.findIndex((e) => e < x0 - 6);
    if (row < 0 || row >= rowEnd.length) row = rowEnd.indexOf(Math.min(...rowEnd));
    rowEnd[row] = Math.max(rowEnd[row], x1);
    o.push(`<line x1="${x}" y1="${T - 10}" x2="${x}" y2="${T + ph}" stroke="#8a8a8a" stroke-width="1.5" stroke-dasharray="4 5"/>`);
    const ty = T + 14 + row * 21;
    o.push(`<text x="${x + (anchor === "start" ? 6 : -6)}" y="${ty}" font-size="15" fill="#555" text-anchor="${anchor}" paint-order="stroke" stroke="#fff" stroke-width="4">${esc(m.label)}</text>`);
  }
  // lines
  const ends = [];
  for (const [si, s] of spec.series.entries()) {
    const c = PAL[si];
    let d = "";
    s.points.forEach((p, i) => { if (p.value == null) { d += " "; return; } d += (d.endsWith(" ") || !d ? "M" : "L") + `${xs(i).toFixed(1)},${ys(p.value).toFixed(1)}`; });
    const segs = d.trim().split(/\s+/).filter((x) => x.includes(","));
    for (const seg of segs) o.push(`<path d="${seg.startsWith("M") ? seg : "M" + seg.slice(1)}" fill="none" stroke="${c}" stroke-width="2.5" stroke-linejoin="round"/>`);
    s.points.forEach((p, i) => {
      if (p.value == null) return;
      const fill = p.partial ? "#fff" : p.small ? GREY : c;
      const stroke = p.small ? GREY : c;
      o.push(`<circle cx="${xs(i)}" cy="${ys(p.value)}" r="6" fill="${fill}" stroke="${stroke}" stroke-width="2.5"/>`);
    });
    // value labels: every point when 8 weeks or fewer and one series; else the last point only
    const label = (p) => (spec.pct ? `${fmtV(p.value)} (${p.count}/${p.n})` : `${p.value}`);
    if (nW <= 8 && spec.series.length === 1) {
      s.points.forEach((p, i) => { if (p.value != null) o.push(`<text x="${xs(i)}" y="${ys(p.value) - 14}" font-size="16" fill="${p.small ? MUT : INK}" text-anchor="middle" paint-order="stroke" stroke="#fff" stroke-width="4">${esc(label(p))}</text>`); });
    }
    const li = s.points.map((p) => p.value != null).lastIndexOf(true);
    if (li >= 0) ends.push({ y: ys(s.points[li].value), x: xs(li), text: `${s.name}: ${label(s.points[li])}`, c });
  }
  // end labels, nudged apart
  ends.sort((a, b) => a.y - b.y);
  for (let i = 1; i < ends.length; i++) if (ends[i].y - ends[i - 1].y < 24) ends[i].y = ends[i - 1].y + 24;
  for (const e of ends) {
    o.push(`<text x="${L + pw + 16}" y="${e.y + 6}" font-size="17" fill="${INK}">${esc(e.text.length > 30 ? e.text.replace(/^[^:]+: /, "") : e.text)}</text>`);
    o.push(`<rect x="${L + pw + 4}" y="${e.y - 2}" width="8" height="4" fill="${e.c}"/>`);
  }
  // key for point styles + note
  const ky = H - 34;
  o.push(`<circle cx="60" cy="${ky - 6}" r="6" fill="${GREY}" stroke="${GREY}" stroke-width="2.5"/><text x="74" y="${ky}" font-size="16" fill="${MUT}">base under 15: too small to read</text>`);
  o.push(`<circle cx="360" cy="${ky - 6}" r="6" fill="#fff" stroke="${MUT}" stroke-width="2.5"/><text x="374" y="${ky}" font-size="16" fill="${MUT}">tracking started mid-week (partial)</text>`);
  o.push(`<line x1="660" y1="${ky - 14}" x2="660" y2="${ky + 2}" stroke="#8a8a8a" stroke-width="1.5" stroke-dasharray="4 5"/><text x="672" y="${ky}" font-size="16" fill="${MUT}">change that makes the line unfair to read across</text>`);
  if (spec.note) o.push(`<text x="50" y="${H - 8}" font-size="15" fill="${MUT}">${esc(spec.note)}</text>`);
  o.push("</svg>");
  return o.join("");
}

/** items: [{ id, spec }] -> PNGs in outDir */
export async function renderTrends(items, outDir) {
  const { chromium } = require("playwright-core");
  fs.mkdirSync(outDir, { recursive: true });
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  const out = [];
  try {
    const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
    for (const it of items) {
      await page.setContent(`<!doctype html><html><body style="margin:0">${trendSvg(it.spec)}</body></html>`, { waitUntil: "load" });
      const png = path.join(outDir, it.id + ".png");
      await page.screenshot({ path: png, clip: { x: 0, y: 0, width: W, height: H } });
      const issues = await page.evaluate(() => [...document.querySelectorAll("text")].map((t) => ({ r: t.getBoundingClientRect(), s: t.textContent }))
        .filter((t) => t.r.left < 0 || t.r.right > 1600 || t.r.top < 0 || t.r.bottom > 900).map((t) => "off-canvas: " + t.s));
      out.push({ id: it.id, png, issues });
    }
  } finally { await browser.close(); }
  return out;
}
