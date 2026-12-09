# syntax=docker/dockerfile:1.7

FROM node:20-alpine AS base
WORKDIR /app

# Dependencies: this layer is reused until package.json or the lockfile changes.
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

# Check: lint, test, and build. Run in CI or with `docker build --target check .`
FROM deps AS check
COPY . .
RUN npm run lint && npm run build

# Prod: static files served by nginx, matching the Netlify output.
FROM docker.io/nginx/nginx-unprivileged:alpine-perl
COPY --from=check  /app/dist /usr/share/nginx/html
EXPOSE 8080