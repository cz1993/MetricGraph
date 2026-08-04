import type { AccessTokenProvider } from './auth.js';

export class FabricHttpError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly retriable: boolean,
    public readonly retryAfterSeconds: number | null,
  ) {
    super(message);
    this.name = 'FabricHttpError';
  }
}

function retryAfterSeconds(response: Response): number | null {
  const value = response.headers.get('retry-after');
  if (!value) return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

function delay(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      'abort',
      () => {
        clearTimeout(timer);
        reject(new DOMException('Operation aborted.', 'AbortError'));
      },
      { once: true },
    );
  });
}

export class MicrosoftApiClient {
  constructor(
    private readonly tokenProvider: AccessTokenProvider,
    private readonly scope: string,
    private readonly fetchImplementation: typeof fetch = fetch,
    private readonly maxAttempts = 5,
  ) {}

  async requestJson<T>(url: string, init: RequestInit = {}, signal?: AbortSignal): Promise<T> {
    for (let attempt = 1; attempt <= this.maxAttempts; attempt += 1) {
      const token = await this.tokenProvider.getToken(this.scope, signal);
      const headers = new Headers(init.headers);
      headers.set('accept', 'application/json');
      headers.set('authorization', `Bearer ${token}`);
      if (init.body) headers.set('content-type', 'application/json');
      const response = await this.fetchImplementation(url, {
        ...init,
        headers,
        signal: signal ?? null,
      });
      if (response.ok) {
        if (response.status === 204) return undefined as T;
        return (await response.json()) as T;
      }
      const retryAfter = retryAfterSeconds(response);
      const retriable = response.status === 429 || response.status >= 500;
      if (!retriable || attempt === this.maxAttempts) {
        throw new FabricHttpError(
          `Microsoft API request failed with HTTP ${response.status}.`,
          response.status,
          retriable,
          retryAfter,
        );
      }
      const baseDelay = retryAfter === null ? 500 * 2 ** (attempt - 1) : retryAfter * 1000;
      const jitter = Math.round(baseDelay * 0.15 * Math.random());
      await delay(baseDelay + jitter, signal);
    }
    throw new Error('Unreachable Microsoft API retry state.');
  }

  async pollLongRunningOperation<T>(
    initialUrl: string,
    init: RequestInit,
    signal?: AbortSignal,
  ): Promise<T> {
    const token = await this.tokenProvider.getToken(this.scope, signal);
    const headers = new Headers(init.headers);
    headers.set('accept', 'application/json');
    headers.set('authorization', `Bearer ${token}`);
    if (init.body) headers.set('content-type', 'application/json');
    const response = await this.fetchImplementation(initialUrl, {
      ...init,
      headers,
      signal: signal ?? null,
    });
    if (response.status === 200 || response.status === 201) return (await response.json()) as T;
    if (response.status !== 202) {
      throw new FabricHttpError(
        `Fabric long-running operation failed with HTTP ${response.status}.`,
        response.status,
        response.status === 429 || response.status >= 500,
        retryAfterSeconds(response),
      );
    }
    const initialLocation = response.headers.get('location');
    if (!initialLocation)
      throw new Error('Fabric long-running operation did not return a Location header.');
    let location: string = initialLocation;
    for (let poll = 0; poll < 120; poll += 1) {
      const seconds = retryAfterSeconds(response) ?? 5;
      await delay(seconds * 1000, signal);
      const stateResponse: Response = await this.fetchImplementation(location, {
        headers: { accept: 'application/json', authorization: `Bearer ${token}` },
        signal: signal ?? null,
      });
      if (!stateResponse.ok) {
        throw new FabricHttpError(
          `Fabric operation polling failed with HTTP ${stateResponse.status}.`,
          stateResponse.status,
          stateResponse.status === 429 || stateResponse.status >= 500,
          retryAfterSeconds(stateResponse),
        );
      }
      const state = (await stateResponse.json()) as { status?: string };
      if (state.status === 'Failed' || state.status === 'Cancelled') {
        throw new Error(`Fabric long-running operation ended in state ${state.status}.`);
      }
      const nextLocation: string | null = stateResponse.headers.get('location');
      if (state.status === 'Succeeded' && nextLocation) location = nextLocation;
      if (state.status === 'Succeeded') return this.requestJson<T>(location, {}, signal);
    }
    throw new Error('Fabric long-running operation exceeded the polling limit.');
  }
}
