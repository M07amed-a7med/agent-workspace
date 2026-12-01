# Every chat's sandbox starts from this image. Build it with `pnpm sandbox:image`
# (pnpm dev does it for you). No secrets are ever added to it.
FROM node:24.22.3-bookworm-slim

# Tools the agents use in their commands: git; procps (ps, kill) to manage
# processes; python3 and file, which Claude Code reaches for to edit and
# inspect files. Without them those commands fail and the agent has to retry.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates file git procps python3 \
 && rm -rf /var/lib/apt/lists/*

# pnpm through Corepack, downloaded now so sandboxes never have to fetch it.
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0
RUN corepack enable pnpm && corepack install --global pnpm@12.23.0

# Run the coding agents' one-time sandbox setup now, instead of in every new
# sandbox. The harness then finds its marker file and skips the ~2 minute
# install. The versions come from apps/api/package.json (see build.mjs).
ARG HARNESS_VERSION
ARG HARNESS_CLAUDE_CODE_VERSION
COPY bake-agent-setup.mjs /tmp/bake/
RUN cd /tmp/bake \
 && echo '{ "private": true }' > package.json \
 && npm install --no-audit --no-fund --loglevel=error \
      "@ai-sdk/harness@${HARNESS_VERSION}" \
      "@ai-sdk/harness-claude-code@${HARNESS_CLAUDE_CODE_VERSION}" \
 && node bake-agent-setup.mjs \
 && rm -rf /tmp/bake /root/.npm

# The starter app every chat begins with, dependencies already installed.
COPY starter/ /workspace/app/
RUN cd /workspace/app && pnpm install --frozen-lockfile

# Keeps the app's dev server running on port 8080 for the live preview.
COPY dev-server.sh /usr/local/bin/sandbox-dev-server

WORKDIR /workspace
CMD ["sandbox-dev-server"]
