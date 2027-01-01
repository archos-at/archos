# syntax=docker/dockerfile:1
#
# The image the dev cluster's CI runners run (ADR-0184): GitHub's runner image plus what CI's
# jobs take from `ubuntu-latest`, a job container or `sudo`, since these runners have no Docker
# daemon and no root, plus what they would otherwise download on every run.
# tests/test_ci_toolchain_pins.py holds every version below to the one CI and production use.
# Built by .github/workflows/ci-runner-image.yml from the repository root (what enters the build
# is Dockerfile.dockerignore); the scale set runs it by digest.
#
# A new node pulls the whole image before its first job, three layers at a time: keep layers
# ordered from rarely to often changed, and split what would be one large layer.

FROM zricethezav/gitleaks:v8.30.1@sha256:c00b6bd0aeb3071cbcb79009cb16a60dd9e0a7c60e2be9ab65d25e6bc8abbb7f AS gitleaks
FROM aquasec/trivy:0.61.1@sha256:91bcccab7cb503127b0d792db7c652c4e556c9ff30eeb0908b6ae1980d7727ad AS trivy
FROM oven/bun:1.5.0-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS bun
FROM docker.dragonflydb.io/dragonflydb/dragonfly:v2.1.0@sha256:94891bb22ce2fb0f7a5a3ff1bb3b2fbbc5830e2523293e47723d87fa3e5b1184 AS dragonfly

# The lockfiles and what they need, and nothing else of the repository.
FROM scratch AS python-manifests
COPY pyproject.toml uv.lock /
COPY apps/agent-host /apps/agent-host
COPY packages /packages
COPY evals /evals

FROM scratch AS workspace-manifests
COPY apps/workspace /

# The workflows and composite actions, for the actions they pin.
FROM scratch AS action-files
COPY .github/workflows /workflows
COPY .github/actions /actions

# Overridden by the workflow with a shallow bare clone of the commit it builds
# (`--build-context seed=...`); built without it, the image carries no seed.
FROM scratch AS seed

FROM ghcr.io/actions/actions-runner:2.339.1@sha256:c42d2486c3e48af611257202bf1616cceaa916d5b56d5a1c84a5a138d206e84f AS tools

USER root
SHELL ["/bin/bash", "-o", "pipefail", "-c"]

