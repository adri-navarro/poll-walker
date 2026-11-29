FROM oven/bun:1-alpine AS builder

WORKDIR /app

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile

COPY index.html vite.config.ts tsconfig.json tsconfig.app.json tsconfig.server.json tsconfig.node.json ./
COPY public ./public
COPY src ./src
COPY server ./server
RUN bun run build

FROM oven/bun:1-alpine

WORKDIR /app

ENV NODE_ENV=production \
    PORT=3001 \
    HOST=0.0.0.0

COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production

COPY server ./server
COPY --from=builder /app/dist ./dist

RUN chown -R bun:bun /app

USER bun

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:${PORT}/api/health || exit 1

CMD ["bun", "server/index.ts"]
