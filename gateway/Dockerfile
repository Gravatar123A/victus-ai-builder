# syntax=docker/dockerfile:1
# Victus AI Gateway image.
#
# Build context is the REPO ROOT (see docker-compose.yml) so the gateway image can also carry the
# shared `spec/` schema and `prompts/` contract it loads verbatim at runtime.
#
#   docker build -f gateway/Dockerfile -t victus-ai-gateway .

# ---------------------------------------------------------------- build stage
FROM node:22-alpine AS build
WORKDIR /app
COPY gateway/package.json gateway/package-lock.json ./
RUN npm ci
COPY gateway/tsconfig.json ./
COPY gateway/src ./src
RUN npm run build && npm prune --omit=dev

# ---------------------------------------------------------------- runtime stage
FROM node:22-alpine AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN addgroup -S victus && adduser -S victus -G victus

COPY --from=build /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY gateway/package.json ./
# `migrate()` reads schema.sql next to the compiled file.
COPY gateway/src/store/schema.sql ./dist/store/schema.sql
# The DSL schema + prompt library are read from disk, not bundled.
COPY spec ./spec
COPY prompts ./prompts

ENV PROMPTS_DIR=/app/prompts \
    BUILD_DSL_SCHEMA=/app/spec/build-dsl.v1.schema.json \
    PORT=8080

USER victus
EXPOSE 8080

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8080)+'/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "dist/index.js"]
