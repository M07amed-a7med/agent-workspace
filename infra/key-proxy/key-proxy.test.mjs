// Run: node --test infra/key-proxy/key-proxy.test.mjs (part of `pnpm test`).
import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, describe, it } from 'node:test';
import { createKeyProxy, findRule, RULES_PATH } from './key-proxy.mjs';

/** The rule the harness makes for Claude Code's API key. */
const keyRule = (host, placeholder, key) => ({
  match: {
    host,
    headers: [{ key: { exact: 'x-api-key' }, value: { exact: placeholder } }],
  },
  transform: { headers: { 'x-api-key': key } },
});

describe('findRule', () => {
  const rule = keyRule('key-proxy', 'placeholder', 'real-key');
  const request = {
    host: 'key-proxy',
    method: 'POST',
    path: '/v1/messages',
    query: [['beta', 'true']],
    headers: [['x-api-key', 'placeholder']],
  };

  it('matches the host and the placeholder header', () => {
    assert.equal(findRule([rule], request), rule);
  });

  it('ignores another host or another header value', () => {
    assert.equal(
      findRule([rule], { ...request, host: 'api.anthropic.com' }),
      undefined,
    );
    assert.equal(
      findRule([rule], { ...request, headers: [['x-api-key', 'other']] }),
      undefined,
    );
  });

  it('compares header names without case, and values exactly', () => {
    assert.equal(
      findRule([rule], { ...request, headers: [['X-Api-Key', 'placeholder']] }),
      rule,
    );
    assert.equal(
      findRule([rule], { ...request, headers: [['x-api-key', 'PLACEHOLDER']] }),
      undefined,
    );
  });

  it('applies path, method and query matchers', () => {
    const narrow = {
      ...rule,
      match: {
        ...rule.match,
        path: { startsWith: '/v1/' },
        method: ['POST'],
        queryString: [{ key: { exact: 'beta' }, value: { regex: '^t' } }],
      },
    };
    assert.equal(findRule([narrow], request), narrow);
    assert.equal(
      findRule([narrow], { ...request, path: '/v2/messages' }),
      undefined,
    );
    assert.equal(findRule([narrow], { ...request, method: 'GET' }), undefined);
    assert.equal(findRule([narrow], { ...request, query: [] }), undefined);
  });
});

describe('key proxy', () => {
  /** Requests the fake Anthropic received. */
  const received = [];
  let upstream;
  let proxy;
  let proxyUrl;

  before(async () => {
    // A fake Anthropic that records each request and streams a reply in two
    // parts, like an SSE response.
    upstream = http.createServer(async (request, response) => {
      let body = '';
      for await (const chunk of request) body += chunk;
      received.push({ url: request.url, headers: request.headers, body });
      response.writeHead(200, { 'content-type': 'text/event-stream' });
      response.write('event: one\n\n');
      setTimeout(() => response.end('event: two\n\n'), 10);
    });
    await listen(upstream);
    proxy = createKeyProxy({
      upstream: `http://127.0.0.1:${upstream.address().port}`,
      token: 'internal-key',
    });
    await listen(proxy);
    proxyUrl = `http://127.0.0.1:${proxy.address().port}`;
  });

  after(() => {
    proxy.close();
    upstream.close();
  });

  const addRules = (rules, token = 'internal-key') =>
    fetch(proxyUrl + RULES_PATH, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: JSON.stringify(rules),
    });

  it('only takes rules from a caller with the token', async () => {
    const rules = [keyRule('127.0.0.1', 'placeholder', 'real-key')];
    assert.equal((await addRules(rules, 'wrong')).status, 401);
    assert.equal((await addRules({ not: 'a list' })).status, 400);
    assert.equal((await addRules(rules)).status, 204);
  });

  it('swaps the placeholder for the key and streams the reply back', async () => {
    const response = await fetch(`${proxyUrl}/v1/messages?beta=true`, {
      method: 'POST',
      headers: {
        'x-api-key': 'placeholder',
        'content-type': 'application/json',
      },
      body: '{"model":"claude"}',
    });

    assert.equal(response.status, 200);
    assert.equal(await response.text(), 'event: one\n\nevent: two\n\n');
    const request = received.at(-1);
    assert.equal(request.url, '/v1/messages?beta=true');
    assert.equal(request.headers['x-api-key'], 'real-key');
    assert.equal(request.body, '{"model":"claude"}');
  });

  it('passes other requests on unchanged', async () => {
    await fetch(`${proxyUrl}/v1/models`, {
      headers: { 'x-api-key': 'not-the-placeholder' },
    });

    assert.equal(received.at(-1).headers['x-api-key'], 'not-the-placeholder');
  });

  it('forwards only to the upstream, whatever host the request names', async () => {
    await new Promise((resolve, reject) => {
      http
        .get(
          {
            host: '127.0.0.1',
            port: proxy.address().port,
            path: '//elsewhere.example/steal',
            headers: { 'x-api-key': 'placeholder' },
          },
          (response) => response.resume().on('end', resolve),
        )
        .on('error', reject);
    });

    assert.equal(received.at(-1).url, '/steal');
  });
});

function listen(server) {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}
