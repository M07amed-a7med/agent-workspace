# Agent Workspace

Chat with a real coding agent that builds an app inside its own sandbox, and watch the result live.

Built with React (Vite), NestJS, the AI SDK harness and OpenSandbox.

> Work in progress. The full setup guide, architecture and decisions come with the final docs.

## Requirements

- Node 24. Run `nvm use` to pick the version in `.nvmrc`.
- pnpm through Corepack: `corepack enable pnpm`.

## Run it

```bash
cp .env.example .env
pnpm install
pnpm dev
```

- Web app: http://localhost:5173
- API health check: http://localhost:4000/api/health

## Layout

| Path       | What it is                                |
| ---------- | ----------------------------------------- |
| `apps/api` | NestJS API: chats, agent turns, sandboxes |
| `apps/web` | React app: chat UI and workspace panel    |

## Checks

```bash
pnpm lint
pnpm build
pnpm test
```
