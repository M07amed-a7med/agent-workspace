# Agent Workspace

Chat with a real coding agent that builds an app inside its own sandbox, and watch the result live.

Built with React (Vite), NestJS, the AI SDK harness and OpenSandbox.

> Work in progress. The full setup guide, architecture and decisions come with the final docs.

## Requirements

- Node 24. Run `nvm use` to pick the version in `.nvmrc`.
- pnpm through Corepack: `corepack enable pnpm`.
- Docker, running.

## Run it

```bash
cp .env.example .env
pnpm install
pnpm dev
```

`pnpm dev` starts Postgres, Redis and the OpenSandbox server with Docker Compose, waits until they are healthy, then starts the API and the web app.

- Web app: http://localhost:5173
- API health check: http://localhost:4000/api/health
- OpenSandbox server: http://localhost:8090/health

Stop the infrastructure with `pnpm infra:down`.

## Layout

| Path       | What it is                                |
| ---------- | ----------------------------------------- |
| `apps/api` | NestJS API: chats, agent turns, sandboxes |
| `apps/web` | React app: chat UI and workspace panel    |
| `infra`    | Config for the local infrastructure       |

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm test
```

These need the local infrastructure running (`pnpm infra:up`):

```bash
# The OpenSandbox adapter against a real sandbox
pnpm --filter api test:live

# One real Claude Code turn inside a sandbox (needs ANTHROPIC_API_KEY in .env)
pnpm --filter api smoke:claude
```
