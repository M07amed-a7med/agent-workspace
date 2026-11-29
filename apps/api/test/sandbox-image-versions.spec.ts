import { readFileSync } from 'node:fs';

// The sandbox image bakes in the harness setup, so it must use the harness
// versions the API runs. `pnpm sandbox:image` reads them from package.json;
// docker-compose.yml can't, so it repeats them, and this test keeps them equal.
it('builds the sandbox image in docker-compose.yml with the API harness versions', () => {
  const read = (path: string) =>
    readFileSync(new URL(path, import.meta.url), 'utf8');
  const { dependencies } = JSON.parse(read('../package.json')) as {
    dependencies: Record<string, string>;
  };
  const compose = read('../../../docker-compose.yml');

  expect(compose).toContain(
    `HARNESS_VERSION: '${dependencies['@ai-sdk/harness']}'`,
  );
  expect(compose).toContain(
    `HARNESS_CLAUDE_CODE_VERSION: '${dependencies['@ai-sdk/harness-claude-code']}'`,
  );
});
