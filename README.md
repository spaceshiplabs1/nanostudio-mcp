# Nano Studio Pro — MCP server

Connect AI agents to [Nano Studio Pro](https://nanostudiopro.com), a personal
asset search engine. Every photo and video you make or upload is
detection-scanned, so an agent can find it again by the objects, colors,
textures and scenes inside it instead of hunting through folders. The same
server generates, restyles, cuts out, upscales and animates images, builds
sprite, sticker and icon sheets with frame coordinates, works in layers on a
Nano Banana 3 canvas, and makes 3D models, fonts, sounds and short films.

The server itself is hosted — there is nothing to build or run from this
repository. This repo carries the install manifests, pointers and skills.

- Full documentation: https://nanostudiopro.com/docs/mcp
- Server card: https://nanostudiopro.com/.well-known/mcp/server-card.json
- Official registry entry: `com.nanostudiopro/studiopro`
- Glama connector: https://glama.ai/mcp/connectors/com.nanostudiopro/studiopro

## Remote server (recommended)

Endpoint: `https://nanostudiopro.com/api/mcp` — Streamable HTTP with
OAuth 2.1 (dynamic client registration). OAuth-capable hosts open a browser
approval on first use; you choose the permissions and an optional daily
credit cap. No keys to copy.

**Claude Code**

```sh
claude mcp add --transport http --scope user nanostudio https://nanostudiopro.com/api/mcp
```

or install this repository as a plugin:

```sh
claude plugin install nanostudio --from-url https://github.com/spaceshiplabs1/nanostudio-mcp
```

**claude.ai / Claude Desktop** — Settings → Connectors → Add custom
connector, paste `https://nanostudiopro.com/api/mcp` as the server URL.

**Cursor** — [Add to Cursor](cursor://anysphere.cursor-deeplink/mcp/install?name=nanostudio&config=eyJ1cmwiOiJodHRwczovL25hbm9zdHVkaW9wcm8uY29tL2FwaS9tY3AifQ==)
(one-click), add `https://nanostudiopro.com/api/mcp` as a Streamable HTTP
server in MCP settings, or install this repository as a Cursor plugin (it
ships `.cursor-plugin/plugin.json` and `mcp.json`).

**Gemini CLI**

```sh
gemini extensions install https://github.com/spaceshiplabs1/nanostudio-mcp
```

**Any other MCP host** — connect to the URL above. Hosts without OAuth can
send a personal access token instead: create one at
[Settings → API Tokens](https://nanostudiopro.com/settings?tab=api-tokens)
and pass `Authorization: Bearer sk_sf_live_...`.

## Local stdio server

The `nsp` CLI bundles the same tools plus local-filesystem support
(save results to disk, upload local files):

```sh
curl -fsSL https://nanostudiopro.com/cli/nsp -o /usr/local/bin/nsp && chmod +x /usr/local/bin/nsp
claude mcp add --scope user nanostudio nsp mcp
```

Signed out? Fine — the first tool call starts a browser sign-in (device
flow) and hands the approval link to the agent. Approve, retry, done.

## Skills

Installed as a Claude Code plugin, this repository also brings a skill:

- [`room-scene`](skills/room-scene/SKILL.md) — one photo of a furnished room
  becomes a web page where each piece of furniture is its own layer: it comes
  in animated, lights up under the pointer, opens its product card and flies
  to the bag. Ask for it in your own words: "turn this room photo into an
  interactive scene". Cutting the pieces costs credits (it quotes first).

## What the tools do

37 tools. The library comes first: find, scan, bring in and organize what you
already have; then make and edit.

- `search` — detection-aware search across everything you have made or
  imported: text, color, similar-image, browse, with item bounding boxes.
  Search before regenerating.
- `get_detections` (free) / `scan_image` — what items, colors and regions
  are in any image.
- `add_image` / `add_video` — bring existing artwork, product shots and
  clips in; every import is scanned and becomes searchable.
  `check_backup` tells which local videos are already kept in original
  quality.
- `resolve_project`, `list_projects`, `list_generations`, `list_assets`,
  `get_asset`, `delete_asset` — projects and the library around them.
- `list_entities` / `save_entity` — the recurring cast: characters, props,
  places, outfits, with their reference pictures.
- `generate_image`, `restyle`, `expand_image`, `upscale_image`, `cutout` /
  `get_cutout` — create and edit pictures on Nano Banana 3 and four other
  image models.
- `canvas` — Nano Banana 3 in layers: 8K, wide and tall strips, real
  transparency, a picture split into up to 14 layers, depth and normal
  maps, vectors, paper toys.
- `sheet_options` / `generate_sheet` / `get_sheet_atlas` — sprite sheets,
  sticker packs, icon sets and animation cycles as one image, then the
  frame rectangles to cut them.
- `generate_video` — image-to-video on eight models, priced per second;
  quote with `dry_run` first.
- `storyboard` — plan, score, voice and render a short film, shared at a
  public link.
- `model3d` — 3D models from a picture, then rigged, animated or
  converted.
- `font` / `motion` — typefaces drawn by AI, and animated titles set in
  them.
- `sounds` — the sound library: music, effects, ambiences and voices.
- `share` — public links to a picture, a set or a 3D model.
- `whoami`, `get_pricing`, `list_tasks`, `get_task`, `cancel_task`,
  `retry_task` — account, prices and background jobs.

Anything that costs credits can be quoted first with `dry_run`.

The full tool table with parameters lives at
[nanostudiopro.com/docs/mcp](https://nanostudiopro.com/docs/mcp).

## Manifests in this repo

| File | Host |
| --- | --- |
| `server.json` | Official MCP Registry |
| `gemini-extension.json` | Gemini CLI extension |
| `.cursor-plugin/plugin.json` + `mcp.json` | Cursor plugin |
| `.claude-plugin/plugin.json` + `.mcp.json` | Claude Code plugin |
| `glama.json` | Glama connector metadata |
| `llms-install.md` | Setup steps for agents that install servers themselves (Cline) |

## Support

- Docs: https://nanostudiopro.com/docs
- Contact: https://nanostudiopro.com/contact · support@nanostudiopro.com
