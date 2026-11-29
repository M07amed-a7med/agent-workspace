#!/bin/sh
# The sandbox's main process. Keeps the app's dev server running on port 8080,
# which the workspace shows as the live preview, and restarts it whenever it
# stops (for example while the agent is changing dependencies).
# Output goes to /tmp/dev-server.log.
while true; do
  if [ -f /workspace/app/package.json ]; then
    echo "[sandbox-dev-server] starting $(date -u +%H:%M:%S)" >> /tmp/dev-server.log
    (cd /workspace/app && pnpm dev) >> /tmp/dev-server.log 2>&1
  fi
  sleep 2
done
