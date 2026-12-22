# ARCHOS

**The workspace for architects.** A planning office runs its work in ARCHOS:
its projects, its processes and the whole organization. ARCHOS, the agent, is a
colleague in that office. It reads the project's documents, the office's own
files and the building model, and it takes part in the work from intake to the
last report. Every claim it makes points to a passage you can open.

## Quick start

```bash
task setup                              # 1. backend venv, UI, web and infra dependencies
.venv/bin/prek install --force          # 2. git hooks (separate from setup)
task verify                             # 3. the merge gate, the same tasks CI runs

cp deploy/.env.example deploy/.env      # 4. then set OPENROUTER_API_KEY and TAVILY_API_KEY in deploy/.env
docker compose -f deploy/compose/docker-compose.yaml --env-file deploy/.env up -d --build   # 5. start the stack
```

The building-law corpus starts empty. Put the OIB PDFs in `data/oib` (run
`git lfs pull` first), then upload them to the running backend:

```bash
ADMIN_TOKEN=... uv run python scripts/upload_oib_corpus.py data/oib
```

Auth needs the `WORKOS_*` values in `deploy/.env` (`deploy/.env.example`
lists every variable).
Without them, set `REQUIRE_AUTH=false` for a local run.

## Development

`task db:test:rls` is a separate required check when you touch the tenant
boundary. It needs PostgreSQL server binaries, so `task verify` does not run it.
