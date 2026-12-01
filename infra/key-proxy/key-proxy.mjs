/**
 * Keeps the Anthropic API key out of Claude Code's sandboxes.
 *
 * Claude Code runs in a sandbox with ANTHROPIC_BASE_URL pointing here and a
 * placeholder instead of its API key. The API sends this proxy the AI SDK
 * harness's request transformations ("a request carrying this placeholder
 * gets the real key"), and the proxy applies them while it forwards each
 * request to Anthropic. The real key stays in this process's memory: it is
 * not in the sandbox, and not in this container's environment either.
 *
 * Plain Node, no dependencies. `node key-proxy.mjs` starts it.
 */
import { createHash, timingSafeEqual } from 'node:crypto';
import http from 'node:http';
import https from 'node:https';
import { pathToFileURL } from 'node:url';

/** Where the API adds rules. Anthropic's API has no such path. */
export const RULES_PATH = '/_key-proxy/rules';
const HEALTH_PATH = '/_key-proxy/health';

/** Headers about one connection, which a proxy doesn't pass on. */
const HOP_BY_HOP_HEADERS = new Set([
  'connection',
  'host',
  'keep-alive',
  'proxy-connection',
  'te',
  'trailer',
  'transfer-encoding',
  'upgrade',
]);

/**
 * An HTTP server that forwards every request to `upstream` (Anthropic's
 * API), after applying the first rule that matches it. `token` is what the
 * API signs in with to add rules.
 */
export function createKeyProxy({ upstream, token }) {
  const upstreamOrigin = new URL(upstream).origin;
  // Keyed by the rule's JSON, because the harness sends the same rules again
  // at the start of every turn. They only grow by one per new sandbox.
  const rules = new Map();

  async function addRules(request, response) {
    if (request.method !== 'POST') return reply(response, 405);
    if (!hasToken(request.headers.authorization, token)) {
      return reply(response, 401);
    }
    let added;
    try {
      added = JSON.parse(await readBody(request, 64 * 1024));
    } catch {
      return reply(response, 400);
    }
    if (!Array.isArray(added) || !added.every(isRule)) {
      return reply(response, 400);
    }
    for (const rule of added) rules.set(JSON.stringify(rule), rule);
    reply(response, 204);
  }

  function forward(request, response) {
    // Only the path and query come from the request: whatever it names, it
    // goes to Anthropic, so no rule can send the real key anywhere else.
    const requested = new URL(request.url ?? '/', 'http://unused');
    const target = new URL(
      requested.pathname + requested.search,
      upstreamOrigin,
    );

    const headers = withoutHopByHop(request.headers);
    const rule = findRule(rules.values(), {
      host: new URL(`http://${request.headers.host ?? ''}`).hostname,
      method: request.method,
      path: requested.pathname,
      query: [...requested.searchParams],
      headers: Object.entries(request.headers),
    });
    for (const [name, value] of Object.entries(rule?.transform.headers ?? {})) {
      headers[name.toLowerCase()] = value;
    }

    const client = target.protocol === 'https:' ? https : http;
    const upstreamRequest = client.request(
      target,
      { method: request.method, headers },
      (upstreamResponse) => {
        response.writeHead(
          upstreamResponse.statusCode ?? 502,
          withoutHopByHop(upstreamResponse.headers),
        );
        // Streamed through as it arrives: Anthropic's replies are SSE.
        upstreamResponse.pipe(response);
      },
    );
    upstreamRequest.on('error', (error) => {
      console.error(`Request to ${target.pathname} failed: ${error.message}`);
      if (!response.headersSent) {
        response.writeHead(502, { 'content-type': 'application/json' });
      }
      response.end(
        JSON.stringify({
          type: 'error',
          error: {
            type: 'api_error',
            message: 'The key proxy could not reach Anthropic.',
          },
        }),
      );
    });
    // A caller that goes away, such as a stopped turn, ends the request.
    response.on('close', () => upstreamRequest.destroy());
    request.pipe(upstreamRequest);
  }

  return http.createServer((request, response) => {
    if (request.url === HEALTH_PATH) {
      response.end('ok');
    } else if (request.url === RULES_PATH) {
      addRules(request, response).catch(() => reply(response, 500));
    } else {
      forward(request, response);
    }
  });
}

/**
 * The first rule that matches the request, the way the harness defines a
 * match: the host, plus optional path, method, query and header matchers.
 */
export function findRule(rules, request) {
  for (const rule of rules) {
    const { host, path, method, queryString, headers } = rule.match;
    if (
      host === request.host &&
      matches(path, request.path) &&
      (!method || method.includes(request.method)) &&
      matchesAll(queryString, request.query, false) &&
      matchesAll(headers, request.headers, true)
    ) {
      return rule;
    }
  }
  return undefined;
}

/** One `exact`, `startsWith` or `regex` matcher. None matches anything. */
function matches(matcher, text, ignoreCase = false) {
  if (!matcher) return true;
  if (text === undefined) return false;
  const normalize = (value) => (ignoreCase ? value.toLowerCase() : value);
  if ('exact' in matcher) return normalize(text) === normalize(matcher.exact);
  if ('startsWith' in matcher) {
    return normalize(text).startsWith(normalize(matcher.startsWith));
  }
  return new RegExp(matcher.regex, ignoreCase ? 'i' : '').test(text);
}

/**
 * Every key-value matcher has to match one of the pairs. Header names ignore
 * case, as HTTP does.
 */
function matchesAll(matchers = [], pairs, namesIgnoreCase) {
  return matchers.every((matcher) =>
    pairs.some(
      ([name, value]) =>
        matches(matcher.key, name, namesIgnoreCase) &&
        matches(matcher.value, String(value)),
    ),
  );
}

/** A rule as the harness sends it, checked loosely. */
function isRule(rule) {
  const headers = rule?.transform?.headers;
  return (
    typeof rule?.match?.host === 'string' &&
    typeof headers === 'object' &&
    headers !== null &&
    Object.values(headers).every((value) => typeof value === 'string')
  );
}

/** Compares the bearer token in constant time. */
function hasToken(authorization, token) {
  const digest = (text) => createHash('sha256').update(text).digest();
  return timingSafeEqual(
    digest(authorization ?? ''),
    digest(`Bearer ${token}`),
  );
}

async function readBody(request, limit) {
  let body = '';
  for await (const chunk of request) {
    body += chunk;
    if (body.length > limit) throw new Error('The body is too large.');
  }
  return body;
}

function withoutHopByHop(headers) {
  return Object.fromEntries(
    Object.entries(headers).filter(([name]) => !HOP_BY_HOP_HEADERS.has(name)),
  );
}

function reply(response, status) {
  response.writeHead(status).end();
}

// Run as a program (the container's command), not imported by the tests.
if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const token = process.env.KEY_PROXY_TOKEN;
  if (!token) {
    console.error('Set KEY_PROXY_TOKEN: the key the API signs in with.');
    process.exit(1);
  }
  const port = Number(process.env.PORT ?? 8095);
  createKeyProxy({
    upstream: process.env.UPSTREAM_URL ?? 'https://api.anthropic.com',
    token,
  }).listen(port, () => console.log(`Key proxy listening on port ${port}`));
  // Docker stops containers with SIGTERM, which Node ignores as process 1.
  process.on('SIGTERM', () => process.exit(0));
}
