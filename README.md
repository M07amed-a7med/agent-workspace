# Agent Workspace

Chat with a real coding agent, Claude Code or Pi, that builds a web app inside its own sandbox, and watch the app take shape in a live preview.

![A chat with Claude Code next to the live preview of the app it built](docs/screenshot.jpg)

React (Vite) with shadcn/ui and AI Elements, a NestJS API, the AI SDK harness, OpenSandbox on Docker, Postgres and Redis.

## Set up (under 10 minutes)

You need Docker (running) and an Anthropic API key.

```bash
cp .env.example .env
```

In `.env`, put your Anthropic key in `ANTHROPIC_API_KEY`, and a random string in `OPEN_SANDBOX_API_KEY` (`openssl rand -hex 32` makes one). Then:

```bash
docker compose up --build --wait
```

Then open http://localhost:5173.

That one command builds and starts everything in containers, from [docker-compose.yml](docker-compose.yml): Postgres, Redis, the OpenSandbox server, the key proxy, the sandbox image, the API, and the web app behind nginx. It returns once they're all healthy. The first run builds the images, mostly the sandbox image: on a clean GitHub Actions machine it took 1 m 22 s. Later runs start in seconds. `docker compose down` stops it.

### For development, with hot reload

You also need Node 24 (`nvm use` picks the version in `.nvmrc`) and pnpm through Corepack (`corepack enable pnpm`).

```bash
pnpm install
pnpm dev
```

`pnpm dev` uses the same compose file for the infrastructure only:

1. It stops the API and web containers, if they're running.
2. It starts Postgres, Redis, the OpenSandbox server and the key proxy, and waits until they're healthy.
3. It builds the sandbox image when its inputs have changed.
4. It runs the API on port 4000 and the web app on 5173 on this machine, and reloads them on save.

## What's done

**Must-haves: all of them.**

| Must-have                                      | How                                                                                                               |
| ---------------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| Create, open, rename and delete chats          | Sidebar; deleting a chat also deletes its sandbox                                                                 |
| Nothing lost on reload or API restart          | Chats and messages in Postgres; a restart mid-turn saves the reply so far                                         |
| Agent and model per chat                       | Picker in the chat header (Claude Code or Pi; Sonnet, Opus or Haiku 5.5)                                          |
| Text, reasoning and tool calls stream          | AI Elements: message, trace, code block; collapsible tool rows                                                    |
| Stop keeps the partial answer                  | The API aborts the turn; the reply ends with "Stopped"                                                            |
| A refresh mid-answer resumes                   | `resumable-stream` with Redis; `useChat({ resume: true })`                                                        |
| Agent questions inline                         | The harness's `askUserQuestions` as a form; answering continues the turn. Claude Code only: Pi asks in plain text |
| One sandbox per chat, on the harness interface | [`opensandbox-session.ts`](apps/api/src/sandbox/opensandbox-session.ts)                                           |
| Follow-ups continue the same session           | The agent session's resume state is saved on the chat                                                             |
| Sandbox status                                 | None, starting, ready or error, in the workspace panel (on narrow screens, on the button that opens it)           |
| File tree and read-only viewer                 | Files tab; paths can't leave the project folder                                                                   |
| Live preview                                   | Preview tab: the sandbox's Vite dev server, with hot reload                                                       |
| Attach an image or file                        | Paperclip, paste or drop; saved in the sandbox, images also shown to the agent                                    |

**Stretch goals**

| Stretch goal                 | State                                                                                                                                               |
| ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Tokens and cost              | Per reply, behind one icon, priced from a per-model table; hover for input, cache reads and writes, output and cost. The chat's total in its header |
| "Worked for…"                | Per reply, stopped and failed ones included. A reply paused on a question counts the work before and after it, not the wait                         |
| Cloud-ready                  | [docs/CLOUD.md](docs/CLOUD.md)                                                                                                                      |
| Fast first reply             | Partly: a prebuilt sandbox image with the agent's setup baked in. No warm pool                                                                      |
| Keys never enter the sandbox | Yes. Pi runs outside the sandbox. Claude Code's sandbox gets a placeholder key, and the key proxy puts the real one into its requests               |

