#
# Licensed under the Apache License, Version 2.0 (the "License");
# you may not use this file except in compliance with the License.
# You may obtain a copy of the License at
#
# http://www.apache.org/licenses/LICENSE-2.0
#
# Unless required by applicable law or agreed to in writing, software
# distributed under the License is distributed on an "AS IS" BASIS,
# WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
# See the License for the specific language governing permissions and
# limitations under the License.

# =============================================================================
# Workspace UI - Production Dockerfile
# =============================================================================
#
# Multi-stage build for the Next.js frontend application.
# Public Debian-based Node base (node:22-slim) — no NVIDIA NGC credentials
# needed. Debian (glibc), not Alpine (musl), to avoid native-module surprises.
#
# -----------------------------------------------------------------------------
# BUILD
# -----------------------------------------------------------------------------
#
#   docker build -f deploy/Dockerfile -t frontend:latest .
#
# -----------------------------------------------------------------------------
# RUN
# -----------------------------------------------------------------------------
#
# With WorkOS AuthKit authentication:
#
#   docker run -p 3000:3000 \
#     -e BACKEND_URL=http://backend:8000 \
#     -e BACKEND_CHAT_URL=http://backend-chat:8000 \
#     -e REQUIRE_AUTH=true \
#     -e WORKOS_CLIENT_ID=client_xxx \
#     -e WORKOS_API_KEY=sk_test_xxx \
#     -e WORKOS_REDIRECT_URI=https://your-domain.com/api/auth/callback \
#     -e WORKOS_COOKIE_PASSWORD=$(openssl rand -hex 32) \
#     frontend:latest
#
# Without authentication (development/testing):
#
#   docker run -p 3000:3000 \
#     -e BACKEND_URL=http://backend:8000 \
#     -e BACKEND_CHAT_URL=http://backend-chat:8000 \
#     -e REQUIRE_AUTH=false \
#     frontend:latest
#
# -----------------------------------------------------------------------------
# ENVIRONMENT VARIABLES (all runtime - no rebuild needed)
# -----------------------------------------------------------------------------
#
# Backend:
#   BACKEND_URL                     - Backend api role URL: every HTTP call (default: http://localhost:8000)
#   BACKEND_CHAT_URL                - Backend chat role URL for the WebSocket (required, no default)
#
# Authentication:
#   REQUIRE_AUTH                    - Set to 'true' to require WorkOS AuthKit login (default: false)
#
# WorkOS AuthKit (required if REQUIRE_AUTH=true):
#   WORKOS_CLIENT_ID                - WorkOS client ID
#   WORKOS_API_KEY                  - WorkOS API key
#   WORKOS_REDIRECT_URI             - AuthKit callback URL (default: http://localhost:3000/api/auth/callback)
#   WORKOS_COOKIE_PASSWORD          - 32-byte random string used to encrypt the AuthKit session cookie
#
# =============================================================================

# =============================================================================
# Stage 1: Base with Node.js
# =============================================================================
# node:22-slim already ships Node 22 on Debian bookworm; we only add curl for
# the container HEALTHCHECK (ca-certificates is already present in the image).
FROM node:22-slim AS base

