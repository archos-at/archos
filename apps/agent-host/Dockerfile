# =============================================================================
# Multi-stage build for the agent host backend
# =============================================================================
#
# Build targets:
#   docker build -f apps/agent-host/Dockerfile --target dev -t aiq:dev .     # Development (includes CLI)
#   docker build -f apps/agent-host/Dockerfile --target release -t aiq:prod . # Production (web only, validates env)
#
# Base images are public (Debian 12 "bookworm" slim) so the stack builds on any
# Docker host — no NVIDIA NGC registry credentials required. All LLM/embedding
# work is remote (OpenRouter over HTTP); nothing here needs a GPU or CUDA.
# The Python interpreter is a self-contained uv "python-build-standalone" build
# carried from the builder stage in /opt/uv-python + /app/.venv, so the runtime
# base only needs glibc + CA certificates. Builder and runtime share the same
# Debian/glibc lineage so wheels and the standalone interpreter stay ABI-safe.
# (Alpine is intentionally avoided: it uses musl, not glibc, and the standalone
# Python + manylinux wheels here are glibc-only.)
# =============================================================================

# =============================================================================
# The pyproject.toml files twice: in /deps only the tables the dependency install
# reads, in /full each package's whole file, for its own install. BuildKit keys a
# COPY by content, so an edit to ruff, pytest or import-linter in the root file
# changes neither, and an entry point leaves the ~900 MB venv cached.
# =============================================================================
FROM debian:bookworm-slim AS manifests

WORKDIR /full

COPY pyproject.toml ./
COPY packages/agent/pyproject.toml ./packages/agent/
COPY packages/knowledge-layer/pyproject.toml ./packages/knowledge-layer/
COPY packages/ris-adapter/pyproject.toml ./packages/ris-adapter/
COPY packages/public-sources/pyproject.toml ./packages/public-sources/
COPY packages/tavily-web-search/pyproject.toml ./packages/tavily-web-search/
COPY apps/agent-host/pyproject.toml ./apps/agent-host/
COPY packages/ifc-spatial-py/pyproject.toml ./packages/ifc-spatial-py/

RUN find . -name pyproject.toml | while read -r file; do \
         mkdir -p "/deps/$(dirname "$file")" \
         && awk '/^\[/ { keep = !/^\[+tool\./ && !/^\[project\.entry-points/ || /^\[+tool\.uv[].]/ } \
                 keep && !/^[[:space:]]*(#|$)/' "$file" > "/deps/$file" || exit 1; \
       done \
    && rm pyproject.toml

# =============================================================================
# Stage 1: Python and the third-party dependencies, from the lockfiles alone
# =============================================================================
# Only the files the install reads, so its layers keep their digest while the
# lock and the pyproject.toml files do not move, and the release image's venv
# layer with them: a deploy that changed only source pulls none of it.
FROM debian:bookworm-slim AS python-deps

WORKDIR /app