**Edge cases tried by hand, with real agents**

- Stopping in the middle of a tool call.
- Reloading mid-answer, and while a question waits for its answer.
- Sending the API a SIGTERM mid-turn: the reply so far is saved, and the agent remembers what it was doing.
- Killing a chat's sandbox container: the next message starts a new sandbox, with a fresh agent session.
- A turn that fails (the OpenSandbox server stopped): the reply says why and how long it ran, also after a reload.
- Answering a question a while after it was asked: the reply's time adds the work before the question and after the answer, without the wait.

What's missing and why: [DECISIONS.md](DECISIONS.md).

## Architecture

```text
Browser (React, useChat, AI Elements)
  │  HTTP + Server-Sent Events                       ┌───────────────────────────────┐
  ▼                                                  │ OpenSandbox container per chat│
NestJS API ── OpenSandbox server (Docker runtime) ──▶│ /workspace/app: Vite app      │
  │  chats · turns · files · preview                 │ dev server :8080 ◀── preview  │
  │  Pi runs here, in the API process                │ Claude Code + harness bridge  │
  ├── Postgres: chats, messages, agent sessions      │ and a placeholder API key     │
  ├── Redis: resumable reply streams                 └───────────────┬───────────────┘
  ├── Key proxy: puts the real key in ◀──────────────────────────────┘
  │     └── Anthropic API: Claude Code's calls
  └── Anthropic API: Pi's calls
```

**How the API reaches a sandbox.** Docker publishes each sandbox's ports on this machine's 127.0.0.1, where the browser opens the preview. Run on this machine (`pnpm dev`), the API uses those ports too. In its container, 127.0.0.1 is the container itself, so the API goes through the OpenSandbox server instead, which reaches the sandboxes on their own Docker network.

**How the key stays out of Claude Code's sandbox.** Claude Code calls Anthropic through the key proxy ([`infra/key-proxy`](infra/key-proxy/key-proxy.mjs)), with a placeholder as its API key. Because the adapter implements the harness's `addRequestTransformations`, the harness puts only the placeholder in the sandbox and gives the API a rule: swap this placeholder for the real key. The API sends the rule to the proxy, which applies it as it forwards each request to Anthropic. Without this, the harness forwards the real key, and it ends up on disk in the sandbox, in the bridge's start config.

**A turn, step by step** ([`turns.service.ts`](apps/api/src/turns/turns.service.ts)):

1. The browser posts only the newest message to `POST /api/chats/:id/messages`, because the agent keeps its own history. The API saves it.
2. The API connects to the chat's sandbox, or creates one, and streams its status to the browser.
3. Attachments are copied into the sandbox. The harness agent resumes the chat's session in that sandbox and streams the reply as AI SDK UI message chunks over Server-Sent Events.
4. A copy of the stream runs through Redis, so a reloaded page can pick it up. It also keeps the turn running if the browser leaves.
5. At the end, the agent session is detached and its resume state saved. The reply is saved together with its timing, tokens and cost.

| Path                      | What it is                                                              |
| ------------------------- | ----------------------------------------------------------------------- |
| `apps/api/src/sandbox`    | The harness sandbox interface on OpenSandbox, and the sandbox lifecycle |
| `apps/api/src/turns`      | Agent turns: streaming, stop, attachments, usage                        |
| `apps/api/src/agents`     | The agents and models on offer, and how each harness is set up          |
| `apps/api/src/streams`    | Resumable streams with Redis                                            |
| `apps/api/src/files`      | The read-only file browser                                              |
| `apps/web/src/components` | The chat (`chat/`), the workspace panel, the pickers                    |
| `apps/*/Dockerfile`       | The API and web images; `docker-compose.yml` runs them                  |
| `infra`                   | The OpenSandbox server's config, the sandbox image, and the key proxy   |

## Numbers

**How they were measured.** The script [`scripts/measure.ts`](apps/api/scripts/measure.ts) (`pnpm --filter api measure`) runs against the running API.

