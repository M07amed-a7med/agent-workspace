import { z } from 'zod';

/**
 * Settings the API reads from the environment. In development they come
 * from the repo's .env file (see .env.example).
 */
const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  /**
   * Address the API listens on. It has no sign-in, so by default only this
   * machine can reach it. In a container, set 0.0.0.0.
   */
  HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_URL: z.url(),
  /** Lets a page that reloads mid-turn pick up the reply stream again. */
  REDIS_URL: z.url().default('redis://localhost:6379'),
  /** OpenSandbox lifecycle server, as host:port. */
  OPEN_SANDBOX_DOMAIN: z.string().min(1).default('localhost:8090'),
  OPEN_SANDBOX_API_KEY: z.string().min(1).optional(),
  /** Image every chat's sandbox starts from (built by `pnpm sandbox:image`). */
  SANDBOX_IMAGE: z.string().min(1).default('agent-workspace-sandbox:local'),
  /** Needed to run agents; the API starts without it, turns then fail clearly. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /** Claude Code stops a reply that would cost more than this, in USD. */
  MAX_TURN_COST_USD: z.coerce.number().positive().default(1),
});

export type Config = z.infer<typeof configSchema>;

let config: Config | undefined;

/** Parses the environment once, and fails with a readable message. */
export function getConfig(): Config {
  if (config) return config;
  const result = configSchema.safeParse(process.env);
  if (!result.success) {
    throw new Error(
      `Invalid environment configuration:\n${z.prettifyError(result.error)}\n` +
        'Copy .env.example to .env and fill it in.',
    );
  }
  config = result.data;
  return config;
}
