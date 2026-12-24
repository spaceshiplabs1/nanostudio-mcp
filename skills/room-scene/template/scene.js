// Plays a scene.json made by scripts/prepare.mjs: the room fills up piece by
// piece, then each piece can be pointed at, opened, dragged to the bag or added.
// No dependencies. Everything about a room is in scene.json; nothing here is.
//
// To use your own cart, listen on the .scene element:
//   el.addEventListener("scene:add", (e) => { e.preventDefault(); myCart.add(e.detail) })
// e.detail is the piece: { id, name, product }. preventDefault() keeps the
// built-in bag out of it (and `stock` too); the piece still flies.

const TEXT = {
  en: { add: "Add to bag", out: "No more in stock", see: "View product", close: "Close", bag: "Bag", empty: "Your bag is empty.", remove: "Remove", total: "Total", pay: "Checkout", pieces: "In this room" },
  es: { add: "Agregar al carrito", out: "No hay más", see: "Ver producto", close: "Cerrar", bag: "Carrito", empty: "Tu carrito está vacío.", remove: "Quitar", total: "Total", pay: "Pagar", pieces: "En este cuarto" },
};
const BAG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M5 8h14l1 12H4L5 8Z"/><path d="M9 10V7a3 3 0 0 1 6 0v3" stroke-linecap="round"/></svg>';

const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const smooth = (v) => { const u = clamp(v); return u * u * (3 - 2 * u); };
const TURN = Math.PI * 2;
/** How long each entrance takes to arrive, in seconds. */
const LONG = { hang: 0.38, drop: 0.3, left: 0.58, right: 0.58, front: 0.52 };

/** Where a piece is at time t: all of it a function of t, so it can be played,
 *  paused or run backwards. x, y in scene pixels. */
function pose(p, t, W, H) {
  const s = t - p.at, d = LONG[p.enter] ?? 0.4, u = clamp(s / d), after = Math.max(0, s - d);
  const lean = (p.index % 2 ? 1 : -1) * (p.w < W * 0.15 ? 7 : 1.2);
  const o = { x: 0, y: 0, turn: 0, scale: 1, up: 0, out: s <= 0 };
  if (p.enter === "hang") { // falls until its cord is tight, bounces and sways
    const calm = 1 - smooth((after - 0.9) / 0.9);
    o.y = u < 1 ? -(p.y + p.h + 30) * (1 - u * u) : H * 0.045 * Math.exp(-5.2 * after) * Math.sin(TURN * 2.3 * after) * calm;
    o.turn = 1.2 * Math.sign(lean) * Math.exp(-1.5 * after) * Math.sin(TURN * 0.85 * after) * calm;
  } else if (p.enter === "drop") {
    const arc = (v) => (v > 0 && v < 1 ? 4 * v * (1 - v) : 0), bounce = Math.min(30, p.h * 0.14);
    o.y = u < 1 ? -(p.y + p.h + 40) * (1 - u * u) : -bounce * (arc(after / 0.2) + 0.26 * arc((after - 0.2) / 0.12));
    o.up = -o.y;
    o.turn = u < 1 ? lean * (1 - u) : -lean * 0.14 * Math.exp(-9 * after) * Math.sin(TURN * 3.1 * after);
  } else { // comes in fast, goes a little past and settles
    const k = (1 - u) ** 3.2, v = clamp((u - 0.45) / 0.55), stop = Math.sin(Math.PI * v) * (1 - v) * 1.6;
    if (p.enter === "front") {
      o.x = ((p.x + p.w / 2) / W - 0.5) * W * 0.6 * k; o.scale = 1 + 0.3 * k;
      o.y = (H - p.y + p.h * 0.3 + 40) * k - 16 * stop; o.turn = lean * k;
    } else {
      const side = p.enter === "right" ? 1 : -1;
      o.x = side * ((side > 0 ? W - p.x : p.x + p.w) + 60) * k - side * 18 * stop; o.turn = -side * Math.min(2, Math.abs(lean)) * stop;
    }
  }
  return o;
}

