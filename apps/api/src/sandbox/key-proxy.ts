import type { HarnessV1RequestTransformation } from '@ai-sdk/harness';

/**
 * A sandbox session's `addRequestTransformations`, backed by the key proxy
 * (infra/key-proxy). The harness calls it with rules like "a request that
 * carries this placeholder gets the real API key", and the proxy applies
 * them to the sandboxes' requests on their way to Anthropic. So Claude
 * Code's sandbox only ever holds the placeholder.
 *
 * `token` is the API's internal key, which the proxy checks.
 */
export function sendToKeyProxy({ url, token }: { url: string; token: string }) {
  return async (
    rules: ReadonlyArray<HarnessV1RequestTransformation>,
  ): Promise<void> => {
    let response: Response;
    try {
      response = await fetch(new URL('/_key-proxy/rules', url), {
        method: 'POST',
        headers: {
          authorization: `Bearer ${token}`,
          'content-type': 'application/json',
        },
        body: JSON.stringify(rules),
        signal: AbortSignal.timeout(5_000),
      });
    } catch (error) {
      throw new Error(`The key proxy at ${url} is unreachable.`, {
        cause: error,
      });
    }
    await response.body?.cancel();
    if (!response.ok) {
      throw new Error(
        `The key proxy refused the credential rules (HTTP ${response.status}).`,
      );
    }
  };
}
