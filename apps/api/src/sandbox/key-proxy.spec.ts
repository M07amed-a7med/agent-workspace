import type { HarnessV1RequestTransformation } from '@ai-sdk/harness';
import { sendToKeyProxy } from './key-proxy.js';

// The proxy itself is tested in infra/key-proxy/key-proxy.test.mjs.

const rules: HarnessV1RequestTransformation[] = [
  {
    match: {
      host: 'key-proxy',
      headers: [
        { key: { exact: 'x-api-key' }, value: { exact: 'placeholder' } },
      ],
    },
    transform: { headers: { 'x-api-key': 'real-key' } },
  },
];

const send = sendToKeyProxy({
  url: 'http://key-proxy:8095',
  token: 'internal-key',
});

describe('sendToKeyProxy', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('posts the rules to the proxy with the internal key', async () => {
    const fetch = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetch);

    await send(rules);

    const [url, init] = fetch.mock.calls[0] as [URL, RequestInit];
    expect(url.href).toBe('http://key-proxy:8095/_key-proxy/rules');
    expect(init.headers).toMatchObject({
      authorization: 'Bearer internal-key',
    });
    expect(JSON.parse(init.body as string)).toEqual(rules);
  });

  it('fails the turn clearly when the proxy refuses or is down', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(null, { status: 401 })),
    );
    await expect(send(rules)).rejects.toThrow(
      'refused the credential rules (HTTP 401)',
    );

    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    );
    await expect(send(rules)).rejects.toThrow('is unreachable');
  });
});
