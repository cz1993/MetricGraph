import { useEffect, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { BuildingRegular, PhoneKeyRegular, ShieldCheckmarkRegular } from '@fluentui/react-icons';
import { ErrorState, LoadingState } from '../components.js';
import { api } from '../api.js';
import {
  localOptions,
  finishLogin,
  microsoftClient,
  signedInWith,
  subscribe,
  type Options,
} from './session.js';
import './connections.css';

export function SignInGate({ children }: { children: ReactNode }) {
  const options = useQuery({
    queryKey: ['auth-options'],
    queryFn: () =>
      import.meta.env.VITE_METRICGRAPH_STATIC_DEMO === 'true'
        ? localOptions
        : api<Options>('/api/v1/auth/options'),
    staleTime: Infinity,
  });
  const client = useQueryClient();
  const method = useSyncExternalStore(subscribe, signedInWith);
  useEffect(
    () =>
      subscribe(() => {
        // A previous user's cached queries and local ontology drafts must not survive sign-out.
        if (!signedInWith()) {
          client.clear();
          window.location.reload();
        }
      }),
    [client],
  );
  if (options.error)
    return (
      <main className="signin">
        <ErrorState error={options.error} retry={() => void options.refetch()} />
      </main>
    );
  if (!options.data) return <LoadingState label="Checking sign-in options" />;
  if (options.data.mode === 'development' || method) return children;
  return <SignIn options={options.data} />;
}
type Challenge = {
  handle: string;
  userCode: string;
  verificationUri: string;
  expiresAt: string;
  intervalSeconds: number;
};
type Poll = { status: 'pending' } | { status: 'complete'; accessToken: string; expiresAt: string };
async function device<T>(step: 'start' | 'poll' | 'cancel', handle?: string) {
  const response = await fetch('/api/v1/auth/device/' + step, {
    method: 'POST',
    credentials: 'include',
    cache: 'no-store',
    redirect: 'error',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(handle ? { handle } : {}),
  });
  if (!response.ok)
    throw new Error(
      response.status === 429
        ? 'Too many attempts. Wait a minute before starting again.'
        : 'Microsoft could not complete device sign-in. The code may have expired or your organization may block this method.',
    );
  return (await response.json()) as T;
}
function SignIn({ options }: { options: Options }) {
  const sso = useQuery({
    queryKey: ['msal', options.tenantId, options.clientId],
    queryFn: () => microsoftClient(options),
    enabled: !!(options.clientId && options.tenantId && options.scope),
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
  });
  const [challenge, setChallenge] = useState<Challenge>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  async function login() {
    if (!sso.data || !options.scope) return;
    setError('');
    setBusy(true);
    try {
      const response = await sso.data.loginPopup({ scopes: [options.scope] });
      await finishLogin('SSO', response.accessToken, response.expiresOn?.getTime() ?? 0);
    } catch {
      setError(
        'Sign-in did not finish. Allow Microsoft sign-in popups, check your account and retry.',
      );
    } finally {
      void sso.data.clearCache().catch(() => undefined);
      setBusy(false);
    }
  }
  async function start() {
    setError('');
    setBusy(true);
    try {
      setChallenge(await device<Challenge>('start'));
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not start device sign-in.');
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (!challenge) return;
    let active = true;
    let timer: number;
    let received = false;
    async function poll(code: Challenge) {
      if (!active) return;
      try {
        if (Date.parse(code.expiresAt) <= Date.now())
          throw new Error('Your code expired. Start a new sign-in.');
        const result = await device<Poll>('poll', code.handle);
        if (!active) return;
        if (result.status === 'pending') {
          timer = window.setTimeout(() => void poll(code), 1000 * code.intervalSeconds);
          return;
        }
        received = true;
        setBusy(true);
        await finishLogin('Device code', result.accessToken, Date.parse(result.expiresAt));
      } catch {
        if (active) {
          setError('The code expired or access was denied. Try again or use Microsoft SSO.');
          setChallenge(undefined);
          setBusy(false);
        }
      }
    }
    timer = window.setTimeout(() => void poll(challenge), challenge.intervalSeconds * 1000);
    return () => {
      active = false;
      window.clearTimeout(timer);
      if (!received) void device('cancel', challenge.handle).catch(() => undefined);
    };
  }, [challenge]);
  return (
    <main className="signin">
      <section className="panel">
        <span className="cx-kicker">
          <ShieldCheckmarkRegular />
          MetricGraph · Microsoft Entra ID
        </span>
        <h1>Sign in to MetricGraph</h1>
        <p>
          Use your work account. Your organization controls sign-in and access to saved workspaces.
          Signing in does not start a scan or enable AI.
        </p>
        {options.tenantId && (
          <p className="cx-id">
            Tenant <code>{options.tenantId}</code>
          </p>
        )}
        {challenge ? (
          <div className="cx-code">
            <h2>Complete your device sign-in</h2>
            <p>
              Use this code only if you started this request. Verify the application and your
              organization at Microsoft before continuing. Never share the code.
            </p>
            <strong>{challenge.userCode}</strong>
            <a
              className="button-link primary"
              href={challenge.verificationUri}
              target="_blank"
              rel="noreferrer"
            >
              Open Microsoft device login
            </a>
            <p role="status">
              Waiting for Microsoft · expires at{' '}
              {new Date(challenge.expiresAt).toLocaleTimeString()}
            </p>
            <button className="button-link" disabled={busy} onClick={() => setChallenge(undefined)}>
              Cancel device sign-in
            </button>
          </div>
        ) : (
          <div className="cx-actions">
            {options.clientId && (
              <button
                className="button-link primary"
                disabled={busy || !sso.data}
                onClick={() => void login()}
              >
                <BuildingRegular />
                Sign in with Microsoft SSO
              </button>
            )}
            {options.deviceLogin && (
              <button className="button-link" disabled={busy} onClick={() => void start()}>
                <PhoneKeyRegular />
                Use device code
              </button>
            )}
          </div>
        )}
        {(!options.clientId || !options.scope || sso.isError) && (
          <p role="status">
            Microsoft SSO is unavailable. Ask your administrator to check the Studio app
            registration, HTTPS and the API scope.
          </p>
        )}
        {error && <p role="alert">{error}</p>}
        <small>
          MetricGraph keeps the API access token in this tab’s memory. Close or reload the tab to
          end this local session. Microsoft may retain its own session.
        </small>
      </section>
    </main>
  );
}
