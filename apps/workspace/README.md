# The workspace: `apps/workspace`

The UI and the BFF, one Next.js app behind `server.js`. An office's projects, files, building model, tasks and
conversations live here; building law is one of the things the agent in it knows.

```bash
task local:up          # the whole app signed in, without WorkOS or Docker
task local:previews    # only `next dev`, for the /dev/* pages
```

`task --list-all | grep workspace:` lists the checks and tests. Specs import from `vitest`, which Bun provides; the
`vitest` package is not installed.
