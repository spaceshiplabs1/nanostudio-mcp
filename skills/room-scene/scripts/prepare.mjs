#!/usr/bin/env node
// prepare.mjs <pieces folder> <original photo> <output folder>
//
// Takes what `canvas pieces` saved (background.png, one PNG a piece,
// pieces.json) and the original photo, and:
//   1. checks every piece: repeated, moved, changed, mostly invented, what is
//      left in the photo that no piece covers, and whether the empty room is
//      really this one;
//   2. puts the photo's own pixels back in the background wherever nothing
//      was removed, so it does not drift from the photo;
//   3. reads each piece's shadow from the photo against the empty room;
//   4. writes the scene the template plays: scene.json and its pictures.
//
// scene.json keeps what you edited by hand (products, entrances) when it runs
// again. Exit code 2: there is something to fix before going on.

import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import sharp from "sharp";

const [, , from, photo, out] = process.argv;
if (!from || !photo || !out) {
  console.error("Usage: node prepare.mjs <pieces folder> <original photo> <output folder>");
  process.exit(1);
}

const src = JSON.parse(await readFile(join(from, "pieces.json"), "utf8"));
const W = src.width, H = src.height, N = W * H;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const rgb = (file) => sharp(file).resize(W, H, { fit: "fill" }).flatten({ background: "#fff" }).toColourspace("srgb").removeAlpha().raw().toBuffer();
const O = await rgb(photo), B = await rgb(join(from, src.background.file));

const slug = (s) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "piece";
const ids = new Set();
const idFor = (name) => { const base = slug(name); let id = base; for (let n = 2; ids.has(id); n++) id = `${base}-${n}`; ids.add(id); return id; };

// ── Pieces, back to front ────────────────────────────────────────────────
async function load(p) {
  let x = Math.round(p.x), y = Math.round(p.y), w = Math.round(p.w), h = Math.round(p.h), px;
  if (p.full) {
    // A piece made apart (a retry): a picture as big as the photo, transparent around it.
    const all = await sharp(join(from, p.full)).resize(W, H, { fit: "fill" }).ensureAlpha().raw().toBuffer();
    let x0 = W, y0 = H, x1 = -1, y1 = -1;
    for (let q = 0; q < N; q++) if (all[q * 4 + 3] > 40) { const a = q % W, b = (q / W) | 0; if (a < x0) x0 = a; if (a > x1) x1 = a; if (b < y0) y0 = b; if (b > y1) y1 = b; }
    if (x1 < 0) throw new Error(`${p.full} is empty`);
    x = Math.max(0, x0 - 2); y = Math.max(0, y0 - 2); w = Math.min(W, x1 + 3) - x; h = Math.min(H, y1 + 3) - y;
    px = await sharp(all, { raw: { width: W, height: H, channels: 4 } }).extract({ left: x, top: y, width: w, height: h }).raw().toBuffer();
  } else {
    px = await sharp(join(from, p.file)).resize(w, h, { fit: "fill" }).ensureAlpha().raw().toBuffer();
  }
  return { id: idFor(p.name), name: p.name, x, y, w, h, px };
}
const pieces = [];
for (const p of src.pieces) pieces.push(await load(p));
/** Alpha of a piece at a point of the scene. */
const at = (p, x, y) => (x < p.x || y < p.y || x >= p.x + p.w || y >= p.y + p.h ? 0 : p.px[((y - p.y) * p.w + x - p.x) * 4 + 3]);

const problems = [], notes = [];

// ── 1a. The same object twice ────────────────────────────────────────────
for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
  const a = pieces[i], b = pieces[j];
  if (a.copyOf) continue;
  let both = 0, any = 0, diff = 0;
  for (let y = Math.min(a.y, b.y); y < Math.max(a.y + a.h, b.y + b.h); y += 3) for (let x = Math.min(a.x, b.x); x < Math.max(a.x + a.w, b.x + b.w); x += 3) {
    const u = at(a, x, y) > 128, v = at(b, x, y) > 128;
    if (u || v) any++;
    if (u && v) {
      both++;
      const s = ((y - a.y) * a.w + x - a.x) * 4, t = ((y - b.y) * b.w + x - b.x) * 4;
      diff += (Math.abs(a.px[s] - b.px[t]) + Math.abs(a.px[s + 1] - b.px[t + 1]) + Math.abs(a.px[s + 2] - b.px[t + 2])) / 3;
    }
  }
  if (any && both / any > 0.85 && diff / both < 22) {
    a.copyOf = b.name;
    problems.push({ piece: a.name, what: "repeated", detail: `It came back as a copy of "${b.name}", so it is left out.` });
  }
}
const good = pieces.filter((p) => !p.copyOf);

