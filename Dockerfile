# syntax=docker/dockerfile:1.7

FROM node:20-alpine AS base
WORKDIR /app

# Dependencies: this layer is reused until package.json or the lockfile changes.
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm \
    npm ci

# Dev: used by docker compose. Source is bind-mounted, so edits hot-reload.
FROM deps AS dev
COPY . .
EXPOSE 8080
CMD ["npm", "run", "dev", "--", "--host", "0.0.0.0", "--port", "8080"]


# # syntax=docker/dockerfile:1.7
# ARG NODE_VERSION=20-alpine

# FROM node:${NODE_VERSION} AS build
# WORKDIR /app
# COPY package.json package-lock.json ./
# RUN --mount=type=cache,target=/root/.npm npm ci
# COPY . .
# # Vite inlines VITE_* values at build time. Runtime env vars have no effect on the bundle.
# # Empty VITE_API_URL means same-origin /api, which the Ingress routes to the API.
# ARG VITE_API_URL=""
# ARG VITE_GITHUB_CLIENT_ID=""
# ENV VITE_API_URL=${VITE_API_URL} \
#     VITE_GITHUB_CLIENT_ID=${VITE_GITHUB_CLIENT_ID}
# RUN npm run build

# FROM node:${NODE_VERSION} AS runtime
# ARG SERVE_VERSION=14.2.4
# ENV NODE_ENV=production
# WORKDIR /app
# RUN --mount=type=cache,target=/root/.npm \
#     npm install -g serve@${SERVE_VERSION}
# COPY --from=build /app/dist ./dist
# USER node
# EXPOSE 8080
# CMD ["serve", "-s", "dist", "-l", "8080"]