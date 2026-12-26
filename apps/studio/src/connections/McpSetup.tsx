import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import { useQuery } from '@tanstack/react-query';
import { mcpToolInfo, mcpToolNames, mcpRequiresPair } from '@metricgraph/contracts';
import { api } from '../api.js';
import { useLineageIndex, selection } from '../lineage/model.js';
import type { ToolPreview } from './mcp-simulation.js';
import { Copy } from './Clipboard.js';
import { ErrorState, LoadingState, StatusBadge } from '../components.js';

const McpDemo = lazy(() => import('./McpDemo.js'));
type Grant = {
  id: string;
  scopeId: string;
  modelId: string;
  comparisonModelId?: string;
  expiresAt: number;
  reads: number;
  lastTool: string | null;
  lastReadAt: number | null;
};
type McpStatus = { mode: 'demo' | 'live' | 'disabled'; minutes: number; grants: Grant[] };
type Preview = ToolPreview & { measure: string };
const base = '/api/v1/connections/mcp';
const status = () => api<McpStatus>(base);
const displayTime = (time: number | string) => new Date(time).toLocaleString();

function ClientConfig({ demo }: { demo: boolean }) {
  const [path, setPath] = useState('');
  const directory = path.trim() || '/absolute/path/to/MetricGraph';
  const config = JSON.stringify(
    {
      mcpServers: {
        metricgraph: {
          command: 'npm',
          args: ['--prefix', directory, 'run', '--silent', demo ? 'mcp:demo' : 'mcp:live'],
          ...(demo ? {} : { env: { METRICGRAPH_MCP_ORIGIN: window.location.origin } }),
        },
      },
    },
    null,
    2,
  );
  return (
    <div className="cx-config">
      <h3>
        {demo
          ? 'Connect a local AI client to the WWI sample'
          : 'Connect a local AI client to MetricGraph'}
      </h3>
      <p>
        Use a trusted MetricGraph checkout with Node.js 22+ and dependencies installed. Add this
        entry to your AI client’s stdio configuration.
      </p>
      <label className="field">
        Local MetricGraph folder
        <input
          type="text"
          placeholder="/absolute/path/to/MetricGraph"
          autoComplete="off"
          value={path}
          onChange={(e) => setPath(e.currentTarget.value)}
        />
      </label>
      <div className="cx-command">
        <div>
          <span>Client JSON · no credentials</span>
          <Copy key={directory} text={config} label="Copy configuration" />
        </div>
        <pre>{config}</pre>
      </div>
      {demo ? (
        <p>
          This separate connector reads WWI Finance and Sales from local files. The browser
          simulation does not control it. Your actual AI client may share the sample with its
          provider.
        </p>
      ) : (
        <p>
          Provide <code>METRICGRAPH_MCP_GRANT</code> through your client’s secret store. The client
          must be able to reach this HTTPS origin. Restart the connector after changing the grant.
        </p>
      )}
    </div>
  );
}