// ── Who is on top, and the photo put back together ───────────────────────
const top = new Int16Array(N).fill(-1), R = Buffer.from(B), cover = new Uint8Array(N);
good.forEach((p, i) => {
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    const X = p.x + x, Y = p.y + y;
    if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
    const s = (y * p.w + x) * 4, a = p.px[s + 3];
    if (a < 8) continue;
    const q = Y * W + X, k = a / 255;
    cover[q] = Math.max(cover[q], a);
    if (a > 128) top[q] = i;
    for (let c = 0; c < 3; c++) R[q * 3 + c] = R[q * 3 + c] * (1 - k) + p.px[s + c] * k;
  }
});

// ── 1b. Moved, changed or mostly invented ────────────────────────────────
const median = (v) => { v.sort((a, b) => a - b); return v.length ? v[v.length >> 1] : 0; };
good.forEach((p, i) => {
  let solid = 0; const seen = [];
  for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
    if (p.px[(y * p.w + x) * 4 + 3] < 250) continue;
    solid++;
    if (top[(p.y + y) * W + p.x + x] === i) seen.push(y * p.w + x);
  }
  p.seen = solid ? seen.length / solid : 0;
  const step = Math.max(1, (seen.length / 1500) | 0), pts = seen.filter((_, n) => n % step === 0);
  const off = (dx, dy) => median(pts.map((s) => {
    const X = clamp(p.x + (s % p.w) + dx, 0, W - 1), Y = clamp(p.y + ((s / p.w) | 0) + dy, 0, H - 1), o = (Y * W + X) * 3, t = s * 4;
    return (Math.abs(O[o] - p.px[t]) + Math.abs(O[o + 1] - p.px[t + 1]) + Math.abs(O[o + 2] - p.px[t + 2])) / 3;
  }));
  const here = off(0, 0); let best = [here, 0, 0];
  if (here > 4) for (let dy = -16; dy <= 16; dy += 2) for (let dx = -16; dx <= 16; dx += 2) { const d = off(dx, dy); if (d < best[0]) best = [d, dx, dy]; }
  p.diff = here;
  if (p.seen < 0.02) problems.push({ piece: p.name, what: "hidden", detail: "Nothing of it shows: check that it is in the right order." });
  else if (Math.hypot(best[1], best[2]) >= 4 && best[0] < here * 0.7) problems.push({ piece: p.name, what: "moved", detail: `It sits about ${Math.round(Math.hypot(best[1], best[2]))} px from its place (${best[1]}, ${best[2]}).` });
  else if (here > 30) problems.push({ piece: p.name, what: "changed", detail: `What shows of it does not match the photo (${here.toFixed(0)} of 255).` });
  if (p.seen >= 0.02 && p.seen < 0.3) notes.push(`"${p.name}": only ${Math.round(p.seen * 100)}% of it shows in the photo; the rest was imagined. Look at it.`);
});

