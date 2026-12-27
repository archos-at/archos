# The website's CMS

Payload 3, self-hosted, in its own Next.js app (ADR-0155):
where the team writes, reviews and publishes the website's blog posts and drafts
their LinkedIn posts. The website reads published posts from it on request
(`apps/website/src/lib/cms.ts`), so publishing needs no build and no deploy.

## Locally

```bash
task cms:dev           # the CMS on http://localhost:3100 against a throwaway Postgres, gone when you stop it
task cms:up            # or the Compose profile `cms`, which keeps its data (deploy/compose)
DATABASE_URL=… PAYLOAD_SECRET=… task cms:import -- apply   # MDX posts changed since; a new CMS takes them over by itself
cd apps/website && CMS_URL=http://localhost:3100 CMS_API_KEY=local-website-key CMS_PUBLIC_URL=http://localhost:3100 bun run dev
```

Admin panel: http://localhost:3100/admin, `admin@example.com` / `local-admin-password`.

## Changing the model

Change the collection, then write its migration against a throwaway database and
commit both:

```bash
bash scripts/test-db.sh -- npx --no-install payload migrate:create <what-changed>
bun run generate   # the types, the admin panel's import map and the posts a new CMS starts with
```

**Upgrade.** Every `payload` and `@payloadcms/*` package moves to the same version
in one change (Dependabot groups them); `task cms:verify` and a look at Payload's
release notes for migrations.

## Social posts

Not running anywhere yet: the hand-off needs a Buffer account with the LinkedIn page
connected, its API key, and a schedule (ADR-0155, "What the owner has to decide").