# Production's Postgres major (CloudNativePG), for the throwaway clusters scripts/rls-test-db.sh
# builds. Ubuntu 24.04 ships 16, so from the PGDG repository.
ARG POSTGRES_MAJOR=17
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg xz-utils build-essential \
      git git-lfs jq zstd unzip zip file locales tzdata rsync openssh-client \
      python3 python3-venv python3-pip eatmydata redis-server cmake \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc https://www.postgresql.org/media/keys/ACCC4CF8.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt noble-pgdg main" \
      > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends "postgresql-${POSTGRES_MAJOR}" \
 && rm -rf /var/lib/apt/lists/*

RUN install -m 0755 -d /etc/apt/keyrings \
 && curl -fsSL https://cli.github.com/packages/githubcli-archive-keyring.gpg -o /etc/apt/keyrings/githubcli.gpg \
 && echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/githubcli.gpg] https://cli.github.com/packages stable main" \
      > /etc/apt/sources.list.d/github-cli.list \
 && apt-get update && apt-get install -y --no-install-recommends gh \
 && rm -rf /var/lib/apt/lists/*

# Python and Node where actions/setup-python and actions/setup-node look before downloading,
# task and Bun where setup-task and setup-bun look. A pin that moves past these only makes a
# job download again. Each RUN hands its own files to the runner's user: a later chown
# would store them a second time.
ARG PYTHON_VERSION=3.14.10
ARG PYTHON_BUILD=40336797752
ARG PYTHON_SHA256=d67d217db8480fd474bac19db80f6b956362432cca30ed6ac6fbe5a2bba6b4cd
RUN curl -fsSL -o /tmp/python.tar.gz "https://github.com/actions/python-versions/releases/download/${PYTHON_VERSION}-${PYTHON_BUILD}/python-${PYTHON_VERSION}-linux-24.04-x64.tar.gz" \
 && echo "${PYTHON_SHA256}  /tmp/python.tar.gz" | sha256sum -c - \
 && install -d /tmp/python && tar -xzf /tmp/python.tar.gz -C /tmp/python \
 && (cd /tmp/python && RUNNER_TOOL_CACHE=/opt/hostedtoolcache bash ./setup.sh) \
 && chown -R runner:runner /opt/hostedtoolcache \
 && rm -rf /tmp/python /tmp/python.tar.gz /root/.cache

ARG NODE_VERSION=22.23.5
ARG NODE_SHA256=cdeb8670a0c81f51b4dc4ac61919f9b1ad917b304bf8221eb939570663d240f8
RUN curl -fsSL -o /tmp/node.tar.xz "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
 && echo "${NODE_SHA256}  /tmp/node.tar.xz" | sha256sum -c - \
 && install -d "/opt/hostedtoolcache/node/${NODE_VERSION}/x64" \
 && tar -xJf /tmp/node.tar.xz -C "/opt/hostedtoolcache/node/${NODE_VERSION}/x64" --strip-components=1 \
 && touch "/opt/hostedtoolcache/node/${NODE_VERSION}/x64.complete" \
 && chown -R runner:runner /opt/hostedtoolcache/node \
 && rm /tmp/node.tar.xz
ENV PATH=/opt/hostedtoolcache/node/${NODE_VERSION}/x64/bin:${PATH}

# Where astral-sh/setup-uv looks for the version the setup actions ask for.
ARG UV_VERSION=0.14.0
ARG UV_SHA256=5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9
RUN curl -fsSL -o /tmp/uv.tar.gz "https://releases.astral.sh/github/uv/releases/download/${UV_VERSION}/uv-x86_64-unknown-linux-gnu.tar.gz" \
 && echo "${UV_SHA256}  /tmp/uv.tar.gz" | sha256sum -c - \
 && install -d "/opt/hostedtoolcache/uv/${UV_VERSION}/x86_64" \
 && tar -xzf /tmp/uv.tar.gz -C "/opt/hostedtoolcache/uv/${UV_VERSION}/x86_64" --strip-components=1 \
 && touch "/opt/hostedtoolcache/uv/${UV_VERSION}/x86_64.complete" \
 && ln -s "/opt/hostedtoolcache/uv/${UV_VERSION}/x86_64/uv" "/opt/hostedtoolcache/uv/${UV_VERSION}/x86_64/uvx" /usr/local/bin/ \
 && chown -R runner:runner /opt/hostedtoolcache/uv \
 && rm /tmp/uv.tar.gz

ARG TASK_VERSION=3.52.0
ARG TASK_SHA256=02c679ffae53dca791804847d78b31731615894e292948397c971c87ac9e95bd
RUN curl -fsSL -o /tmp/task.tar.gz "https://github.com/go-task/task/releases/download/v${TASK_VERSION}/task_linux_amd64.tar.gz" \
 && echo "${TASK_SHA256}  /tmp/task.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/task.tar.gz -C /usr/local/bin task \
 && rm /tmp/task.tar.gz

COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN ln -s bun /usr/local/bin/bunx \
 && [ "$(task --version)" = "${TASK_VERSION}" ]

# What CI otherwise installs with sudo (Chromium's libraries for the website's accessibility
# gate) or runs as a container (Semgrep, the scanners, Qdrant). `playwright install` locks the
# browsers directory even when nothing is missing, so the runner's user owns it. The local
# stack's jobs name /usr/bin/google-chrome, as GitHub's runners have it: that is Playwright's
# Chromium, without the sandbox these pods' seccomp profile refuses.
ARG PLAYWRIGHT_VERSION=1.66.1
ENV PLAYWRIGHT_BROWSERS_PATH=/opt/pw-browsers
RUN npx --yes "playwright@${PLAYWRIGHT_VERSION}" install --with-deps chromium \
 && chown -R runner:runner /opt/pw-browsers \
 && chrome="$(find /opt/pw-browsers -path '*/chrome-linux64/chrome' -type f)" \
 && printf '#!/bin/sh\nexec %s --no-sandbox "$@"\n' "$chrome" > /usr/bin/google-chrome \
 && chmod 0755 /usr/bin/google-chrome \
 && rm -rf /root/.npm /var/lib/apt/lists/*

ARG SEMGREP_VERSION=1.177.0
RUN python3 -m venv /opt/semgrep \
 && /opt/semgrep/bin/pip install --no-cache-dir "semgrep==${SEMGREP_VERSION}" \
 && ln -s /opt/semgrep/bin/semgrep /usr/local/bin/semgrep

ARG QDRANT_VERSION=1.19.2
ARG QDRANT_SHA256=34a788a09a4cb278b5c6d2af96d9a6db30c8c7e88ae3550455f7a4d425bb8d4b
RUN curl -fsSL -o /tmp/qdrant.tar.gz "https://github.com/qdrant/qdrant/releases/download/v${QDRANT_VERSION}/qdrant-x86_64-unknown-linux-gnu.tar.gz" \
 && echo "${QDRANT_SHA256}  /tmp/qdrant.tar.gz" | sha256sum -c - \
 && install -d "/opt/qdrant/${QDRANT_VERSION}" \
 && tar -xzf /tmp/qdrant.tar.gz -C "/opt/qdrant/${QDRANT_VERSION}" qdrant \
 && rm /tmp/qdrant.tar.gz

# The other two stores of the file service, as binaries: the object store the local stack
# otherwise downloads (scripts/local-stack/stores.sh), and production's cache.
ARG SEAWEED_VERSION=4.54
ARG SEAWEED_SHA256=e7424a82eee327809bfa449fda4924c9a0f42f6669a01288eebb1b79674c8196
RUN curl -fsSL -o /tmp/weed.tar.gz "https://github.com/seaweedfs/seaweedfs/releases/download/${SEAWEED_VERSION}/linux_amd64.tar.gz" \
 && echo "${SEAWEED_SHA256}  /tmp/weed.tar.gz" | sha256sum -c - \
 && install -d "/opt/seaweedfs/${SEAWEED_VERSION}" \
 && tar -xzf /tmp/weed.tar.gz -C "/opt/seaweedfs/${SEAWEED_VERSION}" weed \
 && ln -s "/opt/seaweedfs/${SEAWEED_VERSION}/weed" /usr/local/bin/weed \
 && rm /tmp/weed.tar.gz
COPY --from=dragonfly /usr/local/bin/dragonfly /usr/local/bin/dragonfly

# CI's own pins (.github/workflows/ci.yml), for the steps that check for them before downloading.
ARG OTELCOL_VERSION=0.166.0
ARG OTELCOL_SHA256=928cb39c115d428c53211818b7e33cd8b26810b8896dc74e0bd13b8d1457c391
RUN curl -fsSL -o /tmp/otelcol.tar.gz "https://github.com/open-telemetry/opentelemetry-collector-releases/releases/download/v${OTELCOL_VERSION}/otelcol-contrib_${OTELCOL_VERSION}_linux_amd64.tar.gz" \
 && echo "${OTELCOL_SHA256}  /tmp/otelcol.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/otelcol.tar.gz -C /usr/local/bin otelcol-contrib \
 && rm /tmp/otelcol.tar.gz

ARG CARGO_DENY_VERSION=0.22.1
ARG CARGO_DENY_SHA256=13f7e825e9cb811c2f8de63f29b0f45851dfb53004029f0f2501af524728364d
RUN curl -fsSL -o /tmp/cargo-deny.tar.gz "https://github.com/EmbarkStudios/cargo-deny/releases/download/${CARGO_DENY_VERSION}/cargo-deny-${CARGO_DENY_VERSION}-x86_64-unknown-linux-musl.tar.gz" \
 && echo "${CARGO_DENY_SHA256}  /tmp/cargo-deny.tar.gz" | sha256sum -c - \
 && tar -xzf /tmp/cargo-deny.tar.gz -C /usr/local/bin --strip-components=1 "cargo-deny-${CARGO_DENY_VERSION}-x86_64-unknown-linux-musl/cargo-deny" \
 && rm /tmp/cargo-deny.tar.gz

# The file service's toolchain, as its rust-toolchain.toml names it, for the runner's user. A
# toolchain that moves past it is downloaded by `task files:install`.
ARG RUSTUP_VERSION=1.29.4
ARG RUSTUP_SHA256=dd881cd289f588cae10e098b675fe77e2dc66cba7246a2ef2381f33a0f363c13
COPY apps/files/rust-toolchain.toml /tmp/rust/rust-toolchain.toml
USER runner
RUN curl -fsSL -o /tmp/rustup-init "https://static.rust-lang.org/rustup/archive/${RUSTUP_VERSION}/x86_64-unknown-linux-gnu/rustup-init" \
 && echo "${RUSTUP_SHA256}  /tmp/rustup-init" | sha256sum -c - \
 && chmod +x /tmp/rustup-init \
 && /tmp/rustup-init -y --no-modify-path --profile minimal --default-toolchain none \
 && cd /tmp/rust && /home/runner/.cargo/bin/rustup toolchain install --no-self-update \
 && /home/runner/.cargo/bin/rustup default "$(sed -n 's/^channel = "\(.*\)"/\1/p' rust-toolchain.toml)" \
 && rm /tmp/rustup-init
USER root

ENV LANG=C.UTF-8 LC_ALL=C.UTF-8
ENV NPM_CONFIG_PREFIX=/home/runner/.npm-global
ENV PATH=/home/runner/.cargo/bin:/home/runner/.npm-global/bin:/usr/lib/postgresql/${POSTGRES_MAJOR}/bin:${PATH}
ENV RUNNER_TOOL_CACHE=/opt/hostedtoolcache AGENT_TOOLSDIRECTORY=/opt/hostedtoolcache
COPY --from=gitleaks /usr/bin/gitleaks /usr/local/bin/gitleaks
COPY --from=trivy /usr/local/bin/trivy /usr/local/bin/trivy
COPY deploy/ci-runner/split.sh /usr/local/bin/split-layers
# Git writes a checkout with several workers instead of one.
RUN git config --system checkout.workers 8 \
 && install -d -o runner -g runner /home/runner/.npm-global /opt/ci

# The dev virtualenv of uv.lock, without the repository's own packages: the setup action links
# it in as .venv, and `uv sync` then installs those and whatever the lockfile has moved since.
FROM tools AS venv
COPY --from=python-manifests / /tmp/repo/
USER runner
RUN cd /tmp/repo \
 && export UV_CACHE_DIR=/tmp/uv-cache UV_COMPILE_BYTECODE=1 LD_LIBRARY_PATH="/opt/hostedtoolcache/Python/${PYTHON_VERSION}/x64/lib" \
 && uv venv --relocatable --python "/opt/hostedtoolcache/Python/${PYTHON_VERSION}/x64/bin/python3" /opt/ci/venv \
 && UV_PROJECT_ENVIRONMENT=/opt/ci/venv uv sync --frozen --group dev --no-install-local \
 && split-layers /opt/ci/venv/lib/python3.14/site-packages 3 /tmp/layers

# Every package of the workspace's bun.lock, so `bun install` copies instead of downloading.
FROM tools AS bun-cache
COPY --from=workspace-manifests --chown=1001:1001 / /tmp/workspace/
USER runner
RUN cd /tmp/workspace \
 && BUN_INSTALL_CACHE_DIR=/opt/ci/bun-cache bun install --frozen-lockfile --ignore-scripts \
 && split-layers /opt/ci/bun-cache 4 /tmp/layers

# Every action the workflows pin, so that a job unpacks it instead of downloading it. The list
# is a stage of its own: an edit that moves no pin leaves the archives and their layer alone.
FROM tools AS action-pins
COPY deploy/ci-runner/action-archives.sh /tmp/action-archives.sh
COPY --from=action-files / /tmp/github/
RUN bash /tmp/action-archives.sh pins /tmp/github >/tmp/action-pins

FROM tools AS action-archives
COPY deploy/ci-runner/action-archives.sh /tmp/action-archives.sh
COPY --from=action-pins /tmp/action-pins /tmp/action-pins
RUN bash /tmp/action-archives.sh fetch /tmp/action-pins /opt/action-archives

# A repository holding one commit of the default branch, which a job's checkout starts from.
FROM tools AS seed-repository
ARG REPOSITORY_URL=https://github.com/archos-at/archos
COPY --from=seed / /opt/ci/seed.git/
COPY deploy/ci-runner/prepare-seed.sh /tmp/prepare-seed.sh
RUN bash /tmp/prepare-seed.sh /opt/ci/seed.git "$REPOSITORY_URL"

FROM tools
COPY --link --from=venv --chown=1001:1001 /opt/ci/venv /opt/ci/venv
COPY --link --from=venv --chown=1001:1001 /tmp/layers/1/opt/ci/venv /opt/ci/venv
COPY --link --from=venv --chown=1001:1001 /tmp/layers/2/opt/ci/venv /opt/ci/venv
COPY --link --from=venv --chown=1001:1001 /tmp/layers/3/opt/ci/venv /opt/ci/venv
COPY --link --from=bun-cache --chown=1001:1001 /tmp/layers/1/opt/ci/bun-cache /opt/ci/bun-cache
COPY --link --from=bun-cache --chown=1001:1001 /tmp/layers/2/opt/ci/bun-cache /opt/ci/bun-cache
COPY --link --from=bun-cache --chown=1001:1001 /tmp/layers/3/opt/ci/bun-cache /opt/ci/bun-cache
COPY --link --from=bun-cache --chown=1001:1001 /tmp/layers/4/opt/ci/bun-cache /opt/ci/bun-cache
COPY --link --from=action-archives /opt/action-archives /opt/action-archives
COPY --from=seed-repository /opt/ci/seed.git /opt/ci/seed.git
COPY deploy/ci-runner/job-started.sh /opt/ci-hooks/job-started.sh
ENV BUN_INSTALL_CACHE_DIR=/opt/ci/bun-cache
ENV ACTIONS_RUNNER_HOOK_JOB_STARTED=/opt/ci-hooks/job-started.sh
ENV ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE=/opt/action-archives

# Every tool answers, as the runner's user, or the image is not built. On a tmpfs, so the
# check leaves nothing in the image.
USER runner
RUN --mount=type=tmpfs,target=/tmp export LD_LIBRARY_PATH="$(echo /opt/hostedtoolcache/Python/*/x64/lib)" \
 && uv --version && task --version && bun --version && node --version \
 && redis-server --version && /opt/qdrant/*/qdrant --version && weed version && dragonfly --version \
 && otelcol-contrib --version && cargo-deny --version \
 && cargo --version && cargo clippy --version && rustfmt --version \
 && HOME=/tmp /usr/bin/google-chrome --headless=new --disable-gpu --dump-dom 'data:text/html,answered' >/tmp/dom \
 && grep -q answered /tmp/dom \
 && for archive in "$ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE"/*/*.tar.gz; do tar -tzf "$archive" >/dev/null || exit 1; done \
 && /opt/ci/venv/bin/python -c 'import fastapi, pydantic'