// ── Half size from here: shadows are soft, and it is four times faster ───
const w2 = W >> 1, h2 = H >> 1, n2 = w2 * h2;
const half = async (buf, ch) => sharp(buf, { raw: { width: W, height: H, channels: ch } }).resize(w2, h2, { fit: "fill" }).toColourspace(ch === 1 ? "b-w" : "srgb").raw().toBuffer();
const o2 = await half(O, 3), b2 = await half(B, 3), r2 = await half(R, 3), c2 = await half(cover, 1);
/** A box blur run three times, close to a gaussian. */
function blur(v, r) {
  let a = Float32Array.from(v);
  const t = new Float32Array(n2);
  for (let k = 0; k < 3; k++) {
    for (let y = 0; y < h2; y++) { let s = 0; const g = (x) => a[y * w2 + clamp(x, 0, w2 - 1)]; for (let x = -r; x <= r; x++) s += g(x); for (let x = 0; x < w2; x++) { t[y * w2 + x] = s / (2 * r + 1); s += g(x + r + 1) - g(x - r); } }
    for (let x = 0; x < w2; x++) { let s = 0; const g = (y) => t[clamp(y, 0, h2 - 1) * w2 + x]; for (let y = -r; y <= r; y++) s += g(y); for (let y = 0; y < h2; y++) { a[y * w2 + x] = s / (2 * r + 1); s += g(y + r + 1) - g(y - r); } }
  }
  return a;
}
/** Distance to the nearest marked pixel (chamfer). */
function distance(mark) {
  const d = new Float32Array(n2);
  for (let q = 0; q < n2; q++) d[q] = mark[q] ? 0 : 1e6;
  const go = (q, x, y, dx, dy, c) => { const X = x + dx, Y = y + dy; if (X >= 0 && Y >= 0 && X < w2 && Y < h2) d[q] = Math.min(d[q], d[Y * w2 + X] + c); };
  for (let y = 0; y < h2; y++) for (let x = 0; x < w2; x++) { const q = y * w2 + x; go(q, x, y, -1, 0, 1); go(q, x, y, 0, -1, 1); go(q, x, y, -1, -1, 1.41); go(q, x, y, 1, -1, 1.41); }
  for (let y = h2 - 1; y >= 0; y--) for (let x = w2 - 1; x >= 0; x--) { const q = y * w2 + x; go(q, x, y, 1, 0, 1); go(q, x, y, 0, 1, 1); go(q, x, y, 1, 1, 1.41); go(q, x, y, -1, 1, 1.41); }
  return d;
}
/** The connected areas of a mask: [{ size, x0, y0, x1, y1, px }]. */
function areas(mask) {
  const seen = new Uint8Array(n2), all = [];
  for (let s = 0; s < n2; s++) {
    if (!mask[s] || seen[s]) continue;
    const px = [s]; seen[s] = 1; let x0 = w2, y0 = h2, x1 = 0, y1 = 0;
    for (let k = 0; k < px.length; k++) {
      const q = px[k], x = q % w2, y = (q / w2) | 0;
      if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y;
      for (const [X, Y] of [[x - 1, y], [x + 1, y], [x, y - 1], [x, y + 1]]) { const t = Y * w2 + X; if (X >= 0 && Y >= 0 && X < w2 && Y < h2 && mask[t] && !seen[t]) { seen[t] = 1; px.push(t); } }
    }
    all.push({ size: px.length, x0, y0, x1, y1, px });
  }
  return all;
}
const lum = (b, q) => 0.299 * b[q * 3] + 0.587 * b[q * 3 + 1] + 0.114 * b[q * 3 + 2];

// ── 1c. What is in the photo and in no piece ─────────────────────────────
// Different from the photo and not just darker (that is a shadow): another color.
const odd = new Float32Array(n2);
for (let q = 0; q < n2; q++) {
  const a = lum(o2, q) + 8, b = lum(r2, q) + 8, k = a / b; let c = 0;
  for (let t = 0; t < 3; t++) c += Math.abs(o2[q * 3 + t] - ((r2[q * 3 + t] + 8) * k - 8)) / 3;
  if (c > 12 || k > 1.45 || k < 0.3) odd[q] = 1;
}
const solidOdd = blur(odd, 3), oddMask = new Uint8Array(n2);
for (let q = 0; q < n2; q++) oddMask[q] = solidOdd[q] > 0.55 ? 1 : 0;
const missing = areas(oddMask).filter((a) => a.size > n2 * 0.0005).sort((a, b) => b.size - a.size).slice(0, 12);
const left = new Uint8Array(n2);
for (const m of missing) { for (const q of m.px) left[q] = 1; notes.push(`Not in any piece, or different: around x ${m.x0 * 2}-${m.x1 * 2}, y ${m.y0 * 2}-${m.y1 * 2} (red in check.jpg).`); }

