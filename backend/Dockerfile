# syntax=docker/dockerfile:1

# ─────────────── deps + build ───────────────
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json tsconfig.build.json ./
COPY scripts ./scripts
COPY src ./src
RUN npm run build && npm prune --omit=dev

# ─────────────── runtime ───────────────
FROM node:22-alpine AS runtime
ENV NODE_ENV=production \
    APP_PORT=4000 \
    TZ=Asia/Tashkent
RUN apk add --no-cache ffmpeg tzdata tini
WORKDIR /app
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
COPY --chown=node:node package.json ./
COPY --chown=node:node docker-entrypoint.sh ./docker-entrypoint.sh
RUN chmod +x ./docker-entrypoint.sh \
    # /app/update-state: status published by the host agent (mounted read-only, root-owned);
    # /app/update-request: the one path the node user (uid 1000) writes, the "update now" request
    && mkdir -p /app/update-state /app/update-request && chown node:node /app/update-request
RUN mkdir -p /app/storage/website && chown node:node /app/storage/website
USER node
EXPOSE 4000
HEALTHCHECK --interval=15s --timeout=5s --start-period=40s --retries=5 \
  CMD wget -qO- http://127.0.0.1:4000/api/v1/health || exit 1
ENTRYPOINT ["/sbin/tini", "--", "./docker-entrypoint.sh"]
CMD ["node", "dist/main.js"]
