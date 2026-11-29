# The web app: built with Vite, served by nginx, which also forwards /api to
# the API container. Built from the repo root by docker-compose.yml.
FROM node:24.22.3-bookworm-slim AS build
# pnpm through Corepack, in the version "packageManager" in package.json names.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
WORKDIR /repo

# The manifests first, so the install is cached until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/web/package.json apps/web/
RUN pnpm install --frozen-lockfile --filter web

COPY apps/web apps/web
RUN pnpm --filter web build

FROM nginx:1.30.8-alpine
COPY apps/web/nginx.conf /etc/nginx/conf.d/default.conf
COPY --from=build /repo/apps/web/dist /usr/share/nginx/html