// Where something stayed in the photo there are no shadows to read: its thin
// parts (legs, cords) would pass for one. `leave` in pieces.json adds boxes.
const inBox = new Uint8Array(n2);
const boxes = (src.leave ?? []).map((b) => [b.x / 2, b.y / 2, (b.x + b.w) / 2, (b.y + b.h) / 2]);
// Marks close together are one thing seen in parts: its back here, a leg there.
const parts = missing.map((m) => [m.x0, m.y0, m.x1, m.y1]).filter((b) => (b[2] - b[0]) * (b[3] - b[1]) < n2 * 0.06);
for (let i = 0; i < parts.length; i++) for (let j = i + 1; j < parts.length; j++) {
  const a = parts[i], b = parts[j], u = [Math.min(a[0], b[0]), Math.min(a[1], b[1]), Math.max(a[2], b[2]), Math.max(a[3], b[3])];
  if (Math.max(b[0] - a[2], a[0] - b[2], b[1] - a[3], a[1] - b[3]) > 24 || (u[2] - u[0]) * (u[3] - u[1]) > n2 * 0.06) continue;
  parts[i] = u; parts.splice(j, 1); j = i;
}
for (const [x0, y0, x1, y1] of parts) { const g = Math.max(8, (x1 - x0) * 0.2); boxes.push([x0 - g, y0 - 8, x1 + g, y1 + g]); }
for (const [x0, y0, x1, y1] of boxes) for (let y = Math.max(0, y0 | 0); y < Math.min(h2, y1); y++) for (let x = Math.max(0, x0 | 0); x < Math.min(w2, x1); x++) inBox[y * w2 + x] = 1;
const outBox = blur(inBox, 4);

// ── 1d. The background is another room, or its light changed ─────────────
// Measured far from every piece, where no shadow reaches.
let drift = 0, far = 0; const toPiece = distance(Uint8Array.from(c2, (v) => (v > 6 ? 1 : 0)));
for (let q = 0; q < n2; q++) if (toPiece[q] > 60 && !inBox[q]) { drift += Math.abs(lum(b2, q) - lum(o2, q)); far++; }
drift = far > n2 * 0.03 ? drift / far : 0;
if (drift > 5) problems.push({ piece: null, what: "background", detail: `The empty room does not match the photo: its light is ${drift.toFixed(0)} of 255 away even far from the furniture. Use the background that came out of the same run as the pieces, on this same photo.` });

// ── 3. Shadows: how much darker the photo is than the empty room ─────────
const covered = new Uint8Array(n2), ratio = new Float32Array(n2), known = new Float32Array(n2);
// Something left in the photo is not a shadow, nor are its edges.
const fromLeft = distance(left);
for (let q = 0; q < n2; q++) covered[q] = c2[q] > 6 || fromLeft[q] < 8 ? 1 : 0;
const nearPiece = distance(covered);
for (let q = 0; q < n2; q++) { known[q] = nearPiece[q] > 2 ? 1 : 0; ratio[q] = known[q] * Math.min(1, (lum(o2, q) + 6) / (lum(b2, q) + 6)); }
const fill = (r) => { const v = blur(ratio, r), k = blur(known, r); return (q) => (k[q] > 0.03 ? v[q] / k[q] : null); };
const f1 = fill(1), steps = [2, 5, 12, 30].map(fill);
const T = new Float32Array(n2), dark = new Uint8Array(n2), kept = new Uint8Array(n2);
for (let q = 0; q < n2; q++) {
  let v = known[q] ? f1(q) : null;
  for (const f of steps) v ??= f(q);
  v ??= 1;
  // Under 5% is the model's own drift, not a shadow.
  const k = clamp((1 - v - 0.05) / 0.07, 0, 1);
  T[q] = 1 - (1 - v) * k * k * (3 - 2 * k) * clamp((fromLeft[q] - 6) / 14, 0, 1);
  if (inBox[q] || outBox[q] > 0.01) { kept[q] = T[q] < 0.985 || odd[q] ? 1 : 0; T[q] = 1 - (1 - T[q]) * clamp(1 - 2 * outBox[q], 0, 1); }
  dark[q] = T[q] < 0.96 ? 1 : 0;
}
// Only what touches a piece: the rest of the room keeps its own light.
const shade = new Float32Array(n2);
for (const a of areas(dark)) if (a.size > 40 && a.px.some((q) => nearPiece[q] < 14)) for (const q of a.px) shade[q] = 1;
const soft = blur(shade, 3);
for (let q = 0; q < n2; q++) T[q] = 1 - (1 - T[q]) * Math.min(1, soft[q] * 1.6);

