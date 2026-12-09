# pwr-web images, built on Frontera by gwp_infra pwr/docker-compose.yml with
# this folder as the context. Three targets:
#
#   web    the Next.js standalone server on 3000
#   tools  the full dependency tree, for the MCP server over HTTP
#          (port 8080, the default command) and for migrations
#          (`node_modules/.bin/drizzle-kit migrate`). Commands call the
#          binaries directly. Node 26 ships without corepack, so the base stage installs pnpm with npm.
#   lake   tools plus ffmpeg, poppler and yt-dlp, for the lake indexer
#
# All three need DATABASE_URL at run time.
FROM node:26.14.0-bookworm-slim AS base
ENV NEXT_TELEMETRY_DISABLED=1
RUN npm install -g pnpm@12.26.0 && npm cache clean --force
WORKDIR /app

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm install --frozen-lockfile

FROM base AS tools
COPY --from=deps /app/node_modules ./node_modules
COPY . .
RUN chown -R node:node /app
USER node
EXPOSE 8080
CMD ["node_modules/.bin/tsx", "mcp/http.ts"]

# lake: the tools tree plus ffmpeg, poppler, Tesseract and yt-dlp, for the lake
# indexer (`node_modules/.bin/tsx lake/indexer-service.ts`). yt-dlp comes from
# its GitHub release rather than Debian, whose package lags YouTube changes.
FROM tools AS lake
USER root
RUN apt-get update \
  && apt-get install -y --no-install-recommends ffmpeg poppler-utils tesseract-ocr tesseract-ocr-eng python3 ca-certificates curl \
  && curl -fsSL https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp \
  && chmod 0755 /usr/local/bin/yt-dlp \
  && apt-get purge -y curl && apt-get autoremove -y && rm -rf /var/lib/apt/lists/*
USER node
CMD ["node_modules/.bin/tsx", "lake/indexer-service.ts"]

FROM base AS build
COPY --from=deps /app/node_modules ./node_modules
COPY . .
# lib/db/client.ts refuses to load without DATABASE_URL and the build imports
# it. Each page that queries is force-dynamic, so nothing connects. The value
# stays in this stage.
RUN DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build AUTH_SECRET=build-only pnpm build

FROM node:26.14.0-bookworm-slim AS web
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1 PORT=3000 HOSTNAME=0.0.0.0
WORKDIR /app
COPY --from=build --chown=node:node /app/.next/standalone ./
COPY --from=build --chown=node:node /app/.next/static ./.next/static
COPY --from=build --chown=node:node /app/public ./public
USER node
EXPOSE 3000
CMD ["node", "server.js"]
