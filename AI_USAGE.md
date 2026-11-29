# How I used AI

**Tool:** Claude Code (Claude Opus 5.5) in the Claude desktop app, including its built-in browser.

**How I worked with it**

- **Planning.** I gave it the brief and it proposed a plan with one commit per feature. I cut the plan to about 16 commits and asked for the simplest design that meets every must-have.
- **One commit at a time.** For each commit, it:
  - wrote the code and the tests;
  - ran lint, the type checks and the tests;
  - tried the feature in the browser with real agent turns;
  - pushed and checked CI;
  - explained what changed, how it works, and how to check it myself.
- **Reading the libraries.** Before relying on a library, it read its installed source: the AI SDK harness, the Claude Code bridge, `resumable-stream`, the OpenSandbox SDK. That's how we found, for example:
  - how a question pauses a turn, and how a tool result continues it;
  - why Pi rejects text that follows an image;
  - where Claude Code's cost figure comes from.

**Where it helped**

- **Reading unfamiliar internals quickly.** Several features work because it found the library's intended path, for example `consumeSseStream`, `sendAutomaticallyWhen`, and the harness abort.
- **Testing in the real app, not only in unit tests.** It stopped a turn mid-tool-call, reloaded mid-answer, sent SIGTERM to the API mid-turn, answered agent questions, and dropped attachments in, all with Claude Code and Pi.
- **Finding problems while testing:**
  - The message list jumped to an old message.
  - A spinner kept saying "Thinking" after a stop.
  - A background refresh failure replaced the whole chat with an error.
  - Claude Code's own cost was about 10× too high for Haiku 5.5.

**Where it got in the way**

- **First versions needed rework after live tests.** Examples: status lines that broke the message scroller, and trusting the agent's reported cost.
- **It leans towards more code than needed.** I asked for fewer, simpler commits.
- **Some knowledge was stale.** Model prices came from the live pricing page, not from its memory.
- **Long sessions were slow at times.**