// ── Entrances: a first guess, to edit in scene.json ──────────────────────
const lowest = Math.max(...good.map((p) => p.y + p.h));
/** What it stands on: the piece behind it that holds its foot. */
const onTopOf = (p, i) => good.findIndex((b, j) => j !== i && b.w > p.w * 1.6 && [0.3, 0.5, 0.7].filter((f) => at(b, Math.round(p.x + p.w * f), Math.min(H - 1, p.y + p.h - 4)) > 128).length >= 2);
/** Where its feet are: the points of its lowest part. */
const footOn = (p, b) => { let n = 0; for (let f = 0.04; f < 1; f += 0.04) for (let g = 0.8; g < 1; g += 0.04) { const x = Math.round(p.x + p.w * f), y = Math.round(p.y + p.h * g); if (at(p, x, y) > 128 && at(b, x, y) > 128) n++; } return n > 3; };
// A rug: flat, and something about as tall as it stands on it.
good.forEach((p, i) => { p.rug = p.h < p.w * 0.5 && good.some((b, j) => j > i && b.h > p.h * 0.6 && b.w < p.w && footOn(b, p)); });
good.forEach((p, i) => {
  const cx = (p.x + p.w / 2) / W;
  p.on = p.w * p.h < N * 0.02 ? onTopOf(p, i) : -1;
  if (p.on >= 0 && good[p.on].rug) p.on = -1;
  p.enter = p.rug ? (cx < 0.5 ? "left" : "right") : p.y <= H * 0.02 && p.y + p.h < H * 0.75 ? "hang" : p.on >= 0 ? "drop" : p.y + p.h > lowest * 0.93 ? "front" : p.w > W * 0.2 ? (cx < 0.5 ? "left" : "right") : cx < 0.3 ? "left" : cx > 0.7 ? "right" : "drop";
});
const turn = { hang: 0, left: 1, right: 1, drop: 2, front: 3 };
const order = good.map((p, i) => ({ p, i, k: p.rug ? 0.5 : p.on >= 0 ? 4 : p.enter === "drop" ? 2 : p.w > W * 0.2 ? 1 : turn[p.enter] })).sort((a, b) => a.k - b.k || a.i - b.i);
let clock = 0.1, was = -1;
for (const o of order) { if (o.k !== was) { clock += was < 0 ? 0 : 0.18; was = o.k; } o.p.at = Math.round(clock * 100) / 100; clock += o.k === 1 ? 0.3 : 0.12; }

// ── Each piece's share of the shadow ─────────────────────────────────────
// Every dark pixel is shared among the pieces near it so that, multiplied
// together, their shadows give back exactly the photo's.
const stand = good.filter((p) => p.enter !== "hang" && p.on < 0);
for (const p of good) {
  if (p.enter === "hang") continue;
  const m = new Uint8Array(n2), foot = p.y + p.h * 0.55;
  for (let y = p.y; y < p.y + p.h; y += 2) for (let x = p.x; x < p.x + p.w; x += 2) if (y > foot && at(p, x, y) > 128 && x >= 0 && y >= 0 && (x >> 1) < w2 && (y >> 1) < h2) m[(y >> 1) * w2 + (x >> 1)] = 1;
  p.d = distance(m);
}
const share = new Float32Array(n2);
for (const p of stand) { p.k = new Float32Array(n2); for (let q = 0; q < n2; q++) { p.k[q] = Math.exp(-p.d[q] / 34) + 1e-12; share[q] += p.k[q]; } }

