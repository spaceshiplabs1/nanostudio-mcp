---
name: room-scene
description: Turn one photo of a furnished room into a web page where every piece of furniture is its own layer - it comes in animated, lights up under the pointer, opens its product card and flies to the bag. Use when someone has a room, set or shop-window photo and wants an interactive or animated scene, a shoppable photo, or its furniture separated into layers with positions and shadows. Needs the Nano Studio Pro MCP server.
---

# A room photo into a scene

One photo in, one folder out: `index.html`, `scene.css`, `scene.js`, `scene.json` and `img/`. Plain files, no framework.

`canvas` (Nano Studio Pro) cuts the pieces. `scripts/prepare.mjs` checks them and makes the shadows. `template/` plays the scene. Do not cut, inpaint or draw anything by hand.

## 1. Look, and agree on the list

Look at the photo yourself. `get_detections` (free) helps to not miss anything. Write the list of pieces **from back to front**, each with a name that says which one it is: "chair at the left end of the table", never "chair" twice. Name them in the person's language if the names will be shown.

Sort each piece:

- **Run 1**: everything of which a fair part shows, even if other things cover the rest. Up to 13 pieces. Hidden parts come back completed.
- **Run 2**: a piece almost hidden behind one **like it** (a chair behind an identical chair). In the same run it comes back as a copy of the one in front. Leave it out of run 1's names, so it stays in the background, and take it out of that background in run 2. More than 13 pieces: put the small things on top (lamps, cups, fruit) in run 1 and the furniture in run 2.
- **Leave in the photo**: what nobody will click. It costs nothing and still shows at the end.

Two runs are normal; three is the most. Each run draws the background again, and it drifts a little every time.

Tell the person the list and the price, and wait for their OK. The price is one picture per piece plus one background per run: ask for it with `dry_run: true`.

## 2. Cut

1. `canvas create` with `picture_id`: the photo's id in the library (`add_image` first if it is not there; do not upload it twice).
2. `canvas run`, `tool: "layers"`, `layer_id`, `size: "2K"`, `objects`: the names, back to front. Pieces come whole, in place and under those names. It takes two to seven minutes.
   **If the call fails or the connection drops, `canvas get` before anything else**: the run may have finished and been charged. Never run it again without looking.
3. Run 2, if there is one: the same on the background layer that run 1 left.
4. `canvas pieces`: with the local server, `save_to` a folder and you have `background.png`, one PNG a piece and `pieces.json`. With the hosted server, save its answer as `pieces.json`, download each `file` from `https://nanostudiopro.com/api` + `file` with the person's API token as `Authorization: Bearer`, and set each `file` (the background's too) to the name you saved it under.

## 3. Check and prepare

```sh
cd scripts && npm install      # once: sharp
node prepare.mjs <pieces folder> <original photo> <site folder>
```

It prints a report and writes `check.jpg`. **Look at `check.jpg` every time**: the photo (in red, what is in no piece), the scene put back together, the empty room, the shadows. The put-together scene should look like the photo.

| It says | Do |
|---|---|
| `repeated` | The piece is a copy of another and was left out. Retry it (below) |
| `moved`, `changed` | Compare it with the photo. Retry only if you can see it |
| `hidden` | The order is wrong: fix it in `pieces.json` and run again |
| only N% shows | Nothing to fix if it looks right. Say it was partly imagined |
| Not in any piece | Something small nobody asked for: fine. A piece from the list: retry it |

**One retry a piece, and ask first: it costs credits.** `canvas run edit` on the original photo: "Remove <what covers it>. Complete <the piece> where it was covered. Change nothing else." Then `segment` that piece from the result. Download that layer's `image_url` into the pieces folder and add `{ "name": "...", "full": "file.png" }` to `pieces` in `pieces.json`, at its place from back to front. If it fails again, tell the person and leave it in the photo.

## 4. The page

Copy `template/*` into the site folder. **Do not read `scene.js` whole**: everything about a room is in `scene.json`, which `prepare.mjs` wrote and which keeps your edits when it runs again.

- `title`, `locale` ("es-MX"), `currency`, `cart_url` (checkout link, or null). `text` changes any label.
- Each piece's `product`: `name`, `price` (a number or null), `url`, `description`. **Never make up a price, a link or a product fact**: null shows nothing. Ask for them.
- `enter`: `hang` (from a cord), `drop`, `left`, `right`, `front`. `at`: the second it starts. The script's guess is usually right. Big things first, what stands on them last, all in under four seconds.
- Colors and font: the variables at the top of `scene.css`.
- The person's own cart: listen for `scene:add` (explained at the top of `scene.js`).

In an existing site, put `<div class="scene" data-scene="/path/scene.json"></div>` in the page with `scene.css` and `scene.js`, and drop the template's `body` rule.

## 5. Try it

It needs a web server (`npx serve <site folder>`), not a double click. Look at the entrance, point at a piece half hidden behind another, open a card, add it to the bag, and do it again at phone width. In the console, `document.querySelector(".scene").scene.draw(1.2)` freezes the entrance at a second.

Then tell the person what was partly imagined by the AI, what stayed in the photo, and what it cost.