RUN apt-get update && apt-get install -y --no-install-recommends \
    curl \
    ca-certificates \
    && rm -rf /var/lib/apt/lists/*

# Bun is the toolchain; Node stays the runtime (ADR-0103). Copied from
# the official image rather than installed, so the layer is deterministic and
# needs no network step.
#
# Do NOT switch the base to an `oven/bun` image and do NOT invoke bun with
# `--bun`: Turbopack evaluates the Tailwind PostCSS loader in a spawned REAL
# `node` process. A bun-only image has no `node` at all, and `--bun` exports
# NODE_OPTIONS=--bun which that child then rejects. Either way `next build`
# dies with a TurbopackInternalError.
#
# Tag choice: `-slim` (Debian bookworm, glibc — matches this node base), not
# `-debian`. Bun does not publish a `-debian` alias for every release (1.3.11
# has none), so that suffix breaks the build on an ordinary version bump.
# The version is the one `.github/actions/setup-bun` pins;
# `tests/test_bun_version_pin.py` fails when they differ.
COPY --from=oven/bun:1.5.0-slim /usr/local/bin/bun /usr/local/bin/bun

# =============================================================================
# package.json without its scripts, for the two installs below. BuildKit keys a
# COPY by content, so editing a script leaves both node_modules layers cached.
# =============================================================================
FROM base AS manifest

WORKDIR /manifest

COPY package.json /tmp/package.json
RUN node -e "const { scripts, ...rest } = require('/tmp/package.json'); require('fs').writeFileSync('package.json', JSON.stringify(rest, null, 2))"

# =============================================================================
# Stage 2: Dependencies
# =============================================================================
FROM base AS deps

WORKDIR /app

COPY --from=manifest /manifest/package.json ./
COPY bun.lock ./
# `patchedDependencies` in package.json: bun applies these while installing.
COPY patches ./patches

RUN bun install --frozen-lockfile --ignore-scripts

# =============================================================================
# Stage 2b: Production dependencies, the runner's node_modules
# =============================================================================
# Only the lockfile's inputs, so this layer keeps its digest while bun.lock does
# not move, and a deploy that changed only source pulls none of it. A fresh
# install: `--production` over the builder's full install pruned nothing, and
# every devDependency shipped.
#
# bun installs the musl builds of the native modules beside the glibc ones;
# they cannot load on this glibc base. `require('sharp')` proves the glibc
# build survived.
FROM base AS prod-deps

WORKDIR /app

COPY --from=manifest /manifest/package.json ./
COPY bun.lock ./
COPY patches ./patches

RUN bun install --frozen-lockfile --production --ignore-scripts \
    && find node_modules -mindepth 1 -maxdepth 2 -type d \
         \( -name '*-linux-*-musl' -o -name '*-linuxmusl-*' \) -prune -exec rm -rf {} + \
    && if find node_modules -mindepth 1 -maxdepth 2 -type d -name '*musl*' | grep .; then \
         echo "error: a musl binary would ship" >&2; exit 1; fi \
    && node -e "require('sharp')"

# =============================================================================
# Turbopack's build cache to start from: empty here, and CI replaces the stage
# with the cache of the last push (`--build-context next-cache-seed=docker-image://…`,
# `build-image`'s `next-cache` input).
# =============================================================================
FROM scratch AS next-cache-seed

# =============================================================================
# Stage 3: Builder
# =============================================================================
FROM base AS builder

WORKDIR /app

COPY --from=deps /app/node_modules ./node_modules
COPY . .

# Defense-in-depth: remove any env files that may have leaked past .dockerignore
RUN rm -f .env .env.local .env.*.local .env.development .env.production 2>/dev/null || true

ENV NEXT_TELEMETRY_DISABLED=1

# Source maps for PostHog error tracking, on every build, with no key: `next
# build` emits them (EMIT_SOURCE_MAPS, next.config.ts), and the PostHog CLI
# injects a chunk id into each shipped chunk and its map. On 0.18.11, without a
# release name the injection contacted nobody and logged "injecting chunk ids
# only", so placeholders stood in. Measured on 0.20.0, inject calls the releases
# API even without `--release-*` and exits 1 on the placeholder key.
# The ids are UUIDv5 of the chunk's content, so an
# unchanged chunk keeps its id.
#
# Maps and their chunks are copied to /sourcemaps (by one `cp --parents` per batch:
# a `cp` per file, ~7,300 of them, took 28 s of every CI build), which only the
# `sourcemaps` stage below reads; CI exports that stage and the Source maps
# workflow uploads it after CI, linked to release `workspace-ui` at GIT_SHA.
# Then every map leaves the served trees, with the `sourceMappingURL` comments
# that would point at them (Next serves `.next/static` to anyone, and a map
# carries the original source), and the build fails if a map survives, if no
# map-bearing chunk was kept, or if any kept chunk carries no id.
#
# `.next/cache` is Turbopack's persistent build cache, one directory per Next version
# (~0.9 GB; a dead 8.5 GB 16.4.6 one rode along until 2026-12-03, ~140 s to pull):
# warm, `next build` compiles in ~13 s instead of ~120 s. The build logs the sizes. It lives in a cache mount, never
# in a layer, so neither the image nor the registry layer cache carries it. A
# fresh BuildKit (every CI runner) starts it from the `next-cache-seed` build
# context, which CI fills from the last push's cache and `next build` then
# brings up to date; `docker build` without that context starts empty, and a
# local BuildKit keeps the mount between builds on its own. The `next-cache`
# stage below hands the updated cache back out.
ARG GIT_SHA=""

RUN --mount=type=cache,id=workspace-next-cache,target=/app/.next/cache,sharing=locked \
    --mount=type=bind,from=next-cache-seed,target=/next-cache-seed \
    du -h -d 2 /next-cache-seed | sort -h | tail -6 \
    && if [ -z "$(ls -A .next/cache)" ] && [ -n "$(ls -A /next-cache-seed)" ]; then cp -a /next-cache-seed/. .next/cache/; fi \
    && EMIT_SOURCE_MAPS=1 bun run build \
    && du -h -d 2 .next/cache | sort -h | tail -6 \
    && export POSTHOG_CLI_API_KEY=phx_offline_inject POSTHOG_CLI_PROJECT_ID=0 \
    && node_modules/.bin/posthog-cli sourcemap inject --directory .next/static \
    && node_modules/.bin/posthog-cli sourcemap inject --directory .next/server \
    && mkdir -p /sourcemaps \
    && (cd .next && find static server -name '*.map' -type f | while read -r map; do \
         echo "$map"; if [ -f "${map%.map}" ]; then echo "${map%.map}"; fi; \
       done | xargs -d '\n' cp --parents -t /sourcemaps) \
    && find .next/static .next/server -name '*.map' -type f -delete \
    && find .next/static .next/server -name '*.js' -type f -exec sed -i '/^\/\/# sourceMappingURL=/d' {} + \
    && if find .next/static .next/server -name '*.map' | grep -q .; then echo "error: a source map would ship" >&2; exit 1; fi \
    && if [ ! -d /sourcemaps/static ] || grep -rL 'chunkId=' --include='*.js' /sourcemaps | grep -q .; then \
      echo "error: a source-mapped chunk carries no PostHog chunk id; its stack frames could not be matched" >&2; exit 1; fi \
    && tar -C /sourcemaps -cf /sourcemaps.tar . && rm -rf /sourcemaps

# The deploy-time WorkOS Jobs (deploy/pulumi/src/app/workos-authz-jobs.ts) run
# TypeScript scripts, and the runner keeps neither bun nor tsx. Bundle each to
# one plain ESM file here: `bff/` imports such as the authorization catalog are
# inlined, packages stay imports and resolve from the production node_modules.
RUN for script in provision-workos-authz; do \
      bun build "scripts/$script.ts" --target=node --packages=external --format=esm \
        --outfile="dist-scripts/$script.mjs" || exit 1; \
    done

# The `bff-jobs` entry, the same way: our services inlined, packages left to
# the production node_modules. `workers/jobs/index.js` imports it and runs the
# Hatchet worker in process (`bff-job` and the scheduling tasks, ADR-0150). Its
# own script, for the shims Next would otherwise provide.
RUN bun scripts/build-jobs-bundle.ts

# =============================================================================
# Source maps: the maps and chunks the builder kept aside, as one tar, for CI
# to export (`--target sourcemaps --output type=local`) and upload after the
# run. One file, because exporting the ~7,000 loose files hung the local
# exporter for 38 minutes (CI run 46665737292). Never
# part of the runtime image; it sits before the runner so the runner stays the
# default target.
# =============================================================================
FROM scratch AS sourcemaps
COPY --from=builder /sourcemaps.tar /

# =============================================================================
# Turbopack's build cache after this build, for CI to export
# (`--target next-cache`, pushed as an image) and keep for the next one. The
# copy depends on the build's BUILD_ID, so it never comes from a layer cache.
# When the builder stage itself came from the layer cache (a re-run), the
# mount is empty and the seed goes back out unchanged instead of nothing.
# Only the newest Turbopack version goes out, and none over 3 GB: the next
# build then starts cold once and writes a fresh ~1 GB cache.
# =============================================================================
FROM base AS next-cache-copy
COPY --from=builder /app/.next/BUILD_ID /next-cache-build-id
RUN --mount=type=cache,id=workspace-next-cache,target=/next-cache,sharing=locked \
    --mount=type=bind,from=next-cache-seed,target=/next-cache-seed \
    if [ -n "$(ls -A /next-cache)" ]; then cp -a /next-cache /next-cache-out; \
    else cp -a /next-cache-seed /next-cache-out; fi \
    && ls -dt /next-cache-out/turbopack/*/ 2>/dev/null | tail -n +2 | xargs -r rm -rf \
    && if [ "$(du -sm /next-cache-out | cut -f1)" -gt 3072 ]; then rm -rf /next-cache-out && mkdir /next-cache-out; fi

