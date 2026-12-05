export interface DeviceCodeResponse {
  device_code: string;
  user_code: string;
  verification_uri: string;
  expires_in: number;
  interval: number;
}

export interface AccessTokenResponse {
  access_token?: string;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
  interval?: number;
}

export async function requestDeviceCode(clientId: string): Promise<DeviceCodeResponse> {
  const trimmed = clientId.trim();
  if (!trimmed) {
    throw new Error('GitHub OAuth Client ID is required.');
  }

  const response = await fetch('https://github.com/login/device/code', {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      client_id: trimmed,
      scope: 'repo read:user user:email',
    }),
  });

  if (!response.ok) {
    const text = await response.text();
    throw new Error(
      `Failed to start GitHub login (${response.status}). Check your OAuth Client ID and ensure Device Flow is enabled. ${text}`,
    );
  }

  const data = (await response.json()) as DeviceCodeResponse & {
    error?: string;
    error_description?: string;
  };
  if (data.error || !data.device_code || !data.user_code) {
    throw new Error(
      data.error_description || data.error || 'GitHub did not return a device code.',
    );
  }

  return data;
}

export async function pollForAccessToken(
  clientId: string,
  deviceCode: string,
  initialIntervalSec: number,
  expiresInSec: number,
  signal: AbortSignal,
): Promise<string> {
  let intervalMs = Math.max(5, initialIntervalSec || 5) * 1000;
  const deadline = Date.now() + expiresInSec * 1000;

  while (Date.now() < deadline) {
    if (signal.aborted) {
      throw new Error('Login cancelled.');
    }

    await waitWithAbort(intervalMs, signal);

    const response = await fetch('https://github.com/login/oauth/access_token', {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        client_id: clientId.trim(),
        device_code: deviceCode,
        grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
      }),
      signal,
    });

    if (!response.ok) {
      throw new Error(`GitHub token polling failed (${response.status}).`);
    }

    const data = (await response.json()) as AccessTokenResponse;

    if (data.access_token) {
      return data.access_token;
    }

    if (data.error === 'authorization_pending') {
      continue;
    }

    if (data.error === 'slow_down') {
      intervalMs = ((data.interval ?? intervalMs / 1000 + 5) || 10) * 1000;
      continue;
    }

    if (data.error === 'expired_token') {
      throw new Error('Authorization code expired. Please try logging in again.');
    }

    if (data.error === 'access_denied') {
      throw new Error('GitHub authorization was denied.');
    }

    throw new Error(data.error_description || data.error || 'Unknown GitHub OAuth error.');
  }

  throw new Error('Authorization timed out. Please try logging in again.');
}

function waitWithAbort(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(new Error('Login cancelled.'));
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new Error('Login cancelled.'));
    };
    signal.addEventListener('abort', onAbort, { once: true });
  });
}
