# Decisions

## Trade-offs

**Two agents, run two different ways.** Claude Code runs inside the sandbox, behind the harness's bridge. Its setup is baked into the sandbox image, so a new chat's agent is ready in 2.3 s instead of 129 s. Pi runs inside the API process and uses the sandbox only as its filesystem and shell, through our adapter. That keeps the API key out of Pi's sandbox. Codex was skipped (it needs an OpenAI key), and OpenCode wasn't tried.

**The sandbox adapter is the core.** [`opensandbox-session.ts`](apps/api/src/sandbox/opensandbox-session.ts) implements the harness's network sandbox session on the OpenSandbox SDK: commands (with streamed output and kill), files, ports, stop (pause) and destroy. All sandboxes share one HTTP connection pool. The bridge keeps a request open for as long as it runs, so a pool per sandbox could never close, and a turn hung until this changed.

**One sandbox per chat**, made on its first message, renewed for 6 hours by each turn, and deleted with the chat. If it disappears (expired, Docker restarted), the next message starts a fresh sandbox and a fresh agent session, and the old files are lost.

**Everything runs in Docker Compose**, from one file, so a clean machine needs only Docker. `pnpm dev` runs the API and web app on the host instead, for hot reload. Docker publishes the sandboxes' ports on the host's 127.0.0.1 only, which a container can't reach, so the API container goes through the OpenSandbox server's proxy (`useServerProxy`). OpenSandbox has deprecated that path in favour of its ingress gateway, which only its Kubernetes runtime has. The sandboxes get their own Docker network, which only the OpenSandbox server shares, so the server now requires an API key.

**Agent memory.** After each turn the agent session is detached, and its resume state is saved on the chat row; the API never returns it. The next turn resumes it, including a turn paused on a question.

**Streaming.** Each turn is one SSE stream of AI SDK UI message chunks. A server-side copy of it keeps the turn running if the browser leaves, and feeds `resumable-stream`. The process running the turn keeps the chunks, Redis carries resume requests and a "running" key, and a reloaded page replays the reply, then follows it live.

**Stop** is an API call that aborts the turn on the server: `useChat`'s `stop()` would only close the browser's connection. The partial reply is saved. Shutdown stops turns the same way, so a restart keeps them.

**Questions** use the harness's `askUserQuestions`. The turn pauses; the answer goes back as a tool result (`addToolOutput`, `sendAutomaticallyWhen`), and that continues the same turn and reply.

**Cost** is computed the same way for both agents: tokens × the published prices. Claude Code reports its own cost, but its price table lags: $0.042 for a Haiku 5.5 turn that costs $0.0048 at list price.

**Attachments** travel inline as data URLs, and the API accepts nothing else, so it never fetches a URL a client sends. They are saved with the message and copied into the sandbox. Images also reach the model inline; other files are named in the prompt, since the harnesses accept only text and images.

**Data.** Chats and messages live in Postgres (Drizzle). Messages keep the AI SDK UIMessage shape, so a reload shows exactly what streamed. Migrations run when the API starts.

## Not done, or not fully

- **The API key in Claude Code's sandbox.** The harness forwards it to Claude Code. OpenSandbox's credential vault could broker it instead (keys-out-of-sandbox stretch goal: done for Pi only).
- **Fast first reply** (stretch goal): only the prebuilt image is done. Without a warm sandbox pool, a new sandbox takes 1–2 s and a new chat's first token 3–8 s; follow-ups take 2–4 s (numbers in the README).
- **One API instance only.** Stop and the one-turn-per-chat check use a map in the process's memory.
- **Tokens and cost** (stretch goal): done, with two estimates. The price table counts every cache write as a 5-minute one, and uses Haiku 5.5's prices for prompts under 100K tokens.
- **Worked time:** a reply continued after a question shows only the time after the answer, and a failed turn shows no time.
- **Switching agents:** after the first message only the model can change, not the agent.
- **File tree:** it reloads after each turn, not after each edit.
- **Attachments are stored as base64 in Postgres.** Fine here, but they belong in object storage.
- **No sign-in or multiple users.** Every port, the sandboxes' included, is published on 127.0.0.1 only, so other machines can't reach the app.
- **Sandboxes can reach each other and this machine.** They share their network with each other and with the OpenSandbox server, which needs its key. With Docker Desktop, `host.docker.internal` also leads them to the host's 127.0.0.1, where the web app forwards /api to the API.

## With another week

1. Keep the key out of Claude Code's sandbox (credential vault), and deny outbound traffic by default, to other sandboxes and the host too.
2. A warm pool of sandboxes, and warming one up when the user starts typing, to reach a sandbox in under 1 s and a first token in under 2 s.
3. Stop idle sandboxes, keep files and sessions in object storage (MinIO), and time out unanswered questions.
4. Move the running-turn registry to Redis, so stop and the 409 work across instances (see [docs/CLOUD.md](docs/CLOUD.md)).
5. Worked time across a paused turn, a third agent (OpenCode), and an ops page for sandboxes.
