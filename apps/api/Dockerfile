# The NestJS API. Built from the repo root by docker-compose.yml.
FROM node:24.22.3-bookworm-slim AS build
# pnpm through Corepack, in the version "packageManager" in package.json names.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm
WORKDIR /repo

# The manifests first, so the install is cached until dependencies change.
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter api

COPY apps/api apps/api
RUN pnpm --filter api build
# A node_modules with the production dependencies only.
RUN pnpm --filter api deploy --prod /deploy

FROM node:24.22.3-bookworm-slim
ENV NODE_ENV=production
# In a container, listen on its network. Run on a machine, the API listens on
# 127.0.0.1 only (see HOST in src/config.ts).
ENV HOST=0.0.0.0
WORKDIR /app
# What the API runs: its dependencies, the build and the SQL migrations.
COPY --from=build /deploy/package.json ./
COPY --from=build /deploy/node_modules ./node_modules
COPY --from=build /repo/apps/api/dist ./dist
COPY --from=build /repo/apps/api/drizzle ./drizzle
USER node
EXPOSE 4000
CMD ["node", "dist/main.js"]
