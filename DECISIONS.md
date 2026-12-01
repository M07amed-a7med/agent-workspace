# Decisions

## Trade-offs

**Two agents, run two ways.** Claude Code runs inside the sandbox, behind the harness's bridge. Its setup is baked into the sandbox image, so a new chat's agent starts in 2.3 s instead of 129 s. Pi runs in the API process and uses the sandbox only as its filesystem and shell, through our adapter. Codex was skipped (it needs an OpenAI key), and OpenCode wasn't tried.

**The API key stays out of the sandboxes.** Pi runs outside them. Claude Code's sandbox gets only a placeholder: the adapter implements the harness's `addRequestTransformations`, so the harness hands the API the rule "swap this placeholder for the key", and the key proxy ([`infra/key-proxy`](infra/key-proxy/key-proxy.mjs)), Claude Code's `ANTHROPIC_BASE_URL`, applies it on the way to Anthropic. It forwards only to Anthropic and takes rules only from the API. Before, the real key sat in the bridge's start config inside the sandbox. OpenSandbox's credential vault would do this with an HTTPS-intercepting sidecar per sandbox, but in Docker mode it needs Docker's default bridge network rather than the sandboxes' own, and on Docker Desktop the sidecar didn't become ready in time.

**The sandbox adapter is the core.** [`opensandbox-session.ts`](apps/api/src/sandbox/opensandbox-session.ts) implements the harness's network sandbox session on the OpenSandbox SDK: commands (with streamed output and kill), files, ports, stop and destroy. All sandboxes share one HTTP connection pool: the bridge holds a request open while it runs, so a pool per sandbox could never close.

**One sandbox per chat**, made on its first message, renewed for 6 hours by each turn, and deleted with the chat. If it disappears, the next message starts a fresh sandbox and agent session, and the old files are lost.

**Docker Compose runs everything**, so a clean machine needs only Docker; `pnpm dev` runs the API and web app on the host for hot reload. The API container can't reach the sandbox ports published on the host's 127.0.0.1, so it goes through the OpenSandbox server's proxy (`useServerProxy`, deprecated in favour of an ingress gateway that only the Kubernetes runtime has). The sandboxes' own Docker network is shared only with that server and the key proxy, so both require the API's internal key.

**Agent memory.** After each turn the agent session is detached and its resume state saved on the chat row; the API never returns it. The next turn resumes it, including a turn paused on a question.

**Streaming, stop and questions.** Each turn is one SSE stream of UI message chunks. A server-side copy keeps the turn running if the browser leaves and feeds `resumable-stream` (Redis carries resume requests). Stop aborts the turn on the server, since `useChat`'s `stop()` only closes the browser's connection; the partial reply is saved, and shutdown stops turns the same way. A question pauses the turn; the answer returns as a tool result (`addToolOutput`, `sendAutomaticallyWhen`) and continues the same reply.

**Cost** is tokens × the published prices, for both agents. Claude Code's own figure lags: $0.042 for a Haiku 5.5 turn that costs $0.0048.

**Attachments** travel inline as data URLs (the API never fetches a client's URL) and are copied into the sandbox; images also reach the model.

## Not done, or not fully

- **Spending through the key proxy.** Code in Claude Code's sandbox can't read the key, but it holds the placeholder, so it can still make calls through the proxy. Claude Code's own turns stop at $1; such calls have no cap.
- **Fast first reply:** only the prebuilt image. Without a warm pool, a new sandbox takes 1–2 s and a new chat's first token 3–8 s.
- **Questions with Pi:** Pi's harness has no question tool, so Pi asks in plain text and the user answers with a normal message.
- **One API instance only:** stop and the one-turn-per-chat check use a map in the process's memory.
- **Cost estimates:** every cache write is priced as a 5-minute one, and Haiku 5.5 at its prices for prompts under 100K tokens.
- **Switching agents:** after the first message only the model can change.
- **Files:** the tree reloads after each turn, not after each edit. Attachments are base64 in Postgres; they belong in object storage.
- **No sign-in.** Every port is published on 127.0.0.1 only, so other machines can't reach the app. **Sandboxes can reach each other and this machine:** with Docker Desktop, `host.docker.internal` leads to the host's 127.0.0.1.

## With another week

1. Deny outbound traffic by default, and cap what each sandbox can spend through the key proxy.
2. A warm pool of sandboxes, warmed when the user starts typing: a sandbox in under 1 s, a first token in under 2 s.
3. Stop idle sandboxes, keep files and sessions in object storage (MinIO), and time out unanswered questions.
4. Move the running-turn registry to Redis, so stop and the 409 work across instances (see [docs/CLOUD.md](docs/CLOUD.md)).
5. A third agent (OpenCode), and an ops page for sandboxes.
