import { Button, Textarea } from '@fluentui/react-components';
import { DatabaseSearchRegular, PlayRegular } from '@fluentui/react-icons';
import type { ScanJob } from '@metricgraph/contracts';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { queries, api, type ResolutionView } from '../api.js';
import { CoverageBadge, ErrorState, LoadingState, MetricCard, StatusBadge } from '../components.js';
import { AccessMap, Identity, type Method } from './AccessMap.js';
import { localOptions, type Options } from './session.js';
import { looksSensitive, matchManifest, type Workspace } from './manifest.js';
import { CliSetup } from './CliSetup.js';
import { McpSetup } from './McpSetup.js';

type Props = {
  method: Method;
  data: Awaited<ReturnType<typeof queries.capabilities>>;
  onStarted: (s: ScanJob) => void;
};
export function ConnectionSetup({ method, data, onStarted }: Props) {
  const sample = data.provider === 'synthetic';
  const session = useQuery({ queryKey: ['session'], queryFn: queries.session });
  const options = useQuery({
    queryKey: ['auth-options'],
    queryFn: () =>
      import.meta.env.VITE_METRICGRAPH_STATIC_DEMO === 'true'
        ? localOptions
        : api<Options>('/api/v1/auth/options'),
    staleTime: Infinity,
  });
  const client = useQueryClient();
  const [workspaceText, setWorkspaceText] = useState(
    sample ? 'Corporate Finance\nExecutive Analytics\nRegional Sales' : '',
  );
  const [resolved, setResolved] = useState<ResolutionView[]>([]);
  const [chosen, setChosen] = useState<Record<string, string>>({});
  const [preflight, setPreflight] = useState<Awaited<ReturnType<typeof queries.preflight>> | null>(
    null,
  );
  const selectedIds = resolved
    .map((item) => item.workspaceId ?? chosen[item.inputName])
    .filter((id): id is string => typeof id === 'string' && !!id);
  const resolveMutation = useMutation({
    mutationFn: async (rows: Workspace[] | null) => {
      const names = [
        ...new Set(
          rows
            ? rows.map((r) => r.name)
            : workspaceText
                .split('\n')
                .map((n) => n.trim())
                .filter(Boolean),
        ),
      ];
      if (
        !names.length ||
        names.length > 1000 ||
        names.some(
          (n) => n.length > 256 || looksSensitive(n) || n.startsWith('{') || n.startsWith('['),
        )
      )
        throw new Error('Enter only workspace names, one per line. Never paste credentials.');
      const { items } = await queries.resolve(names);
      return rows ? matchManifest(rows, items) : items;
    },
    onSuccess: (items) => setResolved(items),
  });
  const preflightMutation = useMutation({ mutationFn: queries.preflight, onSuccess: setPreflight });
  const checked =
    !!preflight &&
    preflight.counts.workspaces === selectedIds.length &&
    selectedIds.length === resolved.length;
  const createMutation = useMutation({
    mutationFn: async () => {
      if (!checked || !session.data?.actor.tenantId)
        throw new Error('Review your current workspace selection before starting a scan.');
      const created = await queries.createScope({
        name: 'Enterprise KPI scope',
        tenantId: session.data.actor.tenantId,
        workspaceIds: selectedIds,
        inputNames: resolved.map((i) => i.inputName),
        externalDependencyPolicy: 'PROMPT_TO_EXPAND',
      });
      void client.invalidateQueries({ queryKey: ['scopes'] });
      return queries.startScan(created.item.id);
    },
    onSuccess: ({ item }) => {
      setPreflight(null);
      onStarted(item);
    },
  });
  const busy = resolveMutation.isPending || createMutation.isPending || preflightMutation.isPending;
  const resetCheck = () => {
    setPreflight(null);
    preflightMutation.reset();
    createMutation.reset();
  };
  const reset = () => {
    resetCheck();
    resolveMutation.reset();
    setChosen({});
    setResolved([]);
  };
  function resolve(rows: Workspace[] | null) {
    reset();
    resolveMutation.mutate(rows);
  }
  if (session.error || options.error)
    return <ErrorState error={(session.error ?? options.error)!} />;
  if (!session.data || !options.data) return <LoadingState />;
  const actor = session.data.actor;
  const admin = actor.roles.includes('Administrator');
  const cli = method === 'fabric' || method === 'powerbi';
  const duplicate = selectedIds.length !== new Set(selectedIds).size;
  return (
    <>
      <div className="cx-grid">
        <section className="panel cx-setup">
          {method === 'mcp' ? (
            <McpSetup />
          ) : (
            <>
              {!cli && (
                <Identity
                  method={method}
                  actor={actor}
                  options={options.data}
                  demo={options.data.mode === 'development'}
                />
              )}
              {!admin ? (
                <p className="cx-callout">
                  An administrator must select workspaces and run scans. Your account can use
                  metadata already granted to you.
                </p>
              ) : cli ? (
                <CliSetup
                  method={method}
                  demo={sample}
                  busy={busy}
                  onChange={reset}
                  onResolve={resolve}
                />
              ) : (
                <>
                  <div className="cx-workspaces">
                    <h3>Choose Fabric workspaces</h3>
                    <p>Enter one name per line. Review the exact workspace IDs before scanning.</p>
                  </div>
                  <label className="field">
                    <span>Workspace names</span>
                    <Textarea
                      rows={3}
                      value={workspaceText}
                      disabled={busy}
                      onChange={(_, v) => {
                        reset();
                        setWorkspaceText(v.value);
                      }}
                    />
                  </label>
                  <div className="cx-actions">
                    <Button
                      appearance="primary"
                      className="primary"
                      icon={<DatabaseSearchRegular />}
                      disabled={busy || !workspaceText.trim()}
                      onClick={() => resolve(null)}
                    >
                      {resolveMutation.isPending ? 'Resolving…' : 'Resolve and check access'}
                    </Button>
                    <small>{sample ? 'Local check only' : 'No scan yet'}</small>
                  </div>
                </>
              )}
              {resolveMutation.error && <p role="alert">{resolveMutation.error.message}</p>}
              {resolved.length > 0 && (
                <a
                  className="text-link"
                  href="#cx-resolved"
                  onClick={(e) => {
                    e.preventDefault();
                    document.getElementById('cx-resolved')?.focus();
                  }}
                >
                  Review {resolved.length} workspace{resolved.length === 1 ? '' : 's'} below ↓
                </a>
              )}
            </>
          )}
        </section>
        <AccessMap data={data} method={method} selected={selectedIds.length} checked={checked} />
      </div>
      {duplicate && <p role="alert">Choose each workspace only once before running preflight.</p>}
      {preflightMutation.error && <ErrorState error={preflightMutation.error} />}
      {createMutation.error && <ErrorState error={createMutation.error} />}
      {resolved.length ? (
        <section className="panel resolution-panel" id="cx-resolved" tabIndex={-1}>
          <div className="step-heading">
            <div>
              <h2>Confirm resolved workspace IDs</h2>
              <p>
                Ambiguous names require an explicit choice. Renames will not silently change this
                scope.
              </p>
            </div>
            <span className="step-number" aria-hidden="true">
              2
            </span>
          </div>
          <div className="table-wrap" role="region" aria-label="Workspace resolutions" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  <th>Input name</th>
                  <th>Resolution</th>
                  <th>Stable workspace ID</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {resolved.map((item) => (
                  <tr key={item.workspaceId ?? item.inputName}>
                    <td>
                      <strong>{item.inputName}</strong>
                    </td>
                    <td>
                      {item.status === 'AMBIGUOUS' ? (
                        <select
                          aria-label={`Select ${item.inputName} workspace`}
                          value={chosen[item.inputName] ?? ''}
                          disabled={busy}
                          onChange={(event) => {
                            resetCheck();
                            setChosen((value) => ({
                              ...value,
                              [item.inputName]: event.target.value,
                            }));
                          }}
                        >
                          <option value="">Choose exact workspace…</option>
                          {item.candidates.map((candidate) => (
                            <option key={candidate.workspaceId} value={candidate.workspaceId}>
                              {candidate.displayName} · …{candidate.workspaceId.slice(-4)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        (item.message ?? item.displayName)
                      )}
                    </td>
                    <td>
                      <code>{item.workspaceId ?? chosen[item.inputName] ?? 'Not resolved'}</code>
                    </td>
                    <td>
                      <StatusBadge
                        tone={
                          item.status === 'MATCHED'
                            ? 'success'
                            : item.status === 'AMBIGUOUS'
                              ? 'warning'
                              : 'danger'
                        }
                      >
                        {item.status}
                      </StatusBadge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="resolution-actions">
            <span>
              {selectedIds.length} of {resolved.length} selected
            </span>
            <Button
              appearance="primary"
              className="primary"
              disabled={duplicate || selectedIds.length !== resolved.length || busy}
              onClick={() => {
                resetCheck();
                preflightMutation.mutate(selectedIds);
              }}
            >
              {preflightMutation.isPending ? 'Checking…' : 'Run capability preflight'}
            </Button>
          </div>
        </section>
      ) : null}
      {preflight ? (
        <section className="panel preflight-panel">
          <div className="step-heading">
            <div>
              <h2>Review expected scan coverage</h2>
              <p>
                The scan follows source connections, upstream items and model fields through to
                report visuals. Access limits appear in Data lineage.
              </p>
            </div>
            <span className="step-number" aria-hidden="true">
              3
            </span>
          </div>
          <section className="metric-grid compact">
            <MetricCard
              label="Workspaces"
              value={preflight.counts.workspaces}
              meta="Resolved root scope"
            />
            <MetricCard
              label="Semantic models"
              value={preflight.counts.semanticModels}
              meta="Metadata inventory"
              tone="blue"
            />
            <MetricCard
              label="Reports"
              value={preflight.counts.reports}
              meta={
                sample
                  ? `${preflight.counts.visualUsageReports} with visual usage`
                  : 'Visual bindings checked during scan'
              }
              tone="amber"
            />
          </section>
          {checked ? (
            <div className="cx-callout">
              <strong>
                {sample ? 'Sample scan' : 'Scan authorization'} · {selectedIds.length} workspace
                {selectedIds.length === 1 ? '' : 's'}
              </strong>
              <p>
                {sample
                  ? 'This demonstration uses sample metadata and never contacts Microsoft.'
                  : 'Starting the scan saves this scope and the selected metadata, including names, DAX and lineage, in the registry. No fact rows are requested.'}{' '}
                MetricGraph does not publish changes. AI access stays separate.
              </p>
              {!sample && (
                <p>
                  Linked models may add dependency evidence outside these workspaces. Reading the
                  saved metadata requires a separate scope grant.
                </p>
              )}
              <p>
                {resolved
                  .map(
                    (item) =>
                      item.candidates.find((c) => selectedIds.includes(c.workspaceId))
                        ?.displayName ?? item.inputName,
                  )
                  .join(' · ')}
              </p>
            </div>
          ) : (
            <p role="alert">
              A workspace is unavailable. Resolve the selection again before scanning.
            </p>
          )}
          <div className="preflight-actions">
            <div>
              <CoverageBadge
                state={
                  checked &&
                  sample &&
                  preflight.counts.accessibleReports === preflight.counts.reports
                    ? 'COMPLETE'
                    : 'PARTIAL'
                }
              />
              <span>
                {preflight.counts.accessibleReports} of {preflight.counts.reports} reports
                {sample ? 'accessible' : 'listed · definition access unverified'}
              </span>
            </div>
            <Button
              appearance="primary"
              className="primary"
              icon={<PlayRegular />}
              disabled={busy || !checked}
              onClick={() => createMutation.mutate()}
            >
              {createMutation.isPending ? 'Creating scope…' : 'Start initial scan'}
            </Button>
          </div>
        </section>
      ) : null}
    </>
  );
}
