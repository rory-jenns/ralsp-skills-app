# # syntax=docker/dockerfile:1.7

# FROM node:20-alpine AS base
# WORKDIR /app

# # Dependencies: this layer is reused until package.json or the lockfile changes.
# FROM base AS deps
# COPY package.json package-lock.json ./
# RUN --mount=type=cache,target=/root/.npm \
#     npm ci

# # Check: lint, test, and build. Run in CI or with `docker build --target check .`
# FROM deps AS check
# COPY . .
# RUN npm run lint && npm run build

ARG NODE_VERSION=20-alpine

FROM docker.io/library/node:${NODE_VERSION} AS build
WORKDIR /app
COPY package*.json ./
RUN --mount=type=cache,target=/root/.npm npm ci
COPY . .
# Vite inlines VITE_* values at build time, so the API URL must be set here
ARG VITE_API_URL
ENV VITE_API_URL=${VITE_API_URL}
RUN npm run build

FROM docker.io/library/node:${NODE_VERSION}
ARG SERVE_VERSION=14.2.4
ENV NODE_ENV=production
WORKDIR /app
RUN --mount=type=cache,target=/root/.npm npm install -g serve@${SERVE_VERSION}
COPY --from=build /app/dist ./dist
USER node
EXPOSE 8080
CMD ["serve", "-s", "dist", "-l", "8080"]