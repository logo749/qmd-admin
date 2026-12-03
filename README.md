# qmd-admin

Local management UI for [`@tobilu/qmd`](https://github.com/tobi/qmd) — the on-device
hybrid search engine for markdown. Phase 1 covers the daily management loop:
dashboard, collections & hierarchical contexts, and a serial task center for
indexing / embedding with live progress.

Single-user, loopback-only by design. **Do not expose it to a network without
adding your own auth**: collection update hooks execute shell commands.

## Stack

- Backend: Bun + Hono, wrapping the qmd SDK (`createStore`) — no CLI parsing.
- Frontend: React 19 + Vite, dark developer-tool theme, SSE task progress.
- Data: its own index under `./data/` (`index.sqlite` + `index.yml`), so it never
  touches your CLI's default index. Override with `QMD_ADMIN_DATA`.

## Run

```sh
bun install                 # root deps (qmd SDK, hono)
cd web && bun install       # frontend deps
bun run build:web           # build frontend into web/dist
cd .. && bun run start      # http://127.0.0.1:7717
```

Dev mode: `bun run dev` (backend watch) + `cd web && bun run dev` (Vite with
`/api` proxy).

Env: `QMD_ADMIN_PORT` (7717), `QMD_ADMIN_HOST` (127.0.0.1), `QMD_ADMIN_DATA` (./data).

Note: if your environment pins `NPM_CONFIG_REGISTRY` to a mirror that needs
auth, prefix installs with `NPM_CONFIG_REGISTRY=https://registry.npmjs.org`.

## Features (phase 1)

- **Dashboard** — document / pending-embedding / pending-metadata counts, vector
  index readiness, staleness; actionable todo list (missing contexts, unembedded
  docs); global context editor.
- **Collections** — add (with server-side directory browser), rename, delete;
  edit path / glob mask / ignore rules (YAML-only in the CLI), include-by-default
  toggle, per-collection update hooks; file tree with inline hierarchical
  context editing and document preview (context inheritance shown).
- **Task center** — update / embed runs serialized through one queue, live SSE
  progress + logs, cancellation via AbortSignal, force re-embed confirmation,
  regex/AST chunk strategy. External CLI embed runs are detected through qmd's
  per-index lock (`EmbedLockBusyError`) and reported as a friendly message.

Config changes follow qmd's semantics: path/mask/ignore edits need an index
update; embedding-model changes need a force re-embed (the UI warns).

## API sketch

`GET /api/status` · `GET/POST /api/collections` · `PATCH/DELETE
/api/collections/:name` · `POST /api/collections/:name/rename` ·
`GET /api/collections/:name/tree` · `PUT/DELETE /api/collections/:name/context` ·
`PUT /api/global-context` · `GET /api/doc?path=qmd://…` · `POST /api/search/lex` ·
`GET /api/tasks` · `POST /api/tasks/update|embed` · `POST /api/tasks/:id/cancel` ·
`GET /api/tasks/events` (SSE) · `GET /api/fs/browse?path=…`

## Roadmap

Phase 2: search debugger (BM25/vector/hybrid + explain traces), metadata
discovery & filter builder. Phase 3: model configuration (local/remote), trust
approvals, MCP daemon control.