FROM scratch AS next-cache
COPY --from=next-cache-copy /next-cache-out /

# =============================================================================
# Stage 4: Production Runner
# =============================================================================
FROM base AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME="0.0.0.0"
# Every Node process of the image reads the old (prefixed) names of the
# environment variables for one release (scripts/legacy-env-names.cjs). A
# deployment that sets NODE_OPTIONS itself must keep this --require in it.
ENV NODE_OPTIONS="--require /app/scripts/legacy-env-names.cjs"

RUN groupadd --system --gid 1001 nodejs \
    && useradd --system --uid 1001 --gid nodejs nextjs \
    && rm -rf /usr/local/lib/node_modules/npm /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/bun

# Every COPY below is `--link`: its layer is built on its own, not on top of the
# ones before it, so BuildKit stacks it without first pulling the 350 MB
# node_modules layer out of the registry cache (30 s of every CI build). That
# is also why the owner is numeric: `nextjs:nodejs` above, 1001:1001.
#
# The largest layer first, from prod-deps: unchanged while bun.lock is.
COPY --link --from=prod-deps --chown=1001:1001 /app/node_modules ./node_modules
COPY --link --from=builder --chown=1001:1001 /app/public ./public
# The MCP Apps views the agent door serves as ui:// resources (ADR-0142), built by `bun run build`.
COPY --link --from=builder --chown=1001:1001 /app/mcp-app-views ./mcp-app-views
# The brand default design system GET /api/internal/design-system serves to every run (file-design-system.md).
COPY --link --from=builder --chown=1001:1001 /app/shared/document-design/default ./shared/document-design/default
COPY --link --from=builder --chown=1001:1001 /app/shared/typefaces ./shared/typefaces
COPY --link --from=builder --chown=1001:1001 /app/.next ./.next
COPY --link --from=builder --chown=1001:1001 /app/package.json ./package.json
COPY --link --from=builder --chown=1001:1001 /app/next.config.ts ./next.config.ts
COPY --link --from=builder --chown=1001:1001 /app/server.js ./server.js
COPY --link --from=builder --chown=1001:1001 /app/purger ./purger
COPY --link --from=builder --chown=1001:1001 /app/observability ./observability
# Shared by purger/ and the bff-jobs worker — both require workers/platform-scope
# to step up to the BYPASSRLS role (ADR-0041). Without it neither worker starts.
COPY --link --from=builder --chown=1001:1001 /app/workers ./workers
COPY --link --from=builder --chown=1001:1001 /app/scripts ./scripts
COPY --link --from=builder --chown=1001:1001 /app/dist-scripts ./dist-scripts
COPY --link --from=builder --chown=1001:1001 /app/dist-jobs ./dist-jobs
# The knowledge releases the promotion carries (ADR-0181): `node dist-jobs/knowledge-carry.mjs` reads them.
COPY --link --from=builder --chown=1001:1001 /app/config/knowledge-releases ./config/knowledge-releases
# The only source-tree files (besides those below) the runtime needs: the audit action+schema registry the
# deploy-time provisioning script reconciles into WorkOS, `schemas.mjs` and the
# family modules it imports (`schemas-*.mjs`). It is shared with the app (which
# reaches it through the bundle, not from disk), so it lives in bff/audit rather
# than being duplicated into scripts/.
COPY --link --from=builder --chown=1001:1001 /app/bff/audit/schemas*.mjs ./bff/audit/
# `next.config.ts` imports these at server start (AVATAR_IMAGE_PATTERNS,
# LOCAL_IMAGE_PATTERNS); Next transpiles the config to
# `next.config.compiled.js`, which then requires the files from disk — missing
# from the image, `server.js` dies with MODULE_NOT_FOUND before ever listening
# (avatar-hosts: update 67 CrashLoopBackOff; optimizable: update 83).
# All three modules must stay import-free (see their file headers) — anything
# they import needs a copy here too.
COPY --link --from=builder --chown=1001:1001 /app/bff/images/avatar-hosts.ts ./bff/images/avatar-hosts.ts
COPY --link --from=builder --chown=1001:1001 /app/bff/images/optimizable.ts ./bff/images/optimizable.ts
COPY --link --from=builder --chown=1001:1001 /app/bff/html-views/routes.ts ./bff/html-views/routes.ts
# The renamed API paths' redirects (`redirects()`); import-free like the two above.
# The request-body ceiling, which becomes `proxyClientMaxBodySize` and the
# server-action body limit. It has to clear the largest file any route admits —
# an `.ifc` at BIM_MAX_IFC_BYTES, not the 100 MB document limit — or a model is
# cut off in front of the handler and `request.formData()` throws (issue #369).
COPY --link --from=builder --chown=1001:1001 /app/shared/config/request-body-limit.ts ./shared/config/request-body-limit.ts
# `server.js` requires these three at startup for WebSocket rate limiting
# (ADR-0040 L2b). They are CommonJS precisely so the proxy can load them — the
# same shared catalog the TypeScript side imports — which means they must be on
# disk in the runtime image, not merely inside the Next bundle. Missing, the
# gateway dies with MODULE_NOT_FOUND before it ever listens (the failure mode
# that took the avatar-hosts copy above to learn).
COPY --link --from=builder --chown=1001:1001 /app/bff/limits/rules.js ./bff/limits/rules.js
COPY --link --from=builder --chown=1001:1001 /app/bff/limits/factory.js ./bff/limits/factory.js
COPY --link --from=builder --chown=1001:1001 /app/bff/limits/ws-frames.js ./bff/limits/ws-frames.js
COPY --link --from=builder --chown=1001:1001 /app/bff/limits/client-address.js ./bff/limits/client-address.js
# Same reason: `server.js` requires it to strip client-sent x-grid-* headers from
# the WebSocket upgrade. `server-js-runtime-copies.spec.ts` fails when a
# `server.js` require has no COPY line here.
COPY --link --from=builder --chown=1001:1001 /app/bff/proxy/ws-upgrade-headers.js ./bff/proxy/ws-upgrade-headers.js
# And this one to classify and log WebSocket teardown after the upgrade.
COPY --link --from=builder --chown=1001:1001 /app/bff/proxy/ws-teardown.js ./bff/proxy/ws-teardown.js
# And this one to pick which chat address a chat socket dials (ADR-0080).
COPY --link --from=builder --chown=1001:1001 /app/bff/proxy/backend-target.js ./bff/proxy/backend-target.js
COPY --link --from=builder --chown=1001:1001 /app/bff/proxy/own-origin.js ./bff/proxy/own-origin.js
# And this one to build a chat turn's headers and signed envelope (ADR-0106).
COPY --link --from=builder --chown=1001:1001 /app/bff/turns/turn-headers.js ./bff/turns/turn-headers.js
# And this one to open the shared rate-limit store's Dragonfly connection.
COPY --link --from=builder --chown=1001:1001 /app/bff/redis/connect.js ./bff/redis/connect.js
# And this one to print the boot line once the gateway listens.
COPY --link --from=builder --chown=1001:1001 /app/bff/boot-line.js ./bff/boot-line.js
COPY --link --from=builder --chown=1001:1001 /app/drizzle.config.ts ./drizzle.config.ts
COPY --link --from=builder --chown=1001:1001 /app/migrations ./migrations

