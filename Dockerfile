# syntax=docker/dockerfile:1.7

FROM node:20-alpine AS base
WORKDIR /app

# Dependencies: this layer is reused until package.json or the lockfile changes.
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

# Dev: used by docker compose. No source is copied in: docker-compose.yml bind-mounts
# the project at /app, so Vite serves the live files and hot-reloads on save.
# node_modules comes from the deps layer (via the web_node_modules volume), not the host.
FROM deps AS dev
EXPOSE 8080
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "8080"]
