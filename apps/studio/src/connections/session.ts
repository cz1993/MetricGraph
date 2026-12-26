export type Method = 'SSO' | 'Device code';
export type Options = {
  mode: 'development' | 'entra';
  tenantId: string | null;
  clientId: string | null;
  scope: string | null;
  deviceLogin: boolean;
};
export const localOptions: Options = {
  mode: 'development',
  tenantId: null,
  clientId: null,
  scope: null,
  deviceLogin: false,
};
let current: { token: string; method: Method; expires: number } | null = null;
let timeout: number | undefined;
const listeners = new Set<() => void>();
export function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function signedInWith() {
  return current?.method ?? null;
}
export function clearLogin() {
  window.clearTimeout(timeout);
  current = null;
  listeners.forEach((fn) => fn());
}
export function accessToken() {
  if (current && current.expires <= Date.now()) clearLogin();
  return current?.token;
}
export async function finishLogin(method: Method, token: string, expires: number) {
  if (!token || !Number.isFinite(expires) || expires <= Date.now())
    throw new Error('Expired session');
  const response = await fetch('/api/v1/session', {
    headers: { authorization: 'Bearer ' + token },
    cache: 'no-store',
    redirect: 'error',
  });
  if (!response.ok) throw new Error('Invalid session');
  const session = (await response.json()) as { actor: { mode: string; accessExpiresAt: number } };
  const deadline = Math.min(expires, session.actor.accessExpiresAt);
  if (session.actor.mode !== 'entra' || !Number.isFinite(deadline) || deadline <= Date.now())
    throw new Error('Session rejected');
  current = { token, method, expires: deadline };
  window.clearTimeout(timeout);
  timeout = window.setTimeout(clearLogin, Math.min(deadline - Date.now(), 2147483647));
  listeners.forEach((fn) => fn());
}
export async function microsoftClient(options: Options) {
  if (!options.tenantId || !options.clientId || !options.scope || !window.isSecureContext)
    throw new Error('SSO is not configured');
  const { PublicClientApplication, BrowserCacheLocation } = await import('@azure/msal-browser');
  const app = new PublicClientApplication({
    auth: {
      clientId: options.clientId,
      authority: 'https://login.microsoftonline.com/' + options.tenantId,
      redirectUri: new URL(import.meta.env.BASE_URL + 'redirect.html', window.location.origin).href,
    },
    cache: { cacheLocation: BrowserCacheLocation.MemoryStorage },
    system: { loggerOptions: { piiLoggingEnabled: false, loggerCallback: () => undefined } },
  });
  await app.initialize();
  return app;
}
