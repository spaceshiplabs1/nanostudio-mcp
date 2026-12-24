// Plays a scene.json made by scripts/prepare.mjs: the room fills up piece by
// piece, then each piece can be pointed at, opened and added to the bag.
// No dependencies. Everything about a room is in scene.json; nothing here is.
//
// To use your own cart, listen on the .scene element:
//   el.addEventListener("scene:add", (e) => { e.preventDefault(); myCart.add(e.detail) })
// e.detail is the piece: { id, name, product }. preventDefault() keeps the
// built-in bag out of it; the piece still flies.

const TEXT = {
  en: { add: "Add to bag", see: "View product", close: "Close", bag: "Bag", empty: "Your bag is empty.", remove: "Remove", total: "Total", pay: "Checkout", pieces: "In this room" },
  es: { add: "Agregar al carrito", see: "Ver producto", close: "Cerrar", bag: "Carrito", empty: "Tu carrito está vacío.", remove: "Quitar", total: "Total", pay: "Pagar", pieces: "En este cuarto" },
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

  const [room, photo, ...images] = await Promise.all([scene.background, scene.photo, ...scene.pieces.flatMap((p) => [p.file, p.shadow?.file])].map((f) => (f ? picture(url(f)) : null)));
  room.className = "scene-full"; photo.className = "scene-full scene-photo"; photo.alt = scene.title || "";
  const place = (i, b) => Object.assign(i.style, { left: `${(b.x / W) * 100}%`, top: `${(b.y / H) * 100}%`, width: `${(b.w / W) * 100}%`, height: `${(b.h / H) * 100}%` });
  const pieces = scene.pieces.map((p, index) => ({ ...p, index, img: images[index * 2], shade: images[index * 2 + 1] }));
  stage.append(room);
  for (const p of pieces) if (p.shade) { p.shade.className = "scene-shadow"; place(p.shade, p.shadow); stage.append(p.shade); }
  for (const p of pieces) { place(p.img, p); p.img.style.transformOrigin = p.enter === "hang" ? "50% 0" : "50% 100%"; stage.append(p.img); }
  // The photo itself comes in once every piece is in place: the room ends
  // exactly as it was taken, with whatever small thing was never cut out.
  const dim = el("div", "scene-dim"), light = el("canvas", "scene-full scene-light"), tag = el("div", "scene-tag");
  stage.append(photo, dim, light, tag);

  // ── The entrance ──
  const landed = Math.max(0, ...pieces.map((p) => p.at + (LONG[p.enter] ?? 0.4))) + 0.45, end = landed + 0.35;
  function draw(t) {
    const k = stage.clientWidth / W;
    for (const p of pieces) {
      const o = pose(p, t, W, H);
      p.img.style.visibility = o.out ? "hidden" : "";
      p.img.style.transform = `translate(${o.x * k}px, ${o.y * k}px) rotate(${o.turn}deg) scale(${o.scale})`;
      if (!p.shade) continue;
      // A shadow goes with its piece; one coming through the air meets it on the floor.
      const air = p.enter === "drop";
      p.shade.style.opacity = o.out ? 0 : air ? clamp(1 - o.up / (H * 0.28)) ** 1.5 : clamp(1 - Math.abs(o.y) / (H * 0.33));
      p.shade.style.transform = air ? "" : `translate(${o.x * k}px, ${o.y * k}px)`;
    }
    photo.style.opacity = smooth((t - landed) / 0.35);
  }
  let ready = false;
  const finish = () => { draw(end + 9); ready = true; root.dispatchEvent(new CustomEvent("scene:ready", { bubbles: true })); };
  function play() {
    ready = false; const from = performance.now();
    const step = (now) => { const t = (now - from) / 1000; if (t >= end) return finish(); draw(t); requestAnimationFrame(step); };
    draw(0); requestAnimationFrame(step);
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
  let on = -1;
  function point(i) {
    if (i === on) return;
    on = i; stage.classList.toggle("is-on", i >= 0);
    if (i < 0) return;
    // Only what shows of it: the photo's own pixels, through its outline.
    const p = pieces[i], m = ink.createImageData(w, h);
    let x0 = w, x1 = 0, y0 = h;
    for (let q = 0; q < over.length; q++) if (over[q] === i) { m.data[q * 4 + 3] = 255; const x = q % w, y = (q / w) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; }
    ink.putImageData(m, 0, 0);
    const g = light.getContext("2d");
    g.globalCompositeOperation = "copy"; g.drawImage(work, 0, 0);
    g.globalCompositeOperation = "source-in"; g.drawImage(photo, 0, 0, w, h);
    tag.replaceChildren(p.product.name, ...(p.product.price != null ? [el("small", "", { textContent: money(p.product.price) })] : []));
    const half = (tag.offsetWidth / 2 + 8) / stage.clientWidth;
    tag.style.left = `${clamp((x0 + x1) / 2 / w, half, 1 - half) * 100}%`;
    tag.style.top = `max(48px, calc(${(y0 / h) * 100}% - 10px))`;
  }
  const under = (e) => { const r = stage.getBoundingClientRect(), x = ((e.clientX - r.left) / r.width) * w | 0, y = ((e.clientY - r.top) / r.height) * h | 0; return x >= 0 && y >= 0 && x < w && y < h ? over[y * w + x] : -1; };
  stage.addEventListener("pointermove", (e) => ready && e.pointerType === "mouse" && point(under(e)));
  stage.addEventListener("pointerleave", () => point(-1));
  stage.addEventListener("click", (e) => { if (!ready) return; const i = under(e); point(i); if (i >= 0) open(pieces[i]); });

  // ── The same pieces as a list ──
  const list = el("ul", "scene-list"); list.setAttribute("aria-label", text.pieces);
  for (const p of pieces) {
    const li = el("li"), b = el("button", "", { type: "button", textContent: p.product.name });
    b.addEventListener("focus", () => ready && point(p.index));
    b.addEventListener("blur", () => point(-1));
    b.addEventListener("click", () => open(p));
    li.append(b); list.append(li);
  }

  // ── A piece's card, the bag, and the flight between them ──
  const card = el("dialog"), panel = el("dialog"), bag = el("button", "scene-bag", { type: "button" }), rows = new Map();
  root.append(bag, list, card, panel);
  for (const d of [card, panel]) d.addEventListener("click", (e) => { if (e.target === d) d.close(); });
  card.addEventListener("close", () => point(-1));
  const button = (label, main, act) => { const b = el("button", main ? "is-main" : "", { type: "button", textContent: label }); b.addEventListener("click", act); return b; };
  const count = () => { let n = 0; for (const r of rows.values()) n += r.n; return n; };
  const label = () => { bag.innerHTML = BAG; bag.append(String(count())); bag.setAttribute("aria-label", `${text.bag}: ${count()}`); };

  function open(p) {
    const body = el("div", "scene-card-body"), acts = el("div", "scene-actions"), shot = el("img", "scene-card-picture", { src: url(p.file), alt: "" });
    body.append(el("h2", "", { textContent: p.product.name }));
    if (p.product.price != null) body.append(el("p", "scene-price", { textContent: money(p.product.price) }));
    if (p.product.description) body.append(el("p", "", { textContent: p.product.description }));
    acts.append(button(text.add, true, () => { const at = shot.getBoundingClientRect(); card.close(); add(p, at); }));
    if (/^(https?:|\/|\.)/.test(p.product.url ?? "")) acts.append(el("a", "", { href: p.product.url, textContent: text.see }));
    acts.append(button(text.close, false, () => card.close()));
    body.append(acts); card.replaceChildren(shot, body); card.setAttribute("aria-label", p.product.name); card.showModal();
  }
  async function add(p, at) {
    const mine = root.dispatchEvent(new CustomEvent("scene:add", { bubbles: true, cancelable: true, detail: { id: p.id, name: p.name, product: p.product } }));
    // In the bag at once: the flight is only for show.
    if (mine) rows.set(p.id, { p, n: (rows.get(p.id)?.n ?? 0) + 1 });
    if (!still) await fly(p, at);
    label(); bag.classList.remove("is-hit"); void bag.offsetWidth; bag.classList.add("is-hit");
  }
  async function fly(p, at) {
    const to = bag.getBoundingClientRect(), i = el("img", "scene-fly", { src: url(p.file), alt: "" });
    Object.assign(i.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px` });
    root.append(i);
    const x = to.left + to.width / 2 - at.left - at.width / 2, y = to.top + to.height / 2 - at.top - at.height / 2;
    const path = Array.from({ length: 13 }, (_, n) => { const u = n / 12, s = 1 - 0.9 * u ** 1.4; return { transform: `translate(${x * u}px, ${y * u - Math.sin(Math.PI * u) * 90}px) rotate(${14 * Math.sin(Math.PI * u)}deg) scale(${s})`, opacity: u < 0.85 ? 1 : (1 - u) / 0.15 }; });
    await i.animate(path, { duration: 650, easing: "cubic-bezier(.45,.05,.6,1)" }).finished.catch(() => {});
    i.remove();
  }
  bag.addEventListener("click", () => { label(); fillPanel(); panel.showModal(); });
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
    acts.append(button(text.close, false, () => panel.close()));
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
