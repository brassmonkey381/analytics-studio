// Chart renderer for the weekly Michi new-user report (ANA-018): 1600x900 PNGs, local HTML only, no network.
// The browser-side render() is copied unchanged from Triage's 2026-12-28 study
// (triage-studio/state/ftue/2026-12-28/plots/render.mjs); only the file handling around it differs.
// Needs playwright-core (borrowed from michi-maker's node_modules) and Edge.
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire('file:///C:/Users/Brian/source/repos/tcgscan/michi-maker/package.json');

const OVERRIDES = {};

// ---------- browser-side renderer ----------
function render(c) {
  const W = 1600, H = 900;
  const PAL = ['#2563eb', '#f59e0b', '#94a3b8', '#93c5fd', '#475569', '#fcd34d', '#cbd5e1'];
  const DARK = new Set(['#2563eb', '#475569']);
  const INK = '#0f172a', SUB = '#334155', MUT = '#64748b', LINE = '#e2e8f0';
  const FONT = "'Segoe UI', Arial, sans-serif";
  const ctx = document.createElement('canvas').getContext('2d');
  const tw = (s, size, bold) => { ctx.font = (bold ? '700 ' : '400 ') + size + 'px ' + FONT; return ctx.measureText(String(s)).width; };
  const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const out = [];
  const T = (x, y, s, o = {}) => out.push(`<text x="${x.toFixed(1)}" y="${y.toFixed(1)}" font-size="${o.size || 24}" font-weight="${o.bold ? 700 : 400}" fill="${o.fill || INK}" text-anchor="${o.anchor || 'start'}"${o.rot ? ` transform="rotate(-90 ${x.toFixed(1)} ${y.toFixed(1)})"` : ''}>${esc(s)}</text>`);
  const R = (x, y, w, h, fill, rx = 4) => out.push(`<rect x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${Math.max(0, w).toFixed(1)}" height="${Math.max(0, h).toFixed(1)}" fill="${fill}" rx="${rx}"/>`);
  const L = (x1, y1, x2, y2, stroke = LINE, sw = 2) => out.push(`<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${stroke}" stroke-width="${sw}"/>`);
  const wrap = (s, size, maxW, bold) => {
    const words = String(s).split(/\s+/); const lines = []; let cur = '';
    for (const w of words) { const t = cur ? cur + ' ' + w : w; if (!cur || tw(t, size, bold) <= maxW) cur = t; else { lines.push(cur); cur = w; } }
    if (cur) lines.push(cur); return lines;
  };
  const fmt = (v) => (Number.isInteger(v) ? String(v) : String(Math.round(v * 10) / 10));
  const pct1 = (a, b) => fmt(Math.round((a / b) * 1000) / 10);
  const clean = (s) => String(s).replace(/\s*\(\d+(\.\d+)?%\)\s*$/, '').replace(/\((\d+(\.\d+)?)%;\s*/, '(').trim();
  const isPct = /percent|%|share/i.test(c.y_label || '');
  const series = c.series;
  const S = series.length;
  const C = Math.max(...series.map((s) => s.points.length));
  const rawCats = Array.from({ length: C }, (_, i) => (series.find((s) => s.points[i]) || series[0]).points[i].label);
  const cats = rawCats.map(clean);

  // ----- header -----
  let ts = 44; let tl = wrap(c.title, ts, 1500, true);
  if (tl.length > 2) { ts = 38; tl = wrap(c.title, ts, 1500, true); }
  let y = 22 + ts;
  tl.forEach((l, i) => T(50, y + i * ts * 1.16, l, { size: ts, bold: true }));
  y += (tl.length - 1) * ts * 1.16;
  let ks = 24; let kl = wrap(c.takeaway || '', ks, 1500);
  if (kl.length > 2) { ks = 22; kl = wrap(c.takeaway || '', ks, 1500); }
  y += 14 + ks;
  kl.forEach((l, i) => T(50, y + i * ks * 1.3, l, { size: ks, fill: SUB }));
  y += (kl.length - 1) * ks * 1.3;
  let top = y + 26;
  const bottom = H - 66;

  // ----- footer: n in the corner -----
  const ns = series.flatMap((s) => s.points.map((p) => p.n)).filter((n) => typeof n === 'number');
  let nText = '';
  if (ns.length) {
    const mn = Math.min(...ns), mx = Math.max(...ns);
    nText = mn === mx ? `n = ${mn}` : `n = ${mn} to ${mx} (differs by bar or group)`;
  }
  const footer = (axis) => {
    let as = 26;
    const nW = tw(nText, 22);
    while (as > 18 && tw(axis, as) + nW > 1440) as -= 1;
    T(50, H - 24, axis, { size: as, fill: SUB });
    if (nText) T(W - 40, H - 24, nText, { size: 22, fill: MUT, anchor: 'end' });
  };

  const legend = (items, y0) => {
    let x = 50, yy = y0 + 20; const fs = 22;
    for (const it of items) {
      const w = 26 + 10 + tw(it.name, fs) + 36;
      if (x + w > W - 40 && x > 50) { x = 50; yy += 34; }
      R(x, yy - 19, 26, 22, it.color, 4); T(x + 36, yy, it.name, { size: fs, fill: SUB });
      x += w;
    }
    return yy - y0 + 22;
  };

  const vlabel = (p, raw) => {
    if (isPct) {
      const has = /\d\s+of\s+\d/.test(raw);
      const sec = p.n && !has ? `(${Math.round((p.value * p.n) / 100)} of ${p.n})` : '';
      return { main: fmt(p.value) + '%', sec, secShort: sec };
    }
    const pc = p.n ? pct1(p.value, p.n) : null;
    return { main: fmt(p.value), sec: pc !== null ? `(${pc}% of ${p.n})` : '', secShort: pc !== null ? `(${pc}%)` : '' };
  };

  // ----- horizontal bars, optionally in side-by-side panels -----
  function bars(m) {
    const P = m.panels.length, Cn = m.cats.length;
    const K = Math.max(...m.panels.map((p) => p.series.length));
    if (m.legend) top += legend(m.legend, top) + 10;
    const cap = P === 1 ? 640 : P === 2 ? 470 : 380;
    const hasPT = m.panels.some((p) => p.title);
    const cfgs = [[26, 44], [24, 40], [22, 36], [21, 32], [20, 28], [19, 26], [18, 24], [17, 22], [16, 20]];
    const avail = bottom - top;
    let f, bh, LW, lines, pw, headH, rowH, ptLines;
    for (const cfg of cfgs) {
      [f, bh] = cfg;
      const lw0 = Math.min(cap, Math.max(...m.cats.map((s) => tw(s, f))));
      lines = m.cats.map((s) => wrap(s, f, lw0));
      LW = Math.max(...lines.flat().map((s) => tw(s, f)));
      pw = (W - 50 - LW - 24 - 40 - (P - 1) * 40) / P;
      ptLines = m.panels.map((p) => (p.title ? wrap(p.title, 22, pw - 6, true) : []));
      headH = Math.max(hasPT ? Math.max(...ptLines.map((l) => l.length)) * 28 + 12 : 0, m.catHeader ? 34 : 0);
      rowH = lines.map((l) => Math.max(K * bh + (K - 1) * 4, l.length * f * 1.2));
      if (rowH.reduce((a, b) => a + b, 0) + Cn * 12 + headH <= avail) break;
    }
    const gap = Math.max(8, Math.min(44, (avail - headH - rowH.reduce((a, b) => a + b, 0)) / Cn));
    const xL = 50 + LW;
    if (m.catHeader) T(xL, top + 22, m.catHeader, { size: 20, fill: MUT, anchor: 'end' });
    const rowY = []; let yy = top + headH + gap / 2;
    for (let i = 0; i < Cn; i++) { rowY.push(yy); yy += rowH[i] + gap; }
    const endY = yy - gap / 2;
    for (let i = 0; i < Cn; i++) {
      const lh = f * 1.2; const blockH = lines[i].length * lh;
      const y0 = rowY[i] + (rowH[i] - blockH) / 2 + f * 0.82;
      lines[i].forEach((l, j) => T(xL, y0 + j * lh, l, { size: f, anchor: 'end', fill: INK }));
      if (i > 0) L(50, rowY[i] - gap / 2, W - 40, rowY[i] - gap / 2, LINE, 1);
    }
    const gmax = Math.max(...m.panels.flatMap((p) => p.series.flatMap((s) => s.points.filter(Boolean).map((q) => q.value))));
    const smax = Math.max(...m.panels.flatMap((p) => p.series.flatMap((s) => s.points.filter(Boolean).map((q) => (q.n ? q.value / q.n : 0))))) || 1;
    m.panels.forEach((pn, pi) => {
      const x0 = xL + 24 + pi * (pw + 40);
      ptLines[pi].forEach((l, j) => T(x0, top + 22 + j * 28, l, { size: 22, bold: true, fill: SUB }));
      const vf = Math.min(28, bh + 2);
      const sf = Math.max(16, vf - 7);
      const labs = pn.series.map((s) => s.points.map((q, i) => (q ? vlabel(q, rawCats[i] || '') : null)));
      const flat = labs.flat().filter(Boolean);
      const wFull = Math.max(...flat.map((l) => tw(l.main, vf, true) + (l.sec ? 8 + tw(l.sec, sf) : 0)));
      const wShort = Math.max(...flat.map((l) => tw(l.main, vf, true) + (l.secShort ? 8 + tw(l.secShort, sf) : 0)));
      const wMain = Math.max(...flat.map((l) => tw(l.main, vf, true)));
      const mode = wFull <= pw * 0.5 ? 'sec' : wShort <= pw * 0.5 ? 'secShort' : null;
      const maxLab = mode === 'sec' ? wFull : mode === 'secShort' ? wShort : wMain;
      const maxLen = pw - maxLab - 16;
      const pmax = Math.max(...pn.series.flatMap((s) => s.points.filter(Boolean).map((q) => q.value)));
      L(x0, top + headH, x0, endY, '#94a3b8', 2);
      pn.series.forEach((s, j) => s.points.forEach((q, i) => {
        if (!q) return;
        const frac = m.scale === 'share' ? (q.n ? q.value / q.n / smax : 0) : m.scale === 'panel' ? q.value / (pmax || 1) : q.value / (gmax || 1);
        const len = Math.max(q.value > 0 ? 3 : 1, frac * maxLen);
        const by = rowY[i] + (rowH[i] - (K * bh + (K - 1) * 4)) / 2 + j * (bh + 4);
        R(x0, by, len, bh, s.color, 4);
        const lab = labs[j][i]; const ty = by + bh / 2 + vf * 0.35;
        T(x0 + len + 10, ty, lab.main, { size: vf, bold: true });
        if (mode && lab[mode]) T(x0 + len + 10 + tw(lab.main, vf, true) + 8, ty, lab[mode], { size: sf, fill: MUT });
      }));
    });
    footer(m.axis);
  }

  // ----- vertical columns (histogram) -----
  function cols() {
    const perSeriesN = series.map((s) => s.points[0] && s.points[0].n);
    const share = S > 1 && new Set(perSeriesN).size > 1 && series.every((s) => s.points.every((p) => p.n));
    if (S > 1) top += legend(series.map((s, i) => ({ name: s.name, color: PAL[i] })), top) + 8;
    const left = 110, right = W - 50; const gw = (right - left) / C;
    const cw = Math.min(170, (gw * 0.88) / S - 6);
    const binLines = cats.map((s) => wrap(s, 22, gw - 14));
    const labH = Math.max(...binLines.map((l) => l.length)) * 27;
    const xAxisH = 40;
    const pB = bottom - labH - xAxisH + 20, pT = top + 68;
    const val = (p) => (share ? p.value / p.n : p.value);
    const mx = Math.max(...series.flatMap((s) => s.points.map(val))) || 1;
    const prim = (p) => (share ? pct1(p.value, p.n) + '%' : fmt(p.value));
    const sec = (p) => (share ? `${fmt(p.value)} of ${p.n}` : p.n ? pct1(p.value, p.n) + '%' : '');
    let pf = 28;
    while (pf > 17 && Math.max(...series.flatMap((s) => s.points.map((p) => tw(prim(p), pf, true)))) > cw + 4) pf -= 1;
    let sf = Math.min(20, pf - 4);
    while (sf > 13 && Math.max(...series.flatMap((s) => s.points.map((p) => tw(sec(p), sf)))) > cw + 6) sf -= 1;
    L(left, pB, right, pB, '#94a3b8', 2);
    for (let i = 0; i < C; i++) {
      const gx = left + i * gw; const groupW = S * cw + (S - 1) * 6; const sx = gx + (gw - groupW) / 2;
      series.forEach((s, j) => {
        const p = s.points[i]; if (!p) return;
        const h = Math.max(p.value > 0 ? 3 : 1, (val(p) / mx) * (pB - pT));
        const x = sx + j * (cw + 6);
        R(x, pB - h, cw, h, PAL[j], 4);
        const st = sec(p);
        if (st) T(x + cw / 2, pB - h - 8, st, { size: sf, fill: MUT, anchor: 'middle' });
        T(x + cw / 2, pB - h - 8 - (st ? sf + 3 : 0), prim(p), { size: pf, bold: true, anchor: 'middle' });
      });
      binLines[i].forEach((l, j) => T(gx + gw / 2, pB + 30 + j * 27, l, { size: 22, anchor: 'middle', fill: INK }));
    }
    const yl = share ? `${c.y_label}: share of each group` : c.y_label;
    T(46, (pT + pB) / 2, yl, { size: 26, fill: SUB, anchor: 'middle', rot: true });
    footer(c.x_label || '');
  }

  // ----- stacked horizontal bars -----
  function stacked() {
    const totals = cats.map((_, i) => series.reduce((a, s) => a + (s.points[i] ? s.points[i].value : 0), 0));
    const full = cats.every((_, i) => { const n = series[0].points[i] && series[0].points[i].n; return n && Math.abs(totals[i] - n) <= 1; });
    top += legend(series.map((s, i) => ({ name: s.name, color: PAL[i] })), top) + 10;
    const avail = bottom - top;
    if (full) cats.forEach((s, i) => { if (!/n\s*=/.test(s)) cats[i] = s + ' (n=' + fmt(totals[i]) + ')'; });
    let f = 24, lines, LW, rowH, bh;
    for (f of [24, 22, 20, 18]) {
      const lw0 = Math.min(600, Math.max(...cats.map((s) => tw(s, f))));
      lines = cats.map((s) => wrap(s, f, lw0));
      LW = Math.max(...lines.flat().map((s) => tw(s, f)));
      bh = Math.max(34, Math.min(C <= 3 ? 150 : 76, avail / C - (C <= 3 ? 60 : 34)));
      rowH = lines.map((l) => Math.max(bh, l.length * f * 1.2));
      if (rowH.reduce((a, b) => a + b, 0) + C * 30 <= avail) break;
    }
    const gap = Math.max(26, Math.min(C <= 3 ? 110 : 60, (avail - rowH.reduce((a, b) => a + b, 0)) / C));
    const xL = 50 + LW, x0 = xL + 24;
    const bw = W - 40 - x0 - (full ? 0 : 90);
    const dmax = Math.max(...totals) || 1;
    let yy = top + gap / 2 + 6;
    for (let i = 0; i < C; i++) {
      const lh = f * 1.2; const y0 = yy + (rowH[i] - lines[i].length * lh) / 2 + f * 0.82;
      lines[i].forEach((l, j) => T(xL, y0 + j * lh, l, { size: f, anchor: 'end' }));
      const by = yy + (rowH[i] - bh) / 2; let x = x0; let lastAbove = -1e9;
      series.forEach((s, j) => {
        const p = s.points[i]; if (!p) return;
        const w = (p.value / (full ? totals[i] || 1 : dmax)) * bw;
        if (w > 0) R(x, by, w, bh, PAL[j], 0);
        const a = `${fmt(p.value)} (${pct1(p.value, totals[i] || 1)}%)`; const b = fmt(p.value);
        const fill = DARK.has(PAL[j]) ? '#ffffff' : INK;
        const ty = by + bh / 2 + 9;
        if (full && tw(a, 26, true) + 14 <= w) T(x + w / 2, ty, a, { size: 26, bold: true, fill, anchor: 'middle' });
        else if (tw(b, 26, true) + 8 <= w) T(x + w / 2, ty, b, { size: 26, bold: true, fill, anchor: 'middle' });
        else { const cx = Math.max(x + w / 2, lastAbove + 30); T(cx, by - 6, b, { size: 20, bold: true, fill: SUB, anchor: 'middle' }); lastAbove = cx; }
        x += w;
      });
      if (!full) T(x + 10, by + bh / 2 + 9, `${fmt(totals[i])} total`, { size: 22, bold: true, fill: SUB });
      yy += rowH[i] + gap;
    }
    footer(full ? `${c.y_label} (each bar = 100% of that row)` : c.y_label || '');
  }

  // ----- dispatch -----
  const ov = c.override || {};
  const mk = (idxs, colorBy) => idxs.map((si, k) => ({ name: series[si].name, color: PAL[colorBy === 'pos' ? k : 0], points: cats.map((_, i) => series[si].points[i]) }));
  let kindUsed = c.kind;
  if (c.kind === 'stacked_bar' && S <= 4) stacked();
  else if (c.kind === 'stacked_bar') {
    // too many segments to read in a stack: one small panel per category
    kindUsed = 'panels';
    const panels = cats.map((cat, ci) => ({ title: cat, series: [{ name: cat, color: PAL[0], points: series.map((s) => s.points[ci]) }] }));
    rawCats.length = 0; series.forEach((s) => rawCats.push(s.name));
    bars({ cats: series.map((s) => s.name), panels, scale: 'share', axis: `${c.y_label} (bar length = share of that group)` });
  } else if (c.kind === 'histogram' && S * C <= 16 && Math.max(...cats.map((s) => s.length)) <= 26) cols();
  else {
    let panels, leg = null, scale;
    if (ov.panels) {
      panels = ov.panels.map((idxs, i) => ({ title: ov.panelTitles[i], series: mk(idxs, 'pos') }));
      leg = ov.legend.map((name, i) => ({ name, color: PAL[i] }));
    } else if (S === 1) panels = [{ series: mk([0]) }];
    else if (S * C <= 18) { panels = [{ series: mk(series.map((_, i) => i), 'pos') }]; leg = series.map((s, i) => ({ name: s.name, color: PAL[i] })); } else panels = series.map((s, i) => ({ title: s.name, series: mk([i]) }));
    if (isPct) scale = 'global';
    else if (c.kind === 'funnel' && S > 1) scale = 'share';
    else if (panels.length > 1) scale = 'share';
    else scale = 'global';
    const axis = scale === 'share' && !isPct ? `${c.y_label} (bar length = share of each group)` : c.y_label || '';
    bars({ cats, panels, legend: leg, scale, axis, catHeader: panels.length > 1 || leg ? null : null });
  }
  document.body.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" font-family="${FONT}"><rect width="${W}" height="${H}" fill="#ffffff"/>${out.join('')}</svg>`;
  return kindUsed;
}

// ---------- node side ----------
function validate(d, id) {
  const probs = [];
  if (!d || typeof d !== 'object') return ['not an object'];
  if (!['bar', 'histogram', 'funnel', 'stacked_bar'].includes(d.kind)) probs.push(`unknown kind "${d.kind}"`);
  if (!Array.isArray(d.series) || !d.series.length) return [...probs, 'no series'];
  const len = d.series[0].points?.length;
  d.series.forEach((s, i) => {
    if (!Array.isArray(s.points) || !s.points.length) { probs.push(`series ${i} has no points`); return; }
    if (s.points.length !== len) probs.push(`series ${i} has ${s.points.length} points, series 0 has ${len}`);
    s.points.forEach((p, j) => {
      if (typeof p.value !== 'number' || !Number.isFinite(p.value)) probs.push(`series ${i} point ${j} value is not a number`);
      if (p.n !== undefined && p.n !== null && typeof p.n !== 'number') probs.push(`series ${i} point ${j} n is not a number`);
    });
  });
  return probs;
}

/** charts: [{ id, takeaway, data }] -> PNGs in outDir. Returns { done, problems }. */
export async function renderCharts(charts, outDir) {
  const { chromium } = require('playwright-core');
  const htmlDir = path.join(outDir, 'html');
  fs.mkdirSync(htmlDir, { recursive: true });
  const problems = [];
  const done = [];
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 }, deviceScaleFactor: 1 });
    for (const item of charts) {
      const d = item.data;
      const probs = validate(d, item.id);
      if (probs.some((p) => /no series|no points|not a number|unknown kind/.test(p))) { problems.push(`${item.id}: ${probs.join('; ')}`); continue; }
      if (probs.length) problems.push(`${item.id}: ${probs.join('; ')} (rendered anyway)`);
      const payload = { ...d, id: item.id, takeaway: item.takeaway, override: OVERRIDES[item.id] || null };
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>${item.id}</title><style>html,body{margin:0;background:#fff}</style></head><body><script>(()=>{const DATA=${JSON.stringify(payload).replace(/</g, '\\u003c')};\n${render.toString()}\nwindow.__kind=render(DATA);})();</script></body></html>`;
      fs.writeFileSync(path.join(htmlDir, item.id + '.html'), html);
      const errs = [];
      const onErr = (e) => errs.push(e.message);
      page.on('pageerror', onErr);
      await page.setContent(html, { waitUntil: 'load' });
      page.off('pageerror', onErr);
      const hasSvg = await page.evaluate(() => !!document.querySelector('svg'));
      if (errs.length || !hasSvg) { problems.push(`${item.id}: render failed (${errs.join('; ') || 'no svg'})`); continue; }
      const png = path.join(outDir, item.id + '.png');
      await page.screenshot({ path: png, clip: { x: 0, y: 0, width: 1600, height: 900 } });
      const issues = await page.evaluate(() => {
        const ts = [...document.querySelectorAll('svg text')].map((t) => ({ r: t.getBoundingClientRect(), s: t.textContent }));
        const o = [];
        ts.forEach((t) => { if (t.r.left < 0 || t.r.right > 1600 || t.r.top < 0 || t.r.bottom > 900) o.push('off-canvas: ' + t.s); });
        for (let i = 0; i < ts.length; i++) for (let j = i + 1; j < ts.length; j++) {
          const a = ts[i].r, b = ts[j].r;
          const ox = Math.min(a.right, b.right) - Math.max(a.left, b.left), oy = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
          if (ox > 3 && oy > a.height * 0.45) o.push(`overlap: "${ts[i].s}" / "${ts[j].s}"`);
        }
        return o;
      });
      done.push({ id: item.id, png, issues });
    }
  } finally {
    await browser.close();
  }
  fs.rmSync(htmlDir, { recursive: true, force: true });
  return { done, problems };
}