const el = (tag, cls, props = {}) => Object.assign(document.createElement(tag), cls ? { className: cls } : {}, props);
const picture = async (url) => { const i = el("img"); i.alt = ""; i.src = url; await i.decode(); return i; };

export async function start(root) {
  const base = new URL(root.dataset.scene, document.baseURI);
  const scene = await (await fetch(base)).json();
  const { width: W, height: H } = scene, url = (f) => new URL(f, base).href;
  const text = { ...(TEXT[scene.locale?.slice(0, 2)] ?? TEXT.en), ...scene.text };
  const money = (n) => new Intl.NumberFormat(scene.locale, { style: "currency", currency: scene.currency, maximumFractionDigits: n % 1 ? 2 : 0 }).format(n);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const view = el("div", "scene-view"), stage = el("div", "scene-stage");
  root.style.setProperty("--ratio", W / H);
  view.append(stage); root.append(view);

  const [room, photo, ...images] = await Promise.all([scene.background, scene.photo, ...scene.pieces.map((p) => p.file)].map((f) => (f ? picture(url(f)) : null)));
  room.className = "scene-full";
  // The photo is a canvas: when a piece leaves its place, a hole opens there.
  const front = el("canvas", "scene-full scene-photo", { width: W, height: H }); front.getContext("2d").drawImage(photo, 0, 0, W, H);
  front.setAttribute("role", "img"); front.setAttribute("aria-label", scene.title || text.pieces);
  const place = (i, b) => Object.assign(i.style, { left: `${(b.x / W) * 100}%`, top: `${(b.y / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%` });
  const pieces = scene.pieces.map((p, index) => ({ ...p, index, img: images[index], shades: [] }));
  stage.append(room);
  const shades = pieces.flatMap((p) => [...(p.shadow ? [{ p, on: null, s: p.shadow }] : []), ...(p.shadow_on ?? []).map((s) => ({ p, on: s.piece, s }))]);
  await Promise.all(shades.map(async (d) => { d.img = await picture(url(d.s.file)); d.img.className = "scene-shadow"; place(d.img, d.s); d.p.shades.push(d); }));
  for (const d of shades) if (!d.on) stage.append(d.img);
  for (const p of pieces) {
    place(p.img, p); p.img.style.transformOrigin = p.enter === "hang" ? "50% 0" : "50% 100%"; stage.append(p.img);
    for (const d of shades) if (d.on === p.id) stage.append(d.img); // what falls on this piece
  }
  // The photo itself comes in once every piece is in place: the room ends
  // exactly as it was taken, with whatever small thing was never cut out.
  const dim = el("div", "scene-dim"), light = el("canvas", "scene-full scene-light"), tag = el("div", "scene-tag");
  stage.append(front, dim, light, tag);

  // ── The entrance ──
  const landed = Math.max(0, ...pieces.map((p) => p.at + (LONG[p.enter] ?? 0.4))) + 0.45, end = landed + 0.35;
  function put(p, t) {
    const k = stage.clientWidth / W, o = pose(p, t, W, H);
    p.img.style.visibility = o.out || p.away ? "hidden" : "";
    p.img.style.transform = `translate(${o.x * k}px, ${o.y * k}px) rotate(${o.turn}deg) scale(${o.scale})`;
    // A shadow goes with its piece; one coming through the air meets it on the floor.
    const air = p.enter === "drop";
    for (const d of p.shades) {
      d.img.style.opacity = o.out || p.away ? 0 : air ? clamp(1 - o.up / (H * 0.28)) ** 1.5 : clamp(1 - Math.abs(o.y) / (H * 0.33));
      d.img.style.transform = air || d.on ? "" : `translate(${o.x * k}px, ${o.y * k}px)`;
    }
  }
  function draw(t) { for (const p of pieces) put(p, t); front.style.opacity = smooth((t - landed) / 0.35); }
  let ready = false, shone = still;
  const finish = () => { draw(end + 9); ready = true; if (!shone) { shone = true; shine(); } root.dispatchEvent(new CustomEvent("scene:ready", { bubbles: true })); };
  function play() {
    settleAll(); ready = false; const from = performance.now();
    const step = (now) => { const t = (now - from) / 1000; if (t >= end) return finish(); draw(t); requestAnimationFrame(step); };
    draw(0); requestAnimationFrame(step);
  }

  function shine() {
    const c = el("canvas", "scene-full scene-shine", { width: w, height: h }), g = c.getContext("2d"), m = g.createImageData(w, h);
    for (let q = 0; q < over.length; q++) if (over[q] >= 0) m.data[q * 4 + 3] = 255;
    g.putImageData(m, 0, 0); g.globalCompositeOperation = "source-in"; g.drawImage(photo, 0, 0, w, h);
    c.addEventListener("animationend", () => c.remove()); dim.before(c);
  }

  // ── Which piece is under the pointer: by its outline, not its box ──
  const w = Math.min(1360, W), h = Math.round((w * H) / W), f = w / W, over = new Int16Array(w * h).fill(-1);
  const work = el("canvas", "", { width: w, height: h }), ink = work.getContext("2d", { willReadFrequently: true });
  for (const p of pieces) {
    ink.clearRect(0, 0, w, h); ink.drawImage(p.img, p.x * f, p.y * f, p.w * f, p.h * f);
    const a = ink.getImageData(0, 0, w, h).data;
    for (let q = 0; q < over.length; q++) if (a[q * 4 + 3] > 110) over[q] = p.index;
  }
  light.width = w; light.height = h;
  /** The box of what shows of a piece, 0 to 1. */
  const seen = (i) => { let x0 = w, x1 = 0, y0 = h, y1 = 0; for (let q = 0; q < over.length; q++) if (over[q] === i) { const x = q % w, y = (q / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } return { x0: x0 / w, x1: x1 / w, y0: y0 / h, y1: y1 / h }; };
  let on = -1;
  function point(i) {
    if (i === on) return;
    on = i; stage.classList.toggle("is-on", i >= 0);
    if (i < 0) return;
    // Only what shows of it: the photo's own pixels, through its outline.
    const p = pieces[i], m = ink.createImageData(w, h);
    const b = seen(i);
    for (let q = 0; q < over.length; q++) if (over[q] === i) m.data[q * 4 + 3] = 255;
    ink.putImageData(m, 0, 0);
    const g = light.getContext("2d");
    g.globalCompositeOperation = "copy"; g.drawImage(work, 0, 0);
    g.globalCompositeOperation = "source-in"; g.drawImage(photo, 0, 0, w, h);
    tag.replaceChildren(p.product.name, ...(p.product.price != null ? [el("small", "", { textContent: money(p.product.price) })] : []));
    const half = (tag.offsetWidth / 2 + 8) / stage.clientWidth;
    tag.style.left = `${clamp((b.x0 + b.x1) / 2, half, 1 - half) * 100}%`;
    tag.style.top = `max(48px, calc(${b.y0 * 100}% - 10px))`;
  }
  const under = (e) => { const r = stage.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * w | 0, y = ((e.clientY - r.top) / r.height) * h | 0; const i = x >= 0 && y >= 0 && x < w && y < h ? over[y * w + x] : -1; return i >= 0 && !pieces[i].away ? i : -1; };
  stage.addEventListener("pointermove", (e) => ready && !grab?.ghost && e.pointerType === "mouse" && point(under(e)));
  stage.addEventListener("pointerleave", () => point(-1));
  stage.addEventListener("click", (e) => { if (!ready || dragged) { dragged = false; return; } const i = under(e); point(i); if (i >= 0) open(pieces[i]); else close(); });

  // ── The same pieces as a list ──
  const list = el("ul", "scene-list"); list.setAttribute("aria-label", text.pieces);
  for (const p of pieces) {
    const li = el("li"), b = el("button", "", { type: "button", textContent: p.product.name });
    b.addEventListener("focus", () => ready && point(p.index));
    b.addEventListener("blur", () => point(-1));
    b.addEventListener("click", () => open(p));
    li.append(b); list.append(li);
  }

  // ── Leaving and coming back ──
  // Opening the photo only where the piece was keeps in place whatever was
  // never cut out. Under the hole are the empty room and the other pieces.
  const away = new Map(), waits = new Set();
  const sw = Math.round(w / 4), sh = Math.round(h / 4);
  /** What goes along: the piece and everything standing on it. */
  const group = (p) => { const g = [p]; for (const q of pieces) if (g.some((x) => x.id === q.on)) g.push(q); return g.filter((q) => !q.away); };
  function holeOf(g) {
    const ids = new Set(g.map((p) => p.index)), m = ink.createImageData(w, h);
    ink.clearRect(0, 0, w, h);
    for (const p of g) for (const d of p.shades) {
      ink.clearRect(0, 0, w, h); ink.drawImage(d.img, d.s.x * f, d.s.y * f, d.s.w * f, d.s.h * f);
      const a = ink.getImageData(0, 0, w, h).data;
      for (let q = 0; q < over.length; q++) if (a[q * 4 + 3] > 250) m.data[q * 4 + 3] = Math.max(m.data[q * 4 + 3], (255 - a[q * 4] - 4) * 6);
    }
    for (let q = 0; q < over.length; q++) if (ids.has(over[q])) m.data[q * 4 + 3] = 255;
    ink.putImageData(m, 0, 0);
    const c = el("canvas", "", { width: sw, height: sh }), s = c.getContext("2d");
    s.imageSmoothingQuality = "high"; // small and back: a soft edge
    for (const [x, y] of [[0, 0], [2, 0], [-2, 0], [0, 2], [0, -2], [1, 1], [-1, -1], [1, -1], [-1, 1]]) s.drawImage(work, x, y, sw, sh);
    return c;
  }
  function openPhoto() {
    const g = front.getContext("2d");
    g.globalCompositeOperation = "copy"; g.drawImage(photo, 0, 0, W, H);
    g.globalCompositeOperation = "destination-out"; for (const hole of away.values()) g.drawImage(hole, 0, 0, W, H);
  }
  /** The bit of photo over a hole, on its own, to fade it. */
  function patch(hole, others) {
    const c = el("canvas", "scene-full", { width: w, height: h }), g = c.getContext("2d");
    g.drawImage(hole, 0, 0, w, h); g.globalCompositeOperation = "source-in"; g.drawImage(photo, 0, 0, w, h);
    g.globalCompositeOperation = "destination-out"; for (const o of others) g.drawImage(o, 0, 0, w, h);
    front.after(c); return c;
  }
  const done = (a) => a.finished.catch(() => {});
  /** Takes a piece out of the room: what comes back is a copy that can move over the page. */
  function lift(p) {
    const g = group(p), hole = holeOf(g), bit = patch(hole, away.values()), r = p.img.getBoundingClientRect();
    const ghost = { p, g, node: el("div", "scene-fly"), r, x: 0, y: 0, s: 1, ox: r.left + r.width / 2, oy: r.top + r.height / 2 };
    Object.assign(ghost.node.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
    for (const q of g) {
      const b = q.img.getBoundingClientRect(), i = el("img", "", { src: q.img.src, alt: "" });
      Object.assign(i.style, { left: `${b.left - r.left}px`, top: `${b.top - r.top}px`, width: `${b.width}px`, height: `${b.height}px` });
      ghost.node.append(i); q.away = true; q.img.style.visibility = "hidden";
      for (const d of q.shades) { d.img.style.transition = "opacity .25s"; d.img.style.opacity = 0; }
    }
    away.set(p, hole); openPhoto(); point(-1); root.append(ghost.node);
    done(bit.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" })).then(() => bit.remove());
    return ghost;
  }
  const look = (o) => `translate(${o.x}px, ${o.y}px) scale(${o.s})`;
  const move = (o) => { o.node.style.transformOrigin = `${o.ox - o.r.left}px ${o.oy - o.r.top}px`; o.node.style.transform = look(o); };
  async function closePhoto(p) {
    const hole = away.get(p); if (!hole) return;
    const bit = patch(hole, [...away].filter(([q]) => q !== p).map(([, o]) => o));
    await done(bit.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 300, fill: "forwards" }));
    if (away.get(p) === hole) { away.delete(p); openPhoto(); }
    bit.remove();
  }
  /** Comes back in its place, behind whatever stands in front of it. */
  async function comeBack(o) {
    if (o.g.some((q) => pieces.some((b) => b.id === q.on && b.away && !o.g.includes(b)))) return later(() => comeBack(o), 500); // what it stands on is out
    const ways = o.g.map((q) => {
      q.away = false; for (const d of q.shades) d.img.style.transition = "opacity .4s"; put(q, end + 9);
      return still ? null : done(q.img.animate([{ opacity: 0, transform: "scale(.86)" }, { opacity: 1, transform: "scale(1.03)", offset: 0.65 }, { opacity: 1, transform: "scale(1)" }], { duration: 480, easing: "ease-out" }));
    });
    await Promise.all(ways); await closePhoto(o.p);
  }
  async function dropBack(o) {
    await done(o.node.animate([{ transform: look(o) }, { transform: "none" }], { duration: 260, easing: "ease-out", fill: "forwards" }));
    if (!away.has(o.p)) return;
    for (const q of o.g) { q.away = false; for (const d of q.shades) d.img.style.transition = "opacity .2s"; put(q, end + 9); }
    o.node.remove(); await closePhoto(o.p);
  }
  async function intoBag(o) {
    const to = bag.getBoundingClientRect(), a = { x: o.x, y: o.y, s: o.s }, X = to.left + to.width / 2 - o.ox, Y = to.top + to.height / 2 - o.oy;
    const long = Math.hypot(X - a.x, Y - a.y), last = Math.min(a.s, 46 / Math.max(o.r.width, o.r.height)), arc = Math.min(90, long * 0.25); move(o);
    const path = Array.from({ length: 17 }, (_, n) => {
      const u = n / 16, near = smooth((u - 0.45) / 0.55); // keeps its size until it is close
      return { transform: `translate(${a.x + (X - a.x) * u}px, ${a.y + (Y - a.y) * u - Math.sin(Math.PI * u) * arc}px) scale(${a.s + (last - a.s) * near})`, opacity: u < 0.9 ? 1 : (1 - u) * 10 };
    });
    await done(o.node.animate(path, { duration: clamp(long * 0.9, 260, 750), easing: "cubic-bezier(.45,.05,.6,1)", fill: "forwards" }));
    o.node.remove(); hit();
    later(() => comeBack(o), 3500);
  }
  function later(act, ms) { const id = setTimeout(() => { waits.delete(id); act(); }, ms); waits.add(id); }
  function settleAll() {
    for (const id of waits) clearTimeout(id);
    waits.clear(); away.clear(); openPhoto(); root.querySelectorAll(".scene-fly").forEach((n) => n.remove());
    for (const p of pieces) { p.away = false; for (const d of p.shades) d.img.style.transition = ""; }
  }

  // ── Dragging to the bag: the mouse at once, a finger after holding still ──
  let grab = null, dragged = false;
  const nearBag = (x, y) => { const b = bag.getBoundingClientRect(); return Math.hypot(Math.max(b.left - x, 0, x - b.right), Math.max(b.top - y, 0, y - b.bottom)); };
  function take(x, y) {
    const o = grab.ghost = lift(grab.p); o.ox = x; o.oy = y; dragged = true; close(); move(o); stage.style.cursor = "grabbing";
  }
  stage.addEventListener("pointerdown", (e) => {
    dragged = false; if (!ready || e.button || grab) return;
    const i = under(e); if (i < 0) return;
    grab = { p: pieces[i], x: e.clientX, y: e.clientY, id: e.pointerId };
    if (e.pointerType === "mouse") stage.setPointerCapture(e.pointerId);
    else grab.hold = setTimeout(() => { if (grab && !grab.ghost) { stage.setPointerCapture(grab.id); take(grab.x, grab.y); } }, 350);
  });
  stage.addEventListener("pointermove", (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    const far = Math.hypot(e.clientX - grab.x, e.clientY - grab.y);
    if (!grab.ghost) { if (far < 7) return; if (grab.hold) { clearTimeout(grab.hold); grab = null; return; } take(grab.x, grab.y); }
    const o = grab.ghost; o.x = e.clientX - grab.x; o.y = e.clientY - grab.y;
    o.s = 1 - 0.7 * smooth(1 - nearBag(e.clientX, e.clientY) / 220); move(o);
  });
  const release = (e) => {
    if (!grab || e.pointerId !== grab.id) return;
    clearTimeout(grab.hold); const o = grab.ghost; grab = null; stage.style.cursor = "";
    if (!o) return;
    if (e.type === "pointerup" && nearBag(e.clientX, e.clientY) < 70 && count1(o.p)) intoBag(o); else dropBack(o);
  };
  stage.addEventListener("pointerup", release); stage.addEventListener("pointercancel", release);
  stage.addEventListener("touchmove", (e) => { if (grab?.ghost) e.preventDefault(); }, { passive: false });
  stage.addEventListener("contextmenu", (e) => { if (grab) e.preventDefault(); });

  // ── A piece's card and the bag ──
  const card = el("div", "scene-card"), panel = el("div", "scene-card is-bag"), bag = el("button", "scene-bag", { type: "button" }), rows = new Map();
  let opener = null;
  root.append(bag, list, card, panel);
  for (const d of [card, panel]) { d.setAttribute("role", "dialog"); d.tabIndex = -1; d.inert = true; }
  const show = (d) => { if (document.activeElement && !d.contains(document.activeElement)) opener = document.activeElement; const other = d === card ? panel : card; other.classList.remove("is-open"); other.inert = true; d.inert = false; d.classList.add("is-open"); d.focus({ preventScroll: true }); };
  function close() {
    const had = card.contains(document.activeElement) || panel.contains(document.activeElement);
    for (const d of [card, panel]) { d.classList.remove("is-open"); d.inert = true; }
    if (had) opener?.focus?.({ preventScroll: true }); point(-1);
  }
  root.addEventListener("keydown", (e) => { if (e.key === "Escape") close(); });
  const button = (label, main, act) => { const b = el("button", main ? "is-main" : "", { type: "button", textContent: label }); b.addEventListener("click", act); return b; };
  const count = () => { let n = 0; for (const r of rows.values()) n += r.n; return n; };
  const label = () => { bag.innerHTML = BAG; bag.append(String(count())); bag.setAttribute("aria-label", `${text.bag}: ${count()}`); };
  const hit = () => { label(); bag.classList.remove("is-hit"); void bag.offsetWidth; bag.classList.add("is-hit"); if (panel.classList.contains("is-open")) fillPanel(); };
  // Pieces of the same product (four equal chairs) share a row and its stock.
  const key = (p) => p.product.id ?? p.id;
  const gone = (p) => p.product.stock != null && (rows.get(key(p))?.n ?? 0) >= p.product.stock;

  function open(p) {
    const body = el("div", "scene-card-body"), acts = el("div", "scene-actions"), shot = el("img", "scene-card-picture", { src: url(p.file), alt: "" });
    body.append(el("h2", "", { textContent: p.product.name }));
    if (p.product.price != null) body.append(el("p", "scene-price", { textContent: money(p.product.price) }));
    if (p.product.description) body.append(el("p", "", { textContent: p.product.description }));
    const buy = button(gone(p) ? text.out : text.add, true, () => { close(); add(p); }); buy.disabled = gone(p); acts.append(buy);
    if (/^(https?:|\/|\.)/.test(p.product.url ?? "")) acts.append(el("a", "", { href: p.product.url, textContent: text.see }));
    acts.append(button(text.close, false, close));
    body.append(acts); card.replaceChildren(shot, body); card.setAttribute("aria-label", p.product.name);
    // Beside the piece, on the side with room.
    const b = seen(p.index), r = root.getBoundingClientRect(), s = stage.getBoundingClientRect(), wide = card.offsetWidth, tall = card.offsetHeight;
    const l = s.left - r.left + b.x0 * s.width, e = s.left - r.left + b.x1 * s.width, x = r.width - e > wide + 32 ? e + 16 : l > wide + 32 ? l - wide - 16 : r.width - wide - 16;
    const topMost = Math.max(12, 12 - r.top), y = clamp(s.top - r.top + ((b.y0 + b.y1) / 2) * s.height - tall / 2, topMost, Math.max(topMost, Math.min(s.height, innerHeight - r.top) - tall - 12));
    card.style.setProperty("--x", `${x}px`); card.style.setProperty("--y", `${y}px`); show(card);
  }
  /** Counts it. False when there are no more. */
  function count1(p) {
    const mine = root.dispatchEvent(new CustomEvent("scene:add", { bubbles: true, cancelable: true, detail: { id: p.id, name: p.name, product: p.product } }));
    if (!mine) return true;
    if (gone(p)) return false;
    rows.set(key(p), { p, n: (rows.get(key(p))?.n ?? 0) + 1 }); return true;
  }
  function add(p) {
    if (!count1(p)) return;
    // Under a moving piece there is nothing left to fly: it only counts.
    if (still || !ready || p.away) return hit();
    const o = lift(p); setTimeout(() => o.node.isConnected && intoBag(o), 180);
  }
  bag.addEventListener("click", () => { if (panel.classList.contains("is-open")) return close(); label(); fillPanel(); show(panel); });
  function fillPanel() {
    const body = el("div", "scene-card-body"), ul = el("ul", "scene-rows"), acts = el("div", "scene-actions"); let total = 0, priced = rows.size > 0;
    body.append(el("h2", "", { textContent: text.bag }));
    for (const [id, { p, n }] of rows) {
      const li = el("li"); if (p.product.price == null) priced = false; else total += p.product.price * n;
      li.append(el("img", "", { src: url(p.file), alt: "" }), el("span", "", { textContent: `${p.product.name}${n > 1 ? ` × ${n}` : ""}` }), button(text.remove, false, () => { rows.delete(id); label(); fillPanel(); }));
      ul.append(li);
    }
    body.append(rows.size ? ul : el("p", "", { textContent: text.empty }));
    if (priced) body.append(el("p", "scene-price", { textContent: `${text.total}: ${money(total)}` }));
    if (rows.size && scene.cart_url) acts.append(el("a", "is-main", { href: scene.cart_url, textContent: text.pay }));
    acts.append(button(text.close, false, close));
    body.append(acts); panel.replaceChildren(body); panel.setAttribute("aria-label", text.bag);
  }

  label();
  if (scene.title) document.title = scene.title;
  if (scene.locale) root.lang = scene.locale;
  // On a phone, the middle of the furniture first.
  const mid = pieces.length ? pieces.reduce((n, p) => n + p.x + p.w / 2, 0) / pieces.length / W : 0.5;
  view.scrollLeft = stage.clientWidth * mid - view.clientWidth / 2;
  if (still) finish(); else play();
  addEventListener("resize", () => ready && draw(end + 9));
  return { play, draw: (t) => { ready = false; draw(t); }, finish, end };
}

for (const root of document.querySelectorAll("[data-scene]")) {
  start(root).then((player) => { root.scene = player; }, (e) => { console.error("Scene:", e); root.append(el("p", "", { textContent: "The scene could not be loaded. Open the page through a web server, not as a file." })); });
}
