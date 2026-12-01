# The key proxy (key-proxy.mjs): plain Node, no dependencies. The same base
# image as the sandboxes, so it's usually already on the machine.
FROM node:24.22.3-bookworm-slim

WORKDIR /app
COPY key-proxy.mjs ./

USER node
EXPOSE 8095
CMD ["node", "key-proxy.mjs"]
