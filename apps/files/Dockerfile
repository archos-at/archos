FROM rust:1.100.1-slim-bookworm@sha256:e7e97f5b70b6b2ddad4aa07a235d2cf56863618ea254483aebf9e93fbac6f3bc AS builder
WORKDIR /build
RUN apt-get update \
    && apt-get install -y --no-install-recommends cmake make perl \
    && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY memory/Cargo.toml memory/Cargo.toml
COPY passages/Cargo.toml passages/Cargo.toml
COPY reader/Cargo.toml reader/Cargo.toml
COPY screening/Cargo.toml screening/Cargo.toml
COPY service/Cargo.toml service/Cargo.toml
COPY testing/Cargo.toml testing/Cargo.toml
RUN mkdir -p memory/src passages/src reader/src screening/src service/src service/migrations testing/src \
    && touch memory/src/lib.rs passages/src/lib.rs reader/src/lib.rs screening/src/lib.rs service/src/lib.rs testing/src/lib.rs \
    && echo 'fn main() {}' > service/src/main.rs \
    && cargo build --release --locked -p service --bin files \
    && rm -rf memory/src passages/src reader/src screening/src service/src service/migrations
COPY memory/src memory/src
COPY passages/src passages/src
COPY reader/src reader/src
COPY screening/src screening/src
COPY service/src service/src
COPY service/migrations service/migrations
RUN touch memory/src/lib.rs passages/src/lib.rs reader/src/lib.rs screening/src/lib.rs service/src/lib.rs service/src/main.rs \
    && cargo build --release --locked -p service --bin files

FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd AS runner
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA
ENV FILES_LISTEN=0.0.0.0:8700
COPY --from=builder /build/target/release/files /usr/local/bin/files
USER 65532:65532
EXPOSE 8700
CMD ["/usr/local/bin/files"]
