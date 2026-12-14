# Installing the Nano Studio Pro MCP server (for AI agents)

There is nothing to clone, build or run: the server is hosted. Setup is one
entry in the MCP settings file and one token from the user.

## Steps

1. Ask the user for a Nano Studio Pro personal access token. They create one at
   https://nanostudiopro.com/settings?tab=api-tokens (it starts with
   `sk_sf_live_`). An account is needed; new accounts start with a 7-day trial.
   They can give the token a daily credit cap there.
2. Add this server to the MCP settings (for Cline: `cline_mcp_settings.json`),
   putting the token in the header:

```json
{
  "mcpServers": {
    "nanostudio": {
      "type": "streamableHttp",
      "url": "https://nanostudiopro.com/api/mcp",
      "headers": {
        "Authorization": "Bearer sk_sf_live_..."
      }
    }
  }
}
```

3. Check it works by calling the `whoami` tool: it answers the user's plan,
   credits and the server version. It costs nothing.

## Hosts that sign in with OAuth

A host that supports MCP OAuth 2.1 can leave the header out and use only the
URL: the first connection opens a browser page where the user approves access
(discovery at `https://nanostudiopro.com/.well-known/oauth-protected-resource`,
dynamic client registration, PKCE S256).

## Hosts that only run local commands

```json
{
  "mcpServers": {
    "nanostudio": {
      "command": "npx",
      "args": ["-y", "mcp-remote", "https://nanostudiopro.com/api/mcp"]
    }
  }
}
```

## Before spending

Tools that make something (`generate_image`, `generate_video`, `canvas` runs,
`model3d`, `font`, sounds) cost credits. Quote them first with `dry_run: true`
and get the user's OK. Search their library with `search` before generating
something new.
