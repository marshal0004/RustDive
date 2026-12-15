# Use Open Skydive from other agents (MCP)

Open Skydive ships a zero-dependency stdio [Model Context Protocol](https://modelcontextprotocol.io/) server (`desktop/mcp.mjs`) so coding agents such as **Claude Code**, **Codex** and **Cursor** can observe the screen, locate any UI element or icon via **Valen-Decision** (free API, no key required), ask structured screen questions, draw live annotations, and trigger desktop actions through Open Skydive's approval gate.

## Quick setup (standalone, zero API key)

Run the MCP server directly with Node.js 22.12+. Screen capture, local OCR, and **Valen-Decision** `bbox` / `predicate` / `choice` / `score` calls work out of the box without any API key.

### Claude Code

```sh
claude mcp add open-skydive -- node /path/to/open-skydive/desktop/mcp.mjs
```

### Codex (`~/.codex/config.toml`)

```toml
[mcp_servers.open-skydive]
command = "node"
args = ["/path/to/open-skydive/desktop/mcp.mjs"]
```

### Cursor (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "open-skydive": {
      "command": "node",
      "args": ["/path/to/open-skydive/desktop/mcp.mjs"]
    }
  }
}
```

## Tools

| Tool | What it does |
| --- | --- |
| `skydive_observe` | Captures the primary display (or reads `image_path` / `image_url`), returns an MCP image block and optional local Tesseract OCR labels (`include_ocr: true`). |
| `skydive_locate` | Locates any UI element, icon or button by description via **Valen-Decision** `bbox` and returns normalized `0..1000` coordinates `(x, y, width, height)` plus confidence. Set `annotate: true` to circle it on screen when connected to the desktop bridge. |
| `skydive_decide` | Asks 1–8 typed questions (`predicate`, `choice`, `score`, `bbox`) about the current screen in a single forward pass via **Valen-Decision**. |
| `skydive_annotate` | Draws click-through visual overlays (`mark`, `arrow`, `draw`, `clear`) without clicking. Dry-run when standalone; live on screen when connected to the desktop bridge. |
| `skydive_act` | Validates desktop actions (`click`, `doubleClick`, `rightClick`, `move`, `drag`, `scroll`, `type`, `key`, `wait`) or natural English/Chinese local commands (`command`). Runs in **dry-run** by default; set `live: true` with an active desktop bridge to execute through Open Skydive's approval gate and pointer takeover monitor. |
| `skydive_stop` | Stops any active desktop task, cancels pending approvals and clears overlays via the desktop bridge. |

## Live desktop bridge (annotations & approved control)

To let MCP draw live annotations or execute actions through the running Open Skydive desktop app (keeping Guide-only mode, click approval, pointer takeover and double-`Esc` exit intact), start the desktop app with a loopback port and random Bearer token:

```sh
export SKYDIVE_MCP_PORT=8766
export SKYDIVE_MCP_TOKEN="$(openssl rand -hex 32)"
npm start
```

Pass the same two environment variables (`SKYDIVE_MCP_PORT` and `SKYDIVE_MCP_TOKEN`) to the MCP server process. The bridge binds strictly to `127.0.0.1` and requires `Authorization: Bearer <token>` on every request.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `VALEN_API_URL` | `https://api.valen-team.workers.dev` | Valen-Decision base URL (free API, keyed API, or local ONNX / GGUF / vLLM / SGLang server). |
| `VALEN_MODEL` | `valen-2b` | Default Valen-Decision model ID (`valen-0.8b`, `valen-2b`, `valen-4b`, or local model). |
| `VALEN_API_KEY` | *(none)* | Optional Bearer token when using a keyed Valen endpoint. |
| `SKYDIVE_OCR_LANG` | `eng` | Default Tesseract language code (e.g. `eng+chi_sim`). |
| `SKYDIVE_MCP_PORT` | *(disabled)* | Loopback port for the Open Skydive desktop bridge (`127.0.0.1`). |
| `SKYDIVE_MCP_TOKEN` | *(disabled)* | Shared Bearer secret for the desktop bridge. |
