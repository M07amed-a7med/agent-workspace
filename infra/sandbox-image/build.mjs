// Builds the sandbox image with the same harness versions the API uses, so the
// agent setup baked into the image matches what the API expects at runtime.
// Usage: pnpm sandbox:image
//
// The image is also tagged with a hash of everything that goes into it. When
// an image with that hash already exists, nothing changed and the build is
// skipped, so `pnpm dev` starts instantly and needs no network.
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const IMAGE_NAME = 'agent-workspace-sandbox';
export const SANDBOX_IMAGE = `${IMAGE_NAME}:local`;

const contextDir = fileURLToPath(new URL('.', import.meta.url));
const apiPackage = JSON.parse(
  readFileSync(new URL('../../apps/api/package.json', import.meta.url), 'utf8'),
);
const versions = {
  HARNESS_VERSION: apiPackage.dependencies['@ai-sdk/harness'],
  HARNESS_CLAUDE_CODE_VERSION:
    apiPackage.dependencies['@ai-sdk/harness-claude-code'],
};

/** Files that never reach the image (see .dockerignore). */
const IGNORED = new Set(['node_modules', 'dist', 'build.mjs']);

/** Hash of the build context's files and the build arguments. */
function hashInputs() {
  const hash = createHash('sha256').update(JSON.stringify(versions));
  const walk = (dir) => {
    for (const name of readdirSync(dir).sort()) {
      if (IGNORED.has(name)) continue;
      const path = join(dir, name);
      if (statSync(path).isDirectory()) walk(path);
      else hash.update(relative(contextDir, path)).update(readFileSync(path));
    }
  };
  walk(contextDir);
  return hash.digest('hex').slice(0, 12);
}

const inputsTag = `${IMAGE_NAME}:${hashInputs()}`;
const upToDate =
  spawnSync('docker', ['image', 'inspect', inputsTag], { stdio: 'ignore' })
    .status === 0;

if (upToDate) {
  execFileSync('docker', ['tag', inputsTag, SANDBOX_IMAGE]);
  console.log(`Sandbox image up to date: ${SANDBOX_IMAGE} (${inputsTag})`);
} else {
  console.log(
    'Building the sandbox image (the first build takes a few minutes)...',
  );
  execFileSync(
    'docker',
    [
      'build',
      '--quiet',
      '--tag',
      SANDBOX_IMAGE,
      '--tag',
      inputsTag,
      ...Object.entries(versions).flatMap(([name, version]) => [
        '--build-arg',
        `${name}=${version}`,
      ]),
      contextDir,
    ],
    { stdio: ['ignore', 'ignore', 'inherit'] },
  );
  console.log(`Sandbox image ready: ${SANDBOX_IMAGE} (${inputsTag})`);
}