# The commit this image was built from. `--build-arg GIT_SHA=$(git rev-parse
# HEAD)` in the image build (publish-images.yml / docker-build.yml); unset
# everywhere else, and the boot line then prints `sha=unknown` rather than
# guessing. There is no `.git` in the image, so a build arg is the only way the
# running container can answer "which commit am I", and it is the question a
# pilot report cannot be actioned without. After every layer, because it
# changes on every commit.
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA

USER nextjs

EXPOSE 3000

# Probe the dependency-free liveness endpoint, not `/`. `/` does a full dynamic
# SSR render and can be slow on a cold container; `/api/healthz` returns a tiny
# 200 as soon as the server is listening. The generous start period covers the
# `drizzle-kit migrate` step that runs before the server starts (see CMD).
HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=5 \
    CMD curl -f http://localhost:3000/api/healthz || exit 1

# Provision the row-level-security roles, THEN migrate, then serve (ADR-0041).
# The order is load-bearing: migration 0030 asserts the roles exist and aborts
# if they do not, and `init-db.sql` only runs when Postgres initialises a FRESH
# data directory — so on an upgraded stack nothing else would ever create them
# and the container would never start. The step is idempotent and fail-soft.
CMD ["sh", "-c", "node scripts/ensure-rls-roles.mjs && node node_modules/drizzle-kit/bin.cjs migrate && node server.js"]
