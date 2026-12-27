# ARCHOS

**The workspace for architects.** A planning office runs its work in ARCHOS:
its projects, its processes and the whole organization. ARCHOS, the agent, is a
colleague in that office. It reads the project's documents, the office's own
files and the building model, and it takes part in the work from intake to the
last report. Every claim it makes points to a passage you can open.

## Quick start

```bash
task setup                              # 1. every dependency, the agent skills and the git hooks
task local:up                           # 2. the whole app; open the address it prints and pick a person
task local:sample                       # 3. a project with plans, a model, a chat and open work to look at
task local:check                        # 4. prove it: sign-in, files, every page with flags off and on, an answer
task verify                             # 5. the merge gate; CI adds browser, package and security suites
```

`task local:up` needs PostgreSQL 16 server binaries and Redis, no Docker and no
account. The agent answers with a fixed text; `LOCAL_STACK_LLM=provider` and
`OPENROUTER_API_KEY` give it a real model.

The containers a deploy runs, on this machine:

```bash
cp deploy/.env.example deploy/.env      # then set OPENROUTER_API_KEY and TAVILY_API_KEY in deploy/.env
docker compose -f deploy/compose/docker-compose.yaml --env-file deploy/.env up -d --build
```

The building-law corpus starts empty. Put the OIB PDFs in `data/oib`, then upload them to the running backend:

```bash
ADMIN_TOKEN=... INTERNAL_API_TOKEN=... uv run python scripts/reference-data/upload_oib_corpus.py data/oib
```

There, auth needs the `WORKOS_*` values in `deploy/.env` (`deploy/.env.example`
lists the common variables).
Without them, set `REQUIRE_AUTH=false` for a local run.

## Development

`task db:test:rls` is a separate required check when you touch the tenant
boundary. It needs PostgreSQL server binaries, so `task verify` does not run it.
