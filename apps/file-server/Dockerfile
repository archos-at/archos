# The program for a NAS or any server with containers: no shell, no root, nothing writable but /data.
# `task file-server:image` builds the program first; this only wraps it.
FROM gcr.io/distroless/cc-debian13:nonroot@sha256:147226966a55b5d45e282d5c504872f2b0abcc2ef2a3a7eba44f8e175f872bdd
ARG PROGRAM
COPY --chmod=755 ${PROGRAM} /file-server
COPY --chown=65532:65532 build/container/data /data
ENV FILE_SERVER_DATA=/data
VOLUME /data
USER 65532:65532
ENTRYPOINT ["/file-server"]
CMD ["container"]
HEALTHCHECK --interval=60s --timeout=20s --start-period=60s CMD ["/file-server", "status", "--json"]