export function McpSetup({ accessMap }: { accessMap: ReactNode }) {
  const state = useQuery({
    queryKey: ['mcp-status'],
    queryFn: status,
    refetchInterval: (q) => (q.state.data?.grants.length ? 15000 : false),
  });
  const live = state.data?.mode === 'live';
  const index = useLineageIndex(live);
  const models = index.data?.items.filter((m) => !m.synthetic && !m.stale) ?? [];
  const [peerId, setPeerId] = useState('');
  const [modelKey, setModelKey] = useState('');
  const [preview, setPreview] = useState<Preview>();
  const [consent, confirm] = useState(false);
  const [issued, setIssued] = useState<{ secret: string; grant: Grant }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const model = models.find((m) => JSON.stringify(selection(m)) === modelKey);
  const peers = models.filter((m) => m.scopeId === model?.scopeId && m.modelId !== model?.modelId);
  const peer = peers.find((m) => m.modelId === peerId);
  const demo = state.data?.mode === 'demo';
  const chosen = demo
    ? { scopeId: 'scope-enterprise-demo', modelId: 'wwi-finance' }
    : model && (!peerId || peer)
      ? { ...selection(model), ...(peer ? { comparisonModelId: peer.modelId } : {}) }
      : null;
  useEffect(() => {
    if (!issued) return;
    const timeout = window.setTimeout(
      () => setIssued(undefined),
      Math.max(0, issued.grant.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timeout);
  }, [issued]);
  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Access could not be verified.');
    } finally {
      setBusy(false);
    }
  }
  function showPreview(tool: string) {
    if (!chosen) return;
    confirm(false);
    setPreview(undefined);
    void run(async () =>
      setPreview(
        await api<Preview>(base + '/preview', {
          method: 'POST',
          body: JSON.stringify({ ...chosen, tool }),
        }),
      ),
    );
  }
  const grants = state.data?.grants ?? [];
  if (state.error) return <ErrorState error={state.error} retry={() => void state.refetch()} />;
  if (!state.data) return <LoadingState label="Checking MCP availability" />;
  const previewControls = (
    <>
      {demo && error && <p role="alert">{error}</p>}
      {chosen && !preview && (
        <div className="cx-actions">
          <button
            className="button-link"
            disabled={busy}
            onClick={() => showPreview('mg_trace_business_lineage')}
          >
            {busy ? 'Checking…' : 'Preview tool response'}
          </button>
          <small>No AI request</small>
        </div>
      )}
      {preview && chosen && (
        <div className="cx-preview">
          <div className="cx-between">
            <strong>{preview.measure} · Preview</strong>
            <button
              className="text-link"
              onClick={() => {
                setPreview(undefined);
                confirm(false);
              }}
            >
              Close preview
            </button>
          </div>
          <label className="field">
            Tool response
            <select
              disabled={busy}
              value={preview.tool}
              onChange={(e) => showPreview(e.currentTarget.value)}
            >
              {mcpToolNames
                .filter((tool) => !mcpRequiresPair(tool) || (!demo && peer))
                .map((tool) => (
                  <option key={tool} value={tool}>
                    {mcpToolInfo[tool].title} · {tool}
                  </option>
                ))}
            </select>
          </label>
          <p>
            {demo ? 'WWI Finance' : model?.name} · {displayTime(preview.observedAt)}.
            {preview.comparison && peer && (
              <>
                {' '}
                Comparison with {peer.name} · {displayTime(preview.comparison.observedAt)}.
              </>
            )}{' '}
            This example shows one tool. Access covers visible metric metadata, dependency history
            and governance references in{' '}
            {peer && !demo ? 'both reviewed models' : 'the reviewed model'}.
          </p>
          <pre tabIndex={0} aria-label="Example MCP response" role="region">
            {JSON.stringify(preview.result, null, 2)}
          </pre>
          {live && preview.reviewId && !issued && (
            <>
              <label className="cx-check">
                <input
                  type="checkbox"
                  disabled={busy}
                  checked={consent}
                  onChange={(e) => confirm(e.target.checked)}
                />
                I approve sharing visible metadata from {peer ? 'both models' : 'this model'} with
                my AI client and its provider for up to {state.data.minutes} minutes.
              </label>
              <button
                className="button-link primary"
                disabled={!consent || busy}
                onClick={() =>
                  void run(async () => {
                    const response = await api<{ secret: string; grant: Grant }>(base + '/grants', {
                      method: 'POST',
                      body: JSON.stringify({
                        ...chosen,
                        reviewId: preview.reviewId,
                        confirmed: true,
                      }),
                    });
                    setIssued(response);
                    confirm(false);
                    await state.refetch();
                  })
                }
              >
                Create temporary grant
              </button>
            </>
          )}
        </div>
      )}
    </>
  );
  if (demo)
    return (
      <Suspense fallback={<LoadingState label="Opening the MCP simulation" />}>
        <McpDemo
          minutes={state.data.minutes}
          accessMap={accessMap}
          preview={previewControls}
          clearPreview={() => {
            setPreview(undefined);
            setError('');
          }}
          previewBusy={busy}
          client={<ClientConfig demo />}
        />
      </Suspense>
    );
  return (
    <div className="cx-grid">
      <section className="panel cx-setup">
        <div className="cx-between">
          <h2>MetricGraph MCP</h2>
          <StatusBadge tone={live ? 'success' : 'warning'}>
            {live ? 'Available' : 'Unavailable'}
          </StatusBadge>
        </div>
        <p>
          Give your AI client read-only access to metric definitions, governance evidence and change
          impact. Add a second model to compare implementations. Your Microsoft access stays
          separate.
        </p>
        {!live && (
          <div className="cx-callout">
            Live MCP requires HTTPS, an administrator with a granted scope and an enabled server
            policy. Ask your administrator to review the MCP settings.
          </div>
        )}
        {live &&
          (index.isLoading ? (
            <LoadingState label="Loading eligible models" />
          ) : index.error ? (
            <ErrorState error={index.error} retry={() => void index.refetch()} />
          ) : models.length ? (
            <label className="field">
              Model to share
              <select
                value={modelKey}
                disabled={busy}
                onChange={(e) => {
                  setModelKey(e.target.value);
                  setPeerId('');
                  setPreview(undefined);
                  setIssued(undefined);
                  confirm(false);
                  setError('');
                }}
              >
                <option value="">Choose a model in a granted scope</option>
                {models.map((m) => (
                  <option key={JSON.stringify(selection(m))} value={JSON.stringify(selection(m))}>
                    {m.scopeName} / {m.workspaceName} / {m.name} · {m.modelId}
                  </option>
                ))}
              </select>
            </label>
          ) : (
            <p>
              No current models in your granted scopes. Check scan coverage and your metadata
              permissions.
            </p>
          ))}
        {live && model && (
          <label className="field">
            Comparison model (optional)
            <select
              value={peerId}
              disabled={busy}
              onChange={(e) => {
                setPeerId(e.target.value);
                setPreview(undefined);
                setIssued(undefined);
                confirm(false);
                setError('');
              }}
            >
              <option value="">Only share {model.name}</option>
              {peers.map((m) => (
                <option key={m.modelId} value={m.modelId}>
                  {m.workspaceName} / {m.name} · {m.modelId}
                </option>
              ))}
            </select>
          </label>
        )}
        {previewControls}
        {live && issued && grants.some((g) => g.id === issued.grant.id) && (
          <div className="cx-callout">
            <strong>Grant issued · expires {displayTime(issued.grant.expiresAt)}</strong>
            <p>
              Copy this once into your client’s secret store. Keep it out of chat and configuration
              files. Anyone holding it can use this grant.
            </p>
            <label className="field">
              Temporary grant
              <input type="password" readOnly autoComplete="off" value={issued.secret} />
            </label>
            <div className="cx-actions">
              <Copy text={issued.secret} label="Copy grant" />
              <button className="text-link" onClick={() => setIssued(undefined)}>
                Dismiss secret
              </button>
            </div>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {grants.length > 0 && (
          <section className="cx-grants">
            <h3>Your temporary grants</h3>
            <p>
              Signing out leaves grants active until expiry or a new scan. Revoking stops future
              reads. Your provider may retain earlier responses.
            </p>
            {grants.map((g) => (
              <div key={g.id} className="cx-grant">
                <div>
                  <strong>
                    {models.find((m) => m.modelId === g.modelId && m.scopeId === g.scopeId)?.name ??
                      g.modelId}{' '}
                    {g.comparisonModelId && (
                      <>
                        {' '}
                        +{' '}
                        {models.find(
                          (m) => m.modelId === g.comparisonModelId && m.scopeId === g.scopeId,
                        )?.name ?? g.comparisonModelId}{' '}
                      </>
                    )}
                    · {g.id.slice(0, 8)}
                  </strong>
                  <small>
                    {g.reads} reads · Expires {displayTime(g.expiresAt)}
                  </small>
                  {g.lastReadAt && (
                    <small>
                      Last read · {g.lastTool} · {displayTime(g.lastReadAt)}
                    </small>
                  )}
                </div>
                <button
                  className="button-link"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      await api(base + '/grants/' + encodeURIComponent(g.id), { method: 'DELETE' });
                      if (issued?.grant.id === g.id) setIssued(undefined);
                      await state.refetch();
                    })
                  }
                >
                  Revoke
                </button>
              </div>
            ))}
          </section>
        )}
        {live && <ClientConfig demo={false} />}
      </section>
      {accessMap}
    </div>
  );
}
