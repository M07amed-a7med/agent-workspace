import { z } from 'zod';

/**
 * Settings the API reads from the environment. In development they come
 * from the repo's .env file (see .env.example).
 */
const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  /**
   * Address the API listens on. It has no sign-in, so by default only this
   * machine can reach it. Its Docker image sets 0.0.0.0.
   */
  HOST: z.string().min(1).default('127.0.0.1'),
  DATABASE_URL: z.url(),
  /** Lets a page that reloads mid-turn pick up the reply stream again. */
  REDIS_URL: z.url().default('redis://localhost:6379'),
  /** OpenSandbox lifecycle server, as host:port. */
  OPEN_SANDBOX_DOMAIN: z.string().min(1).default('localhost:8090'),
  /** The OpenSandbox server's key (OPENSANDBOX_SERVER_API_KEY in compose). */
  OPEN_SANDBOX_API_KEY: z.string().min(1),
  /**
   * Reach the sandboxes through the OpenSandbox server, not at their ports on
   * 127.0.0.1. For the API in a container, where 127.0.0.1 is the container
   * itself: docker-compose.yml turns this on.
   */
  OPEN_SANDBOX_USE_SERVER_PROXY: z.stringbool().default(false),
  /** Image every chat's sandbox starts from (built by `pnpm sandbox:image`). */
  SANDBOX_IMAGE: z.string().min(1).default('agent-workspace-sandbox:local'),
  /** Needed to run agents; the API starts without it, turns then fail clearly. */
  ANTHROPIC_API_KEY: z.string().min(1).optional(),
  /**
   * The key proxy (infra/key-proxy) as this API reaches it, to send it the
   * rules that put the real key into Claude Code's requests.
   */
  KEY_PROXY_URL: z.url().default('http://localhost:8095'),
  /**
   * The key proxy as the sandboxes reach it, on their Docker network. Claude
   * Code's ANTHROPIC_BASE_URL.
   */
  KEY_PROXY_SANDBOX_URL: z.url().default('http://key-proxy:8095'),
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
