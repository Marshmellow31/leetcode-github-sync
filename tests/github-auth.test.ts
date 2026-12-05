import assert from 'node:assert/strict';
import test from 'node:test';
import { pollForAccessToken, requestDeviceCode } from '../src/services/github-auth.ts';

test('requestDeviceCode validates empty clientId and parses device code response', async () => {
  await assert.rejects(() => requestDeviceCode('   '), /Client ID is required/);

  const originalFetch = globalThis.fetch;
  globalThis.fetch = (async () => {
    return new Response(
      JSON.stringify({
        device_code: 'dev-123',
        user_code: 'ABCD-1234',
        verification_uri: 'https://github.com/login/device',
        expires_in: 900,
        interval: 5,
      }),
      { status: 200 },
    );
  }) as typeof fetch;

  try {
    const res = await requestDeviceCode('Ov23liTestClient');
    assert.equal(res.device_code, 'dev-123');
    assert.equal(res.user_code, 'ABCD-1234');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('pollForAccessToken handles abort signal cleanly', async () => {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => pollForAccessToken('Ov23liTest', 'dev-123', 5, 60, controller.signal),
    /Login cancelled/,
  );
});

test('pollForAccessToken rejects on access_denied', async () => {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;

  // Fast-forward timer delays in test
  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) =>
    originalSetTimeout(fn, 0, ...args)) as typeof setTimeout;

  globalThis.fetch = (async () => {
    return new Response(JSON.stringify({ error: 'access_denied' }), { status: 200 });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    await assert.rejects(
      () => pollForAccessToken('Ov23liTest', 'dev-123', 5, 60, controller.signal),
      /authorization was denied/i,
    );
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
  }
});

test('pollForAccessToken retries authorization_pending and returns access_token', async () => {
  const originalFetch = globalThis.fetch;
  const originalSetTimeout = globalThis.setTimeout;
  let attempts = 0;

  globalThis.setTimeout = ((fn: (...args: unknown[]) => void, _ms?: number, ...args: unknown[]) =>
    originalSetTimeout(fn, 0, ...args)) as typeof setTimeout;

  globalThis.fetch = (async () => {
    attempts++;
    if (attempts === 1) {
      return new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 200 });
    }
    return new Response(JSON.stringify({ access_token: 'gho_success_token' }), { status: 200 });
  }) as typeof fetch;

  try {
    const controller = new AbortController();
    const token = await pollForAccessToken('Ov23liTest', 'dev-123', 5, 60, controller.signal);
    assert.equal(token, 'gho_success_token');
    assert.equal(attempts, 2);
  } finally {
    globalThis.fetch = originalFetch;
    globalThis.setTimeout = originalSetTimeout;
  }
});
