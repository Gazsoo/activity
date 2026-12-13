# Multi-stage build for Raspberry Pi 4 (linux/arm64) and x86_64
FROM node:22-alpine AS builder

WORKDIR /app

# Copy workspace manifests first for optimal Docker layer caching
COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

RUN npm ci

# Copy full source and build shared -> server -> client
COPY packages ./packages
COPY data ./data

RUN npm run build

# Prune dev dependencies for a lean runtime image
RUN npm prune --omit=dev

FROM node:22-alpine AS runtime

WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8080
ENV PACKS_DIR=/app/data/packs
ENV CUSTOM_PACKS_DIR=/app/data/custom-packs
ENV CLIENT_DIST_DIR=/app/packages/client/dist

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/packages/shared/package.json ./packages/shared/package.json
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/packages/server/package.json ./packages/server/package.json
COPY --from=builder /app/packages/server/dist ./packages/server/dist
COPY --from=builder /app/packages/client/dist ./packages/client/dist
COPY --from=builder /app/data ./data

RUN mkdir -p /app/data/custom-packs

EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD wget -qO- http://127.0.0.1:8080/api/health || exit 1

CMD ["node", "packages/server/dist/index.js"]
