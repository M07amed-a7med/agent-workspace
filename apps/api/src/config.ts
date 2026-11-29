import { z } from 'zod';

/**
 * Settings the API reads from the environment. In development they come
 * from the repo's .env file (see .env.example).
 */
const configSchema = z.object({
  PORT: z.coerce.number().int().positive().default(4000),
  DATABASE_URL: z.url(),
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