- Each run creates a chat, which gets a new sandbox, and sends two small coding tasks: "Add a button to src/App.tsx that counts clicks. Keep the change small.", then "Make that button blue."
- The API records each turn's timings and token usage with the reply, and the script reads them back.
- Medians of 2 runs per agent and model, on an Apple M5 with 24 GB, and Docker Desktop with 11 CPUs and 7.7 GB, with `pnpm dev`. The images were already pulled. The measurement itself cost $0.09.
- With everything in Docker, where the API goes through the OpenSandbox server, single turns took about as long: a new Claude Code chat on Sonnet 5.5 had its sandbox ready in 1.6 s and its first token at 6.5 s, and its follow-up took 5.7 s.

| Agent · model            | Turn      | Sandbox ready | First token | Whole turn | Tokens | Cost    |
| ------------------------ | --------- | ------------- | ----------- | ---------- | ------ | ------- |
| Claude Code · Sonnet 5.5 | new chat  | 1.1 s         | 5.5 s       | 10.1 s     | 56.1k  | $0.018  |
|                          | follow-up | 0.1 s         | 2.8 s       | 5.7 s      | 38.5k  | $0.007  |
| Claude Code · Haiku 5.5  | new chat  | 2.0 s         | 8.0 s       | 13.8 s     | 69.2k  | $0.002  |
|                          | follow-up | 0.1 s         | 4.0 s       | 10.3 s     | 83.7k  | $0.0015 |
| Pi · Sonnet 5.5          | new chat  | 1.7 s         | 3.3 s       | 8.5 s      | 8.0k   | $0.008  |
|                          | follow-up | 0.1 s         | 2.0 s       | 5.3 s      | 6.1k   | $0.008  |
| Pi · Haiku 5.5           | new chat  | 1.8 s         | 4.5 s       | 8.6 s      | 8.4k   | $0.0005 |
|                          | follow-up | 0.1 s         | 2.7 s       | 6.3 s      | 10.2k  | $0.0006 |

**What the columns mean**

- **Sandbox ready:** from the message reaching the API until the chat's sandbox can be used. A new sandbox takes 1–2 s; reconnecting to a running one takes 0.1 s. On a new machine the first sandbox also waits for the image to download.
- **First token:** from the message reaching the API until the first streamed text, thinking or tool call. For a new chat this includes starting the sandbox and the agent; follow-ups take 2–4 s. The brief's targets (under 2 s, and under 1 s for the sandbox) aren't met without a warm pool: see [DECISIONS.md](DECISIONS.md).
- **Cost:** tokens times the published per-model prices in [`usage.ts`](apps/api/src/turns/usage.ts).
  - Claude Code sends 40–80k tokens a turn (its system prompt, its tools, and several model calls); Pi sends 6–14k.
  - So on Sonnet 5.5 a Claude Code turn costs 1–2 cents and a Pi turn under 1 cent. On Haiku 5.5, both cost a fraction of a cent.
- **The prebuilt image:** baking the agents' setup into the sandbox image made Claude Code's first session start in 2.3 s instead of 129 s (measured with `pnpm --filter api smoke:claude`).

## Checks

```bash
pnpm lint
pnpm typecheck
pnpm build
pnpm test          # the key proxy's and the unit tests, then end-to-end tests against Postgres and Redis
```

The end-to-end tests run the real API, database and streams with a scripted agent in place of Claude Code. GitHub Actions runs all of this on every push. On clean Linux machines, it also runs the live sandbox tests below, and starts everything with `docker compose up --build --wait` to send one turn through the containers.

With the infrastructure running (`pnpm infra:up && pnpm sandbox:image`), two more checks run in real sandboxes:

```bash
pnpm --filter api test:live      # the sandbox adapter, directly and through the OpenSandbox server, and the image
pnpm --filter api smoke:claude   # one real Claude Code turn (needs the API key)
```

The API applies pending database migrations when it starts. After changing [`schema.ts`](apps/api/src/database/schema.ts), run `pnpm --filter api db:generate`.

## More

- [DECISIONS.md](DECISIONS.md): trade-offs, what's not done, the next week
- [docs/CLOUD.md](docs/CLOUD.md): running it on AWS or GCP
- [AI_USAGE.md](AI_USAGE.md): how I used AI
