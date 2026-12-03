# Stage 1: Build Vite frontend and install production dependencies
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit --no-fund --legacy-peer-deps; else npm install --no-audit --no-fund --legacy-peer-deps; fi

COPY . .
RUN npm run build && npm prune --omit=dev --legacy-peer-deps

# Stage 2: Minimal production runtime (Node 22 native TypeScript strip-types)
FROM node:22-alpine AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3010

COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server ./server
COPY --from=builder /app/server.ts ./server.ts
COPY --from=builder /app/src/shared ./src/shared

RUN mkdir -p /app/data && chown -R node:node /app

USER node

EXPOSE 3010

HEALTHCHECK --interval=30s --timeout=5s --start-period=25s --retries=3 \
  CMD node -e "const p = process.env.PORT || 3010; fetch('http://127.0.0.1:' + p + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server.ts"]
