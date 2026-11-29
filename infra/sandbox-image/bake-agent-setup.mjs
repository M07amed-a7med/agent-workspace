// Runs during `docker build`: applies the coding agents' one-time sandbox
// setup (for Claude Code: its bridge and dependencies) inside the image.
//
// The harness writes a marker file when this setup succeeds, and skips the
// setup in any sandbox that already has the marker. Baking it here means new
// sandboxes start the agent in seconds instead of minutes.
import { exec } from 'node:child_process';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname } from 'node:path';
import { promisify } from 'node:util';
import { createHarnessSandboxTemplate } from '@ai-sdk/harness/agent';
import { claudeCode } from '@ai-sdk/harness-claude-code';

const execAsync = promisify(exec);

// The setup only runs commands and reads and writes text files, so this small
// local stand-in for a sandbox session is all it needs.
const session = {
  description: 'Sandbox image build',
  async run({ command, workingDirectory, env }) {
    try {
      const { stdout, stderr } = await execAsync(command, {
        cwd: workingDirectory,
        env: { ...process.env, ...env },
        shell: '/bin/bash',
        maxBuffer: 64 * 1024 * 1024,
      });
      return { exitCode: 0, stdout, stderr };
    } catch (error) {
      return {
        exitCode: typeof error.code === 'number' ? error.code : 1,
        stdout: error.stdout ?? '',
        stderr: error.stderr ?? String(error),
      };
    }
  },
  async readTextFile({ path }) {
    try {
      return await readFile(path, 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  },
  async writeTextFile({ path, content }) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
  },
};

const template = await createHarnessSandboxTemplate({
  harnesses: [claudeCode],
});
await template.prepare({ session });
console.log(
  `Agent setup baked into the image (template ${template.identity}).`,
);
