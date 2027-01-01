# syntax=docker/dockerfile:1
#
# Upstream's rootless BuildKit, compiled from the same sources with a current Go and the fixed
# modules, without the CNI plugins (host networking only) and the emulators (amd64 only).
# Built by .github/workflows/ci-buildkit-image.yml. Drop it once an upstream image scans clean.

FROM golang:1.27.5-alpine3.24@sha256:73ccbb50bd7aee45389a12248d61e76f144a841429551fd6208201b535b09868 AS go
RUN apk add --no-cache git gcc musl-dev libseccomp-dev libseccomp-static
ENV CGO_ENABLED=0 GOFLAGS=-mod=vendor GOTOOLCHAIN=local

# Each source is fetched by its tag, so the binary states the version trivy judges it by,
# and checked out by commit, so a moved tag fails the build.
# buildkit v0.35.2
FROM go AS buildkit
ARG BUILDKIT_COMMIT=44bd8481ac316b532d5514834d7796cfcd1f4ec6
WORKDIR /src
RUN git init -q . \
    && git fetch -q --depth=1 https://github.com/moby/buildkit.git tag v0.35.2 \
    && git checkout -q "$BUILDKIT_COMMIT" \
    && GOFLAGS=-mod=mod go get golang.org/x/net@v0.64.0 github.com/moby/go-archive@v0.3.3 \
    && go mod vendor
RUN PKG=github.com/moby/buildkit \
    && LDFLAGS="-X $PKG/version.Version=v0.35.2 -X $PKG/version.Revision=$BUILDKIT_COMMIT -X $PKG/version.Package=$PKG" \
    && go build -tags grpcnotrace -ldflags "$LDFLAGS" -o /out/buildctl ./cmd/buildctl \
    && go build -tags "osusergo netgo static_build seccomp grpcnotrace" -ldflags "$LDFLAGS" -o /out/buildkitd ./cmd/buildkitd

# runc v1.5.4
FROM go AS runc
ARG RUNC_COMMIT=396869f8ff34a6f357d6fd0b43494825620c726d
WORKDIR /src
RUN git init -q . \
    && git fetch -q --depth=1 https://github.com/opencontainers/runc.git tag v1.5.4 \
    && git checkout -q "$RUNC_COMMIT" \
    && GOFLAGS=-mod=mod go get golang.org/x/net@v0.64.0 \
    && go mod vendor
RUN CGO_ENABLED=1 go build -ldflags "-extldflags -static -X main.gitCommit=$RUNC_COMMIT" \
    -tags "apparmor seccomp netgo cgo static_build osusergo" -o /out/buildkit-runc .

# rootlesskit v3.2.0
FROM go AS rootlesskit
ARG ROOTLESSKIT_COMMIT=f0cc012b20fd6039fc0b73e83051a521a4690a2e
WORKDIR /src
RUN git init -q . \
    && git fetch -q --depth=1 https://github.com/rootless-containers/rootlesskit.git tag v3.2.0 \
    && git checkout -q "$ROOTLESSKIT_COMMIT" \
    && GOFLAGS=-mod=mod go get golang.org/x/net@v0.64.0
RUN GOFLAGS=-mod=mod go build -o /out/rootlesskit ./cmd/rootlesskit

FROM alpine:3.24@sha256:f59abe656b692d901e184be3445e084786602108599d2a51d229c0f5a48c71bf
RUN apk upgrade --no-cache \
    && apk add --no-cache fuse3 fuse-overlayfs git openssh openssl pigz shadow-uidmap xz
RUN adduser -D -u 1000 user \
    && mkdir -p /run/user/1000 /home/user/.local/tmp /home/user/.local/share/buildkit \
    && chown -R user /run/user/1000 /home/user \
    && echo user:100000:65536 | tee /etc/subuid >/etc/subgid
COPY --from=buildkit /out/ /usr/bin/
COPY --from=runc /out/ /usr/bin/
COPY --from=rootlesskit /out/ /usr/bin/
USER 1000:1000
ENV HOME=/home/user \
    USER=user \
    XDG_RUNTIME_DIR=/run/user/1000 \
    TMPDIR=/home/user/.local/tmp \
    BUILDKIT_HOST=unix:///run/user/1000/buildkit/buildkitd.sock
VOLUME /home/user/.local/share/buildkit
ENTRYPOINT ["rootlesskit", "buildkitd"]
