FROM rust:1.100.1-slim-bookworm AS builder
WORKDIR /build
RUN apt-get update \
    && apt-get install -y --no-install-recommends cmake make perl \
    && rm -rf /var/lib/apt/lists/*
COPY Cargo.toml Cargo.lock rust-toolchain.toml ./
COPY reader/Cargo.toml reader/Cargo.toml
COPY service/Cargo.toml service/Cargo.toml
RUN mkdir -p reader/src service/src service/migrations \
    && touch reader/src/lib.rs service/src/lib.rs \
    && echo 'fn main() {}' > service/src/main.rs \
    && cargo build --release --locked -p service --bin files \
    && rm -rf reader/src service/src service/migrations
COPY reader/src reader/src
COPY service/src service/src
COPY service/migrations service/migrations
RUN touch reader/src/lib.rs service/src/lib.rs service/src/main.rs \
    && cargo build --release --locked -p service --bin files

FROM gcr.io/distroless/cc-debian12:nonroot AS runner
ARG GIT_SHA=""
ENV GIT_SHA=$GIT_SHA
ENV FILES_LISTEN=0.0.0.0:8700
COPY --from=builder /build/target/release/files /usr/local/bin/files
USER 65532:65532
EXPOSE 8700
CMD ["/usr/local/bin/files"]