// ── Shadows that fall on another piece: a table on a rug, a cup on a table ─
// The photo against the piece itself. If the piece came back with the shadow
// already painted on it there is nothing to read, and nothing is written.
const onto = [];
const alpha2 = async (p) => { const f = Buffer.alloc(N); for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) { const X = p.x + x, Y = p.y + y; if (X >= 0 && Y >= 0 && X < W && Y < H) f[Y * W + X] = p.px[(y * p.w + x) * 4 + 3]; } return half(f, 1); };
for (let j = 0; j < good.length; j++) {
  const b = good[j], riders = good.filter((p, i) => i > j && p.d && b.w > p.w * 0.9 && footOn(p, b));
  if (!riders.length) continue;
  const mine = await alpha2(b), other = new Uint8Array(n2);
  for (let q = 0; q < n2; q++) other[q] = mine[q] < 250 || top[((q / w2) | 0) * 2 * W + (q % w2) * 2] !== j ? 1 : 0;
  const d = distance(other), ok = new Float32Array(n2), v = new Float32Array(n2);
  for (let q = 0; q < n2; q++) if (d[q] > 3 && !left[q] && !inBox[q]) { ok[q] = 1; v[q] = Math.min(1, (lum(o2, q) + 6) / (lum(r2, q) + 6)); }
  const fills = [2, 5, 12, 30].map((g) => [blur(v, g), blur(ok, g)]), S = new Float32Array(n2).fill(1); let dim = 0;
  for (let q = 0; q < n2; q++) {
    if (mine[q] < 8) continue;
    let t = 1; for (const [a, k] of fills) if (k[q] > 0.03) { t = a[q] / k[q]; break; }
    const near = Math.min(...riders.map((p) => p.d[q])), k = clamp((1 - t - 0.06) / 0.08, 0, 1);
    S[q] = 1 - (1 - t) * k * k * (3 - 2 * k) * (mine[q] / 255) * clamp((130 - near) / 60, 0, 1);
    if (S[q] < 0.94 && ok[q]) dim++;
  }
  if (dim < 150) continue;
  b.S = S;
  const all = new Float32Array(n2);
  for (const p of riders) for (let q = 0; q < n2; q++) all[q] += Math.exp(-p.d[q] / 34) + 1e-12;
  for (const p of riders) onto.push({ p, b, s: S.map((t, q) => (t < 1 ? Math.pow(t, (Math.exp(-p.d[q] / 34) + 1e-12) / all[q]) : 1)) });
}

