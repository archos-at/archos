# WorkOS Provisioning Runbook

## The catalog is the source of truth

```bash
cd apps/workspace
WORKOS_API_KEY=sk_… npm run provision:authz            # read-only drift check
WORKOS_API_KEY=sk_… npm run provision:authz -- --apply # reconcile
```

### Retiring a permission

An entry stays on the list. `retired-permissions.spec.ts` fails a slug that is
both retired and declared, which would be created and deleted on every deploy.
Roles and resource types are not retired this way: deleting one is still a
dashboard step, after checking that no membership holds the role.

**Resource types are the one manual step**: the Node SDK exposes no CRUD for
them, so create them in the dashboard. The script still catches a missing one —
a permission cannot be created against a resource type that does not exist, and
the failure names the type.

## The environment around the catalog

```bash
cd apps/workspace
WORKOS_API_KEY=sk_… npm run provision:workos-env            # read-only drift check
WORKOS_API_KEY=sk_… npm run provision:workos-env -- --apply # reconcile
```

## Provisioned state (Staging + Production — catalog applied 2026-07-30/31)

### 4. AuthKit / environment settings

- **JWT template** (AuthKit → Sessions → JWT template; set 2026-10-15 in
  Staging and Production). It adds three claims and keeps every default one
  (`org_id`, `role`, `roles`, `permissions`, `feature_flags`, checked with a
  preview against a real membership before saving):

  ```json
  {"name": "{{ user.first_name }} {{ user.last_name }}", "email": {{ user.email }}, "organization_name": {{ organization.name }}}
  ```

  The agent reads them off the verified token as the person's name, email and
  office in the system prompt (`agent_host.auth.jwt_validator`,
  `agent.turn.context.user_info_from_principal`); without the template
  the prompt has no name. A null `organization.name` drops its key, and an
  unknown name renders as an empty string, which the agent reads as no name.
  WorkOS has no public API for the template, so `provision:workos-env` cannot
  check it: it lists it as a manual step. A turn with no signed-in person (a
  scheduled task, a woken thread reply) has no token; it is named from the
  signed request-context envelope's `requester` instead, which the BFF resolves
  from WorkOS for the pinned session (`apps/workspace/bff/auth/person.ts`).
- **Sign-up: decided posture is INVITE-ONLY EVERYTHING** (platform owner
  decision, 2026-07-08). Two switches, one per layer:
  1. **WorkOS-native**: AuthKit → Authentication → *Allow sign-ups* **OFF**.
     Accounts are then created only via invitations (users-table widget) or
     verified-domain auto-join. ⚠️ Not yet applied — flip it in the
     dashboard (or via the management API `updateAuthkitSettings`,
     `allowSignUp: false`) for Staging, and again when Production is
     provisioned.
  2. **App-side**: `DISABLE_SELF_SERVE_ORGS=true` in the deploy
     environment — org creation becomes platform-team-only and
     onboarding shows the invite-only notice up front.

### 5. Audit Logs (native WorkOS product)

- **Manual escape hatch** (a fresh environment, or a key the cluster does not
  hold — from `apps/workspace`):

  ```bash
  WORKOS_API_KEY=sk_… npm run provision:audit-schemas            # read-only drift check
  WORKOS_API_KEY=sk_… npm run provision:audit-schemas -- --apply # reconcile
  ```

  Same convention as `provision:authz`: check is the default, exits non-zero on
  drift, and names every action whose schema is missing or different.

- **What it does not cover.** The decision is taken once, when the event is
  emitted, and WorkOS events cannot be changed afterwards. A viewer still reads
  the name in: events emitted before this release; events emitted while the
  folder was open (an upload or rename), after which the folder got its own list
  (`project.folder.access_changed` removes nothing); and the earlier events of a
  document moved into a restricted folder (a move emits no audit event). If such
  names must not be read, limit `org:audit:view` to people cleared for those
  folders. `nameWithheld` is
  registered on those actions (and `terms` on `document.quarantine_released`);
  the deploy's schema job reconciles them, and an
  environment reconciled by hand needs `npm run provision:audit-schemas -- --apply`
  before this release, or WorkOS rejects the event.

### 6. Feature Flags (native WorkOS product)

Also to delete: `revision-suggestions` itself (`flag_01M8NXR657VXCRMMVJT1DVAD0Q`,
ON for every organization in Staging and in Production on 2026-11-30). It gated
the vision notice of a new Fassung and the check of a new upload (ADR-0130),
whose code ADR-0218 deleted, so no build after that release reads it. Deleting
it earlier is safe too: an older build reads a deleted flag as off, which is
the state ADR-0218 wants.

Still to delete: the four old slugs of `agent-direct-edits`,
`agent-thread-replies`, `revision-suggestions` and `agent-requests`
(`revision-suggestions`' old slug is `piloti-notices`; the others are named in
their rows above). No code reads them since the release after 2026-W50 dropped
`legacy-feature-flags.ts`; delete them in both environments once that release
runs in Production, because an older build still reads them and a deleted flag
reads as off.

#### Flags are always enforced (since 2026-10)

**A registry flag absent from WorkOS is off for everybody.** The registry is
TypeScript and the flags are remote state, so `task verify` cannot see across
the gap. `task workspace:provision:flags` can: it lists the environment's flags
read-only, fails on any registry slug missing there, and reports (without
failing) flags no code reads. The weekly **WorkOS drift** workflow runs it
against Staging; Production has no key in CI, so run it there by hand with the
Production key. **Create the flag in both environments in the same change.**

