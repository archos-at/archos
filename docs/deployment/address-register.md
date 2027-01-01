# Address register: importing the BEV Adressregister into a cell

The CronJob `address-register-refresh` keeps the register up to date: every
night at 03:30 UTC it reads which registers the released records name, asks the
publisher for each release newer than the active one, and imports the newest. A
register whose publisher keeps the newest release under one unchanging address
names it as `latestDownloadUrl`; it is asked first and read again only when the
publisher replaced the file since the last import. A new cell gets its first import the same way. A release that is truncated,
wrongly dated or unreadable fails the run and leaves the active release in
place; so does a year without a newer one. To run it now:

```bash
kubectl -n grid create job --from=cronjob/address-register-refresh address-register-refresh-now
kubectl -n grid logs -f job/address-register-refresh-now
```

`addressRegisterRefreshEnabled: "false"` in the stack turns it off. Import by
hand, as below, for a rollback or a release the guard refused.

## Before you import

```sql
SELECT v.payload ? 'addressRegister' AS names_register
FROM knowledge_ruleset_revisions v
JOIN knowledge_records r ON r.head_revision_id = v.revision_id
WHERE v.record_id = 'ruleset:at-setup-fact-definitions';
```

The runtime role reads no row without a tenant scope, so run it as the
cluster's superuser (`kubectl exec` into the CloudNativePG primary, `psql -d
app`). `false` means the record needs a new revision first: propose the
`fact_definitions` record of `configs/knowledge-packs/at-setup.json` in a
change request for AT, then review, approve and publish it
([`country-onboarding.md`](country-onboarding.md)). No row means
nothing is released and the build's copy, which names the register, is read.

## Running it

From `apps/workspace`, with the cell's database reachable (a port-forward to
the CloudNativePG service, or a shell in the cluster). The cell's own
`APP_DATABASE_URL` (secret `grid-secrets`) names the pooler,
`grid-pg-pooler-rw`; through a port-forward to `svc/grid-pg-rw`, keep its role,
database and `sslmode` and point host and port at the forward:

```bash
# 1. Dry run: parse the archive, count, write nothing.
bun run register:import -- --zip ./Adresse_Relationale_Tabellen_Stichtagsdaten_20251001.zip

#    at-bev 2025-10-01: 2516345 addresses, 0 rows skipped, 2092 municipalities.

# 2. Import it as a new release and make it the active one.
APP_DATABASE_URL=postgres://app_rw:…@…/app \
  bun run register:import -- --zip ./Adresse_Relationale_Tabellen_Stichtagsdaten_20251001.zip --apply
```

## Checking it

Then resolve a known address through the door (`knowledge-get` `view: site`)
or the route (`GET /api/sites/resolve?q=Herrengasse 16, 8010 Graz`): `status:
verified` with `municipality.code` `60101`. A `no_register` there with an
`active` release in the table is the missing `addressRegister` of
[Before you import](#before-you-import). The `site-resolution` flag must be on for the
organization (a rollout flag in WorkOS).

## Rolling back

Re-import the previous archive with `--apply --allow-older` (and
`--max-shrink` if it is smaller). An import that died leaves a `loading`
release no lookup reads; the next import removes it once it is a day old. The tables are dropped only by migration 0210's down.