# Install system dependencies and bootstrap Python for uv.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y \
    tzdata \
    build-essential \
    ca-certificates \
    curl \
    git \
    python3 \
    python3-pip \
    && rm -rf /var/lib/apt/lists/*

ENV UV_PYTHON_INSTALL_DIR=/opt/uv-python

RUN python3 -m pip install --break-system-packages --no-cache-dir uv \
    && uv python install 3.14 \
    && UV_PYTHON_BIN="$(uv python find 3.14)" \
    && ln -sf "$UV_PYTHON_BIN" /usr/local/bin/python \
    && ln -sf "$UV_PYTHON_BIN" /usr/local/bin/python3

# The interpreter ships without bytecode, and the runtime stages never write any.
RUN python -m compileall -q -j 0 "$(python -c 'import sysconfig; print(sysconfig.get_path("stdlib"))')"

RUN uv venv /app/.venv --python /usr/local/bin/python

ENV VIRTUAL_ENV=/app/.venv
ENV PATH="/app/.venv/bin:$PATH"
ENV UV_PYTHON=/app/.venv/bin/python
# nltk pathsec refuses hard-linked corpora (st_nlink>=2). SentenceSplitter
# opens them on ingest; copy mode is the install that makes that legal.
ENV UV_LINK_MODE=copy
# Every install below fetches from PyPI, and one slow response used to fail the
# whole publish: run 36411247085 died when `uv pip install` of ifc-spatial-py
# timed out fetching python-dateutil (uv defaults: 30 s, 3 retries). A failed
# publish leaves its commit with no image, so be patient with the index.
ENV UV_HTTP_TIMEOUT=120 \
    UV_HTTP_RETRIES=6
# Ship bytecode. The runtime stages set PYTHONDONTWRITEBYTECODE, so an image
# without .pyc compiled every module from source in every process, on every
# start: the agent's boot imports took 11.0 s instead of 4.0 s, and the
# retrieval stack the first knowledge search imports lazily 4.9 s instead of
# 2.2 s (measured 2026-10-27, docs/audit/turn-latency-measured-2026-09.md §3.6).
ENV UV_COMPILE_BYTECODE=1
# The BPE table the history budget counts tokens with (tiktoken cl100k_base),
# baked in below. Without it every process downloaded it on its first turn,
# synchronously, inside the conversation graph's first node.
ENV TIKTOKEN_CACHE_DIR=/app/tiktoken-cache

# The workspace's lockfile and every member's dependency tables: all `uv sync`
# reads while it installs no member. The spatial engine behind `ifc_measure`
# (ADR-0045 amendment / roadmap §13b) is among them but is not a uv workspace
# member, so IfcOpenShell stays out of the root `uv.lock`; its dependencies come
# from its own file, below.
COPY uv.lock ./
COPY --from=manifests /deps/ ./

# Install dependencies using uv sync. `--all-packages` takes each workspace
# member's own runtime dependencies from the lock too: the members are only in
# the root's dev group, so without it a dependency only a member declares never
# reaches the image (langchain-tavily, once NAT 1.9 stopped pulling it in, took
# the agent into CrashLoopBackOff at the workflow build).
RUN uv sync --frozen --no-dev --no-install-workspace --all-packages \
    && uv pip install "psycopg[binary]>=3.0.0"

# The spatial engine's dependencies (unlike the workspace packages, whose deps
# come from the lockfile). Deliberately a separate layer and deliberately not in
# `uv.lock`: IfcOpenShell ships prebuilt wheels per platform, and a deployment
# that never answers a geometric question should be able to drop this line and
# the package's install below. They resolve from its pyproject.toml, never from
# its own uv.lock: what `uv sync` installed above (numpy, shapely, pillow) stays
# at the root lock's version, the rest takes the newest release the range
# allows. That is why IfcOpenShell and ifctester are exact there. `ifc_measure`
# degrades to a plain refusal when the import fails — it never reports a
# missing engine as an unreadable building. `[ids]` pulls ifctester for the IDS
# shopping-list export. Optional in the package because the tool degrades to a
# named refusal without it; installed here because on THIS deployment the
# capability is wanted.
RUN uv pip install -r packages/ifc-spatial-py/pyproject.toml --extra ids

# Fetch the BPE table into TIKTOKEN_CACHE_DIR, so no process downloads it.
RUN /app/.venv/bin/python -c "import tiktoken; tiktoken.get_encoding('cl100k_base')" \
    && test -n "$(ls -A /app/tiktoken-cache)"

# What the venv and the interpreter hold now, for the builder to find what it
# adds: its installs, and the bytecode its Python runs write into the stdlib.
RUN find /app/.venv /opt/uv-python -mindepth 1 -printf '%p\t%s\t%T@\t%m\n' | sort > /deps.manifest

# =============================================================================
# Stage 2: Builder, the sources and the workspace packages (shared between dev
# and release)
# =============================================================================
FROM python-deps AS builder

COPY --from=manifests /full/ ./

# Install workspace packages (without CLI for base), and the spatial engine,
# whose dependencies the stage above installed. An editable install records only
# the metadata and the path of `src`, so empty packages stand in for the sources
# copied over them below, and a source change does not install anything again.
RUN for module in packages/agent/src/agent packages/knowledge-layer/src/knowledge_layer \
         packages/ris-adapter/src/ris_adapter packages/public-sources/src/public_sources \
         packages/tavily-web-search/src/tavily_web_search packages/ifc-spatial-py/src/ifc_spatial \
         apps/agent-host/src/agent_host; do \
         mkdir -p "$module" && touch "$module/__init__.py" "${module%/src/*}/README.md" || exit 1; \
       done \
    && touch packages/ifc-spatial-py/COVERAGE.md \
    && uv pip install --no-deps -e ./packages/agent \
    && uv pip install --no-deps -e ./packages/tavily-web-search \
    && uv pip install --no-deps -e ./packages/public-sources \
    && uv pip install --no-deps -e ./packages/ris-adapter \
    && uv pip install --no-deps -e "./packages/knowledge-layer[all]" \
    && uv pip install --no-deps -e ./apps/agent-host \
    && uv pip install -e './packages/ifc-spatial-py[ids]'

# Only what runs: a test or a README is not an input of this image, here or in
# the content hash CI names it by (ci/image_inputs.py).
COPY packages/ifc-spatial-py/src/ ./packages/ifc-spatial-py/src/
COPY packages/tavily-web-search/src/ ./packages/tavily-web-search/src/
COPY packages/ris-adapter/src/ ./packages/ris-adapter/src/
COPY packages/public-sources/src/ ./packages/public-sources/src/
COPY packages/knowledge-layer/src/ ./packages/knowledge-layer/src/
COPY packages/agent/src/ ./packages/agent/src/
COPY apps/agent-host/entrypoint.py apps/agent-host/start_web.py ./apps/agent-host/
COPY apps/agent-host/src/ ./apps/agent-host/src/

# The workspace packages are installed editable, so UV_COMPILE_BYTECODE above
# compiled their dependencies but not them: compile their sources here.
RUN /app/.venv/bin/python -m compileall -q -j 0 /app/packages /app/apps/agent-host

# A requirement no layer installed fails the build, not the pod. Only the "not
# installed" class: the declared-Python and cryptography mismatches `uv pip
# check` also lists are accepted in pyproject.toml and are not this.
RUN ! uv pip check --python /app/.venv/bin/python 2>&1 | grep "not installed"

RUN chmod +x /app/apps/agent-host/start_web.py \
    && mkdir -p /app/data \
    && chown -R 1000:1000 /app/data

# /release is what the release image takes on top of python-deps' venv and
# interpreter: all of /app but .venv, and the entries this stage added to or
# changed in those two. A removed entry cannot travel that way, so it fails the
# build.
RUN find /app/.venv /opt/uv-python -mindepth 1 -printf '%p\t%s\t%T@\t%m\n' | sort > /tmp/now.manifest \
    && cut -f1 /deps.manifest > /tmp/deps.paths \
    && cut -f1 /tmp/now.manifest > /tmp/now.paths \
    && if comm -23 /tmp/deps.paths /tmp/now.paths | grep .; then \
         echo "error: the builder removed the entries above from python-deps' layers" >&2; exit 1; fi \
    && mkdir -p /release/app \
    && comm -13 /deps.manifest /tmp/now.manifest | cut -f1 | sed 's|^/||' \
       | tar -C / --no-recursion --verbatim-files-from -T - -cf - | tar -C /release -xpf - \
    && find /app -mindepth 1 -maxdepth 1 ! -name .venv -exec cp -a {} /release/app/ \;

# =============================================================================
# `configs/`, once every package imports against it (public_sources reads
# configs/sources on import). Both runtime stages take configs/ from here, so
# the check gates them, and a config change leaves the code layer cached.
# =============================================================================
FROM builder AS configs

COPY configs/ ./configs/

RUN /app/.venv/bin/python -c "import agent_host; import knowledge_layer; import ris_adapter.register; import public_sources.fetcher; import tavily_web_search.register; print('✓ Base packages installed')" \
    && /app/.venv/bin/python -c "import ifc_spatial.tools; print('✓ Spatial engine installed')"

# =============================================================================
# The dev container (.devcontainer/devcontainer.json): the builder plus Node.js.
# Copied with `--link`, so a source change does not install Node again.
# =============================================================================
FROM configs AS dev-builder

COPY scripts/ ./scripts/
COPY --link --from=node:22-bookworm-slim /usr/local/ /usr/local/

# =============================================================================
# Stage 3: Development runtime
# =============================================================================
FROM debian:bookworm-slim AS dev

WORKDIR /app

# Runtime OS deps: CA certs for outbound TLS (OpenRouter/Tavily), tzdata for
# timestamps. The Python interpreter itself is copied from the builder below.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

COPY --from=builder /opt/uv-python /opt/uv-python
COPY --from=builder /app /app
COPY --link --from=configs /app/configs /app/configs
COPY --link scripts/ /app/scripts/

USER 1000:1000

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV TIKTOKEN_CACHE_DIR=/app/tiktoken-cache
ENV PATH="/app/.venv/bin:$PATH"

# The commit this image was built from. `--build-arg GIT_SHA=$(git rev-parse
# HEAD)` in the image build (publish-images.yml / docker-build.yml); unset
# everywhere else, and the boot line then prints `sha=unknown` rather than
# guessing. There is no `.git` in the image, so a build arg is the only way the
# running container can answer "which commit am I", and it is the question a
# pilot report cannot be actioned without.
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA

EXPOSE 8000

ENTRYPOINT ["python", "/app/apps/agent-host/entrypoint.py"]

# =============================================================================
# Stage 4: Release (production - no CLI)
# =============================================================================
FROM debian:bookworm-slim AS release

WORKDIR /app

# Runtime OS deps: CA certs for outbound TLS (OpenRouter/Tavily), tzdata for
# timestamps. The Python interpreter itself is copied from the builder below.
RUN apt-get update && DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends \
    ca-certificates \
    tzdata \
    && rm -rf /var/lib/apt/lists/*

# The interpreter and the dependencies first, each its own layer, unchanged
# while the lockfiles are; then the code (no CLI). `configs/` and `scripts/`
# each get a layer of their own: a change to one leaves the others cached.
COPY --from=python-deps /opt/uv-python /opt/uv-python
COPY --from=python-deps /app/.venv /app/.venv
COPY --from=builder /release/ /
COPY --link --from=configs /app/configs /app/configs
COPY --link scripts/ /app/scripts/

USER 1000:1000

ENV PYTHONUNBUFFERED=1
ENV PYTHONDONTWRITEBYTECODE=1
ENV TIKTOKEN_CACHE_DIR=/app/tiktoken-cache
ENV PATH="/app/.venv/bin:$PATH"
ENV APP_ENV=production

# The commit this image was built from. `--build-arg GIT_SHA=$(git rev-parse
# HEAD)` in the image build (publish-images.yml / docker-build.yml); unset
# everywhere else, and the boot line then prints `sha=unknown` rather than
# guessing. There is no `.git` in the image, so a build arg is the only way the
# running container can answer "which commit am I", and it is the question a
# pilot report cannot be actioned without.
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA

EXPOSE 8000

ENTRYPOINT ["python", "/app/apps/agent-host/entrypoint.py"]