##### Withdrawing a feature from here

One WorkOS toggle, per organization or for all, effective at the reader's next
sign-in (the claim rides the AuthKit JWT). No deploy. That is the point of
enforcing.

## Replay into a fresh environment

1. **Dashboard** (still manual — the SDK cannot create resource types): create
   the resource types from §0 — `project` (parent `organization`), then
   `folder` (parent `project`). Descriptions are capped at 150
   characters.
2. **Script**: `WORKOS_API_KEY=<key> npm run provision:workos-env -- --apply`
   from `apps/workspace` creates organization **GRID Platform** with external id
   `grid-platform` (the app resolves it by external id, so the name may differ
   but the external id may not). Was dashboard-only before.
3. **Script**: `WORKOS_API_KEY=<key> npm run provision:authz -- --apply`.
   This creates every permission from §1/§1a/§1b/§2 and every role from §2a,
   including the two platform-org roles, and is idempotent. Nothing to do if
   the environment is the one a stack deploys against: the
   `grid-app-authz-catalog` Job runs it on the next rollout.
4. **Script**: re-run both without `--apply` and confirm
   "WorkOS matches the catalog." / "WorkOS matches the desired environment."
5. **Script**: re-run `provision:workos-env --apply` with
   `PLATFORM_OWNER_EMAIL=<owner email>` set — it seats the user in GRID
   Platform (the account itself must already exist; the script reports a
   missing one as MANUAL) and assigns `org-platform-owner`. The membership +
   role pair used to be a dashboard/API action.
6. **Script**: re-run `provision:workos-env --apply` with
   `WORKOS_DESIRED_REDIRECT_URIS` / `WORKOS_DESIRED_CORS_ORIGINS` set to add
   the production web origins, and `WORKOS_CONNECT_APP_NAME` /
   `WORKOS_CONNECT_REDIRECT_URIS` set to create the observability Connect
   application. On first creation the script prints the client id and client
   secret ONCE — store them immediately (`pulumi config set --secret …`, see
   the Pulumi stack-file header); the Scopes permission assignment stays a
   dashboard step.
7. Audit Log schemas (§5): nothing to do if the environment is the one the
   cluster deploys against — the `grid-app-audit-schemas` Job reconciles them
   on the next rollout. Otherwise run it by hand:
   `WORKOS_API_KEY=<prod key> npm run provision:audit-schemas -- --apply`
   (from `apps/workspace`), then re-run without `--apply` to confirm it reports
   "WorkOS matches the audit registry."
8. Feature flags (§6): CREATION stays a dashboard step —
   `provision:workos-env` lists every registry flag missing from WorkOS as
   MANUAL rather than attempting it. Create them, target the intended orgs
   (`WORKOS_FLAG_TARGETS_JSON` + `--apply` reconciles targeting, ADDITIVELY).
   `task workspace:provision:flags` then confirms every registry slug exists.
9. BYOK (ADR-0022): WorkOS Vault needs no per-environment setup — objects
   are created lazily under each org's key context. Enterprise tenants
   wanting customer-managed KEKs (Vault BYOK: AWS KMS / Azure Key Vault /
   GCP KMS) enable it per organization with WorkOS support; no the agent change
   is required.

Still manual in every environment, summarized by every `provision:workos-env`
run: resource types, AuthKit's *Allow sign-ups* toggle, the
`multipleRolesEnabled` role setting, flag creation, and Vault CMK via support.

Bootstrap alternative: set `PLATFORM_OWNER_EMAILS=<owner email>` until
steps 3–5 are done, then clear it.

## Rolling out folder roles (ADR-0097)

1. **Dashboard, once**: create the `folder` resource type, parent `project` (§0).
   Staging and Production have it (Production since 2026-10-10). Neither the SDK nor the public API
   can create a resource type, so this is the one step no deploy can take.
   Without it the catalog Job fails on the folder permissions and roles, the
   stack update reports it, and the carry-over does not run.
2. **Deploy.** In order, with nothing to run by hand:
   - `grid-app-authz-catalog` creates `folder:read`, `folder:write`,
     `folder-reader` and `folder-editor` (`provision:authz --apply`).
   - `grid-app-migrate` applies migration `0128`.
   - The frontend that reads folder roles rolls out. From here until the
     carry-over has run, a folder whose list named roles is readable only by
     organization admins and, when everyone reads it, by every project member:
     narrower than before, never wider.
   - The role grants were carried over (`migrate:folder-grants --apply`) by the
     Job `grid-app-folder-grants`, which waited on the frontend rollout, the
     migrations and the catalog Job. Both Kubernetes stacks ran it on every
     deploy from 2026-10 until 2026-12, when it was removed: every run after the
     first was a no-op (deploy-resources-2026-12). Migration
     `0273` then dropped `project_folder_grants`, and the script went with it.
     An environment that still holds role lists from before `0128` runs the
     script by hand from a checkout before 2026-12, below, before it upgrades.

By hand, from `apps/workspace` of a checkout before 2026-12:

```bash
WORKOS_API_KEY=sk_… APP_MIGRATION_DATABASE_URL=postgres://… \
  bun run migrate:folder-grants             # the plan, changes nothing
WORKOS_API_KEY=sk_… APP_MIGRATION_DATABASE_URL=postgres://… \
  bun run migrate:folder-grants -- --apply  # register the folders, assign the roles
```

A folder a failed run registered but did not finish is finished with
`-- --apply --finish=<folder id>`.