// ── 2. The background, with the photo's own pixels back ──────────────────
const touched = new Float32Array(n2);
for (let q = 0; q < n2; q++) touched[q] = nearPiece[q] < 16 || T[q] < 0.985 || left[q] || kept[q] ? 1 : 0;
const away = distance(touched), keep2 = Buffer.alloc(n2);
for (let q = 0; q < n2; q++) keep2[q] = Math.round(255 * clamp((away[q] - 4) / 16, 0, 1));
const keep = await sharp(keep2, { raw: { width: w2, height: h2, channels: 1 } }).resize(W, H, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
const BG = Buffer.alloc(N * 3); let same = 0;
for (let q = 0; q < N; q++) { const k = keep[q] / 255; if (k > 0.99) same++; for (let c = 0; c < 3; c++) BG[q * 3 + c] = Math.round(B[q * 3 + c] * (1 - k) + O[q * 3 + c] * k); }

// ── 4. The scene ─────────────────────────────────────────────────────────
await mkdir(join(out, "img"), { recursive: true });
const raw3 = { raw: { width: W, height: H, channels: 3 } };
await sharp(O, raw3).webp({ quality: 90 }).toFile(join(out, "img", "photo.webp"));
await sharp(BG, raw3).webp({ quality: 90 }).toFile(join(out, "img", "background.webp"));
const file = join(out, "scene.json");
const before = existsSync(file) ? JSON.parse(await readFile(file, "utf8")) : null;
const scene = {
  width: W, height: H, photo: "img/photo.webp", background: "img/background.webp",
  title: before?.title ?? "", currency: before?.currency ?? "USD", locale: before?.locale ?? "en", cart_url: before?.cart_url ?? null,
  ...(before?.text ? { text: before.text } : {}), pieces: [],
};
/** Saves a shadow, cut to where there is one. */
async function shadow(s, name) {
  let x0 = w2, y0 = h2, x1 = -1, y1 = -1;
  for (let q = 0; q < n2; q++) if (s[q] < 0.985) { const x = q % w2, y = (q / w2) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  x0 = Math.max(0, x0 - 6); y0 = Math.max(0, y0 - 6); x1 = Math.min(w2 - 1, x1 + 6); y1 = Math.min(h2 - 1, y1 + 6);
  const sw = x1 - x0 + 1, sh = y1 - y0 + 1, b = Buffer.alloc(sw * sh);
  for (let y = 0; y < sh; y++) for (let x = 0; x < sw; x++) b[y * sw + x] = Math.round(255 * s[(y0 + y) * w2 + x0 + x]);
  await sharp(b, { raw: { width: sw, height: sh, channels: 1 } }).webp({ quality: 84 }).toFile(join(out, "img", `${name}.webp`));
  return { file: `img/${name}.webp`, x: x0 * 2, y: y0 * 2, w: sw * 2, h: sh * 2 };
}
for (const p of good) {
  await sharp(p.px, { raw: { width: p.w, height: p.h, channels: 4 } }).webp({ quality: 90, alphaQuality: 100 }).toFile(join(out, "img", `${p.id}.webp`));
  const old = before?.pieces.find((x) => x.id === p.id);
  const e = { id: p.id, name: old?.name ?? p.name, file: `img/${p.id}.webp`, x: p.x, y: p.y, w: p.w, h: p.h, enter: old?.enter ?? p.enter, at: old?.at ?? p.at, product: { id: null, name: p.name, price: null, stock: null, url: null, description: null, ...old?.product } };
  if (p.on >= 0) e.on = good[p.on].id;
  if (p.k) {
    const f = await shadow(Float32Array.from(T, (t, q) => (t < 1 ? Math.pow(t, p.k[q] / share[q]) : 1)), `${p.id}-shadow`);
    if (f) e.shadow = f;
  }
  for (const o of onto) if (o.p === p) { const f = await shadow(o.s, `${p.id}-on-${o.b.id}`); if (f) (e.shadow_on ??= []).push({ piece: o.b.id, ...f }); }
  scene.pieces.push(e);
}
await writeFile(file, JSON.stringify(scene, null, 2));

// ── What to look at ──────────────────────────────────────────────────────
const T1 = await sharp(Buffer.from(T.map((v) => v * 255)), { raw: { width: w2, height: h2, channels: 1 } }).resize(W, H, { fit: "fill" }).toColourspace("b-w").raw().toBuffer();
const re = Buffer.alloc(N * 3); for (let q = 0; q < N * 3; q++) re[q] = BG[q] * T1[(q / 3) | 0] / 255;
for (const p of good) for (let y = 0; y < p.h; y++) for (let x = 0; x < p.w; x++) {
  const X = p.x + x, Y = p.y + y; if (X < 0 || Y < 0 || X >= W || Y >= H) continue;
  const s = (y * p.w + x) * 4, k = p.px[s + 3] / 255, q = (Y * W + X) * 3, l = p.S ? p.S[Math.min(h2 - 1, Y >> 1) * w2 + Math.min(w2 - 1, X >> 1)] : 1;
  if (k) for (let c = 0; c < 3; c++) re[q + c] = re[q + c] * (1 - k) + p.px[s + c] * l * k;
}
let sum = 0; for (let q = 0; q < N * 3; q++) sum += Math.abs(re[q] - O[q]);
const marked = Buffer.from(o2); for (let q = 0; q < n2; q++) if (left[q]) { marked[q * 3] = 255; marked[q * 3 + 1] *= 0.3; marked[q * 3 + 2] *= 0.3; }
const view = (b, w, h) => sharp(b, { raw: { width: w, height: h, channels: 3 } }).resize(1000).png().toBuffer();
const vh = Math.round((1000 * H) / W);
await sharp({ create: { width: 2000, height: vh * 2, channels: 3, background: "#fff" } }).composite([
  { input: await view(marked, w2, h2), left: 0, top: 0 }, { input: await view(re, W, H), left: 1000, top: 0 },
  { input: await view(BG, W, H), left: 0, top: vh }, { input: await sharp(T1, { raw: { width: W, height: H, channels: 1 } }).resize(1000, vh, { fit: "fill" }).toColourspace("srgb").png().toBuffer(), left: 1000, top: vh },
]).jpeg({ quality: 88 }).toFile(join(out, "check.jpg"));

const report = { pieces: good.map((p) => ({ name: p.name, id: p.id, shows: Math.round(p.seen * 100) / 100, difference: Math.round(p.diff * 10) / 10, enter: p.enter })), background_from_photo: Math.round((same / N) * 100) / 100, background_drift: Math.round(drift * 10) / 10, rebuilt_difference: Math.round((sum / (N * 3)) * 100) / 100, problems, notes };
await writeFile(join(out, "report.json"), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
console.log("\nLook at check.jpg: the photo (red = in no piece), the scene put back together, the empty room, the shadows.");
process.exitCode = problems.length ? 2 : 0;
