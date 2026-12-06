FROM oven/bun:1.4.5-slim@sha256:b780593f3e10918cbdaec3d5a08d52224b9198069a65eb47812085c2ec007643 AS bun

FROM node:22.23.5-bookworm-slim@sha256:be979e5523c76fa4d5ca4ebd3099078f220aa47ec39c48ad5b5df9314debd6eb AS deps
COPY --from=bun /usr/local/bin/bun /usr/local/bin/bun
RUN apt-get update \
    && apt-get install -y --no-install-recommends tini \
    && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production --ignore-scripts

FROM ghcr.io/puppeteer/puppeteer:25.19.0@sha256:ee4d05f4d7817c2cbb1bc3e3cf2dd9ff7a40ffc899a99bdcf56ecef95503fe45 AS renderer
USER root
WORKDIR /app
RUN set -eu; \
    shells="$(find /home/pptruser/.cache/puppeteer/chrome-headless-shell -path '*/chrome-headless-shell-linux64/chrome-headless-shell' -type f)"; \
    [ "$(printf '%s\n' "$shells" | grep -c .)" = 1 ]; \
    ln -s "$shells" /app/chrome-headless-shell
COPY --from=deps /usr/bin/tini-static /usr/bin/tini
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=9222 \
    BROWSER_RENDERER_WORK_DIR=/tmp/browser-renderer \
    BROWSER_RENDERER_CHROME=/app/chrome-headless-shell
COPY --from=deps /app/node_modules/ws ./node_modules/ws
COPY --from=deps /app/node_modules/mermaid/LICENSE /app/node_modules/mermaid/package.json ./node_modules/mermaid/
COPY --from=deps /app/node_modules/mermaid/dist/mermaid.min.js ./node_modules/mermaid/dist/
COPY --from=deps /app/node_modules/source-sans/TTF ./node_modules/source-sans/TTF
COPY --from=deps /app/node_modules/source-sans/LICENSE.md ./node_modules/source-sans/
COPY --from=deps /app/node_modules/source-code-pro/TTF ./node_modules/source-code-pro/TTF
COPY --from=deps /app/node_modules/source-code-pro/LICENSE.md ./node_modules/source-code-pro/
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/LICENSE_FONT ./node_modules/@expo-google-fonts/hanken-grotesk/
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/400Regular ./node_modules/@expo-google-fonts/hanken-grotesk/400Regular
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/400Regular_Italic ./node_modules/@expo-google-fonts/hanken-grotesk/400Regular_Italic
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/500Medium ./node_modules/@expo-google-fonts/hanken-grotesk/500Medium
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/500Medium_Italic ./node_modules/@expo-google-fonts/hanken-grotesk/500Medium_Italic
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/600SemiBold ./node_modules/@expo-google-fonts/hanken-grotesk/600SemiBold
COPY --from=deps /app/node_modules/@expo-google-fonts/hanken-grotesk/600SemiBold_Italic ./node_modules/@expo-google-fonts/hanken-grotesk/600SemiBold_Italic
COPY package.json ./
COPY src ./src
USER pptruser
EXPOSE 9222
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "src/server.mjs"]
