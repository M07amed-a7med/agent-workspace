// Builds the sandbox image with the same harness versions the API uses, so the
// agent setup baked into the image matches what the API expects at runtime.
// Usage: pnpm sandbox:image
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SANDBOX_IMAGE = 'agent-workspace-sandbox:local';

const apiPackage = JSON.parse(
  readFileSync(new URL('../../apps/api/package.json', import.meta.url), 'utf8'),
);
const versions = {
  HARNESS_VERSION: apiPackage.dependencies['@ai-sdk/harness'],
  HARNESS_CLAUDE_CODE_VERSION:
    apiPackage.dependencies['@ai-sdk/harness-claude-code'],
};

execFileSync(
  'docker',
  [
    'build',
    '--quiet',
    '--tag',
    SANDBOX_IMAGE,
    ...Object.entries(versions).flatMap(([name, version]) => [
      '--build-arg',
      `${name}=${version}`,
    ]),
    fileURLToPath(new URL('.', import.meta.url)),
  ],
  { stdio: ['ignore', 'ignore', 'inherit'] },
);
console.log(`Sandbox image ready: ${SANDBOX_IMAGE}`);
