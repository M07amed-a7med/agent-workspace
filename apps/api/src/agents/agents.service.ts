import { Injectable } from '@nestjs/common';
import { HarnessAgent } from '@ai-sdk/harness/agent';
import { createClaudeCode } from '@ai-sdk/harness-claude-code';
import { createPi } from '@ai-sdk/harness-pi';
import { getConfig } from '../config.js';
import type { HarnessId } from './catalog.js';

/** Appended to the agent's system prompt in every chat. */
export const AGENT_INSTRUCTIONS = `You are building a web app for the user inside a sandbox.
- The project is a Vite + React + TypeScript app in the current directory.
- Its dev server is already running on port 8080 with hot reload, and the user
  watches it in a live preview. Don't start another dev server or change the port.
- Add dependencies with pnpm (for example \`pnpm add zustand\`).
- Before writing code, state a short plan in two to four bullet points.
- If a choice that matters is unclear (a feature, storage, style), ask the
  user a question instead of guessing.
- Keep replies short. The user sees your tool calls and the live preview.`;

/**
 * The configured coding agents. A HarnessAgent only holds configuration, so
 * one per agent and model is created on first use and reused.
 */
@Injectable()
export class AgentsService {
  private readonly agents = new Map<string, HarnessAgent>();

  get(harness: HarnessId, model: string): HarnessAgent {
    const key = `${harness}:${model}`;
    let agent = this.agents.get(key);
    if (!agent) {
      agent = new HarnessAgent({
        harness: createHarness(harness),
        model,
        instructions: AGENT_INSTRUCTIONS,
        // Every agent works in /workspace/app, the starter app's folder.
        sandboxConfig: { workDir: 'app' },
      });
      this.agents.set(key, agent);
    }
    return agent;
  }
}

function createHarness(harness: HarnessId) {
  switch (harness) {
    // Claude Code runs inside the sandbox, behind a small bridge the harness
    // starts there (baked into the sandbox image).
    case 'claude-code':
      return createClaudeCode({
        auth: 'direct',
        env: {
          // Commands in the sandbox run as root. Claude Code only skips its
          // permission prompts as root when told it is inside a sandbox; the
          // container is the isolation boundary.
          IS_SANDBOX: '1',
          // Claude Code calls Anthropic through the key proxy. Its sandbox
          // only gets a placeholder key, which the proxy swaps for the real
          // one (see SandboxService's addRequestTransformations).
          ANTHROPIC_BASE_URL: getConfig().KEY_PROXY_SANDBOX_URL,
        },
        // Stops a runaway reply before it costs more than this.
        maxBudgetUsd: getConfig().MAX_TURN_COST_USD,
      });
    // Pi runs here in the API process and uses the sandbox only as its
    // filesystem and shell, so the API key never enters the sandbox.
    case 'pi':
      return createPi({ auth: 'anthropic' });
  }
}
