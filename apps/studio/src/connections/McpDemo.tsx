import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowUpRightRegular,
  ArrowCounterclockwiseRegular,
  CheckmarkRegular,
  ChatRegular,
  DataBarHorizontalRegular,
  DataLineRegular,
  DatabaseRegular,
  LockClosedRegular,
  PlugConnectedRegular,
  SendRegular,
  ShieldCheckmarkRegular,
  TableRegular,
  WindowRegular,
} from '@fluentui/react-icons';
import { api } from '../api.js';
import { StatusBadge } from '../components.js';
import { linkHref } from '../router.js';
import {
  askAboutVisuals,
  demoSelection,
  question,
  type DemoAnswer,
  type DemoRead,
  type ToolPreview,
} from './mcp-simulation.js';
import './mcp-demo.css';

type Props = {
  previewBusy: boolean;
  clearPreview: () => void;
  minutes: number;
  preview: ReactNode;
  accessMap: ReactNode;
  client: ReactNode;
};
type Event = { time: number; title: string; detail: string; read?: DemoRead; blocked?: boolean };
type Demo = {
  phase: 'review' | 'active' | 'revoked' | 'expired';
  expiresAt: number;
  events: Event[];
  busy: boolean;
  answer?: DemoAnswer;
  error?: string;
};
const initial: Demo = { phase: 'review', expiresAt: 0, events: [], busy: false };
const localTime = (time: number) => new Date(time).toLocaleTimeString();
const visualIcons = new Map<string, typeof WindowRegular>(
  Object.entries({
    cardVisual: WindowRegular,
    barChart: DataBarHorizontalRegular,
    lineChart: DataLineRegular,
    pivotTable: TableRegular,
  }),
);

function Answer({ answer }: { answer: DemoAnswer }) {
  const { count, direct } = answer;
  const graph = linkHref(
    '/graph?' +
      new URLSearchParams({
        ...demoSelection,
        measureId: answer.measureId,
        lens: 'LINEAGE',
        layer: 'lineage',
        down: '1',
      }).toString(),
  );
  return (
    <section className="mcp-answer" aria-label="Simulated AI answer" aria-live="polite">
      <div className="mcp-label">
        <ChatRegular aria-hidden /> Your AI · Simulated answer
      </div>
      <h3>
        {count
          ? count +
            ' Power BI visual' +
            (count === 1 ? '' : 's') +
            ' depend' +
            (count === 1 ? 's' : '') +
            ' on Net Revenue'
          : 'No matching visuals found in this snapshot'}
      </h3>
      {count > 0 && (
        <p>
          {direct} direct · {count - direct} through dependent measures
        </p>
      )}
      {answer.partial && <p>Coverage is partial. Other visuals may be missing.</p>}
      {answer.pages.map((group, i) => (
        <div className="mcp-group" key={i}>
          <div className="mcp-page">
            <strong>{group.report}</strong>
            <span>{group.page} page</span>
          </div>
          <ul>
            {group.visuals
              .toSorted((a, b) => Number(b.direct) - Number(a.direct))
              .map((visual) => {
                const Icon = visualIcons.get(visual.type) ?? WindowRegular;
                return (
                  <li key={visual.id}>
                    <Icon aria-hidden />
                    <div>
                      <strong>{visual.name}</strong>
                      <small>
                        {[...(visual.direct ? ['Net Revenue'] : []), ...visual.via].join(' · ')}
                      </small>
                    </div>
                    <span className={visual.direct ? 'is-direct' : ''}>
                      {visual.direct ? 'Direct' : 'Indirect'}
                    </span>
                  </li>
                );
              })}
          </ul>
        </div>
      ))}
      <a className="text-link" target="_blank" rel="noreferrer" href={graph}>
        Verify in Graph Explorer <ArrowUpRightRegular aria-hidden />
      </a>
    </section>
  );
}

function Activity({ demo, revoke }: { demo: Demo; revoke: () => void }) {
  const active = demo.phase === 'active';
  const reads = demo.events.filter((e) => e.read).length;
  const blocked = demo.events.filter((e) => e.blocked).length;
  return (
    <section
      className="panel mcp-activity"
      id="mcp-activity"
      aria-labelledby="mcp-activity-title"
      tabIndex={-1}
    >
      <div className="cx-between">
        <h2 id="mcp-activity-title">Access activity</h2>
        <StatusBadge tone={active ? 'success' : 'warning'}>
          {active ? 'Active' : demo.phase === 'revoked' ? 'Revoked' : 'Expired'}
        </StatusBadge>
      </div>
      <p>
        WWI Finance · {reads} successful {reads === 1 ? 'read' : 'reads'} · {blocked} blocked
      </p>
      <ol aria-label="Demo access history">
        {demo.events.map((event, i) => (
          <li key={i} className={event.blocked ? 'is-blocked' : ''}>
            <span aria-hidden>
              {event.read ? (
                <PlugConnectedRegular />
              ) : event.blocked ? (
                <LockClosedRegular />
              ) : (
                <CheckmarkRegular />
              )}
            </span>
            <div>
              <div className="mcp-event">
                <strong>{event.title}</strong>
                <time dateTime={new Date(event.time).toISOString()}>{localTime(event.time)}</time>
              </div>
              {event.read ? (
                <details>
                  <summary>{event.detail}</summary>
                  <pre tabIndex={0} role="region" aria-label={event.title + ' sample response'}>
                    {JSON.stringify(event.read.payload, null, 2)}
                  </pre>
                </details>
              ) : (
                <p>{event.detail}</p>
              )}
            </div>
          </li>
        ))}
      </ol>
      {active && (
        <div className="cx-between mcp-revoke">
          <small>Expires at {localTime(demo.expiresAt)}</small>
          <button type="button" className="button-link" onClick={revoke}>
            <LockClosedRegular />
            Revoke access
          </button>
        </div>
      )}
      <p className="mcp-footnote">
        Simulation only. Leaving this view clears the grant and activity.
      </p>
    </section>
  );
}

export default function McpDemo({
  minutes,
  accessMap,
  client,
  preview,
  clearPreview,
  previewBusy,
}: Props) {
  const [demo, setDemo] = useState<Demo>(initial);
  const [consent, setConsent] = useState(false);
  const [reviewed, setReviewed] = useState(false);
  const prompt = useRef<HTMLButtonElement>(null);
  const consentControl = useRef<HTMLInputElement>(null);
  const stopped = useRef<HTMLDivElement>(null);
  const previousPhase = useRef(demo.phase);
  const request = useRef<AbortController | null>(null);
  const review = demo.phase === 'review',
    active = demo.phase === 'active';
  const closed = !review && !active;
  const blocked = !!demo.events.at(-1)?.blocked;
  const step = review ? 0 : closed || reviewed ? 3 : demo.answer ? 2 : 1;
  useEffect(() => {
    if (demo.phase === previousPhase.current) return;
    previousPhase.current = demo.phase;
    if (demo.phase === 'active') prompt.current?.focus();
    if (demo.phase === 'revoked') stopped.current?.focus();
    if (demo.phase === 'review') consentControl.current?.focus();
  }, [demo.phase]);
  const stop = useCallback((reason: 'expired' | 'revoked', time: number) => {
    request.current?.abort();
    request.current = null;
    const event = {
      time,
      title: reason === 'expired' ? 'Access expired' : 'Access revoked',
      detail: 'Future tool requests are blocked.',
    };
    setDemo((s) =>
      s.phase === 'active' ? { ...s, busy: false, phase: reason, events: [...s.events, event] } : s,
    );
  }, []);
  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(
      () => stop('expired', demo.expiresAt),
      Math.max(0, demo.expiresAt - Date.now()),
    );
    return () => window.clearTimeout(timer);
  }, [active, demo.expiresAt, stop]);
  function grant() {
    if (!consent || !review || previewBusy) return;
    clearPreview();
    const time = Date.now();
    setDemo({
      ...initial,
      phase: 'active',
      expiresAt: time + minutes * 60_000,
      events: [
        { time, title: 'Access granted', detail: 'Your AI · Read-only access to WWI Finance.' },
      ],
    });
    setConsent(false);
  }
  async function ask() {
    if (review || demo.busy || request.current) return;
    const time = Date.now();
    if (!active || time >= demo.expiresAt) {
      if (active) stop('expired', demo.expiresAt);
      const event = {
        time,
        title: 'Request blocked',
        detail: 'No metadata returned to the client.',
        blocked: true,
      };
      setDemo((s) => ({ ...s, events: [...s.events, event] }));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setDemo((s) => ({ ...s, busy: true, error: '' }));
    try {
      const answer = await askAboutVisuals(
        (tool) =>
          api<ToolPreview>('/api/v1/connections/mcp/preview', {
            method: 'POST',
            body: JSON.stringify({ ...demoSelection, tool }),
            signal: controller.signal,
          }),
        (read) => {
          const event = { time: Date.now(), title: read.tool, detail: read.summary, read };
          setDemo((s) => ({ ...s, events: [...s.events, event] }));
        },
        controller.signal,
        demo.expiresAt,
      );
      if (controller.signal.aborted) return;
      if (Date.now() >= demo.expiresAt) return stop('expired', demo.expiresAt);
      setDemo((s) => ({ ...s, busy: false, answer }));
    } catch {
      if (controller.signal.aborted) return;
      if (Date.now() >= demo.expiresAt) return stop('expired', demo.expiresAt);
      const event = {
        time: Date.now(),
        title: 'Question interrupted',
        detail: 'Sample evidence could not be verified.',
      };
      setDemo((s) => ({
        ...s,
        busy: false,
        error: 'Could not verify the WWI sample. Try again.',
        events: [...s.events, event],
      }));
    } finally {
      if (request.current === controller) request.current = null;
    }
  }
  function reset() {
    request.current?.abort();
    request.current = null;
    setDemo(initial);
    setReviewed(false);
    setConsent(false);
  }
  return (
    <>
      <div className="cx-grid mcp-sim">
        <section className="panel cx-setup mcp-demo" aria-label="MCP walkthrough">
          <div className="cx-between">
            <h2>Use your own AI</h2>
            <StatusBadge tone="info">Browser simulation</StatusBadge>
          </div>
          <p>
            Try Model Context Protocol (MCP) with sample data. No real grant, AI request or
            credentials.
          </p>
          <ol className="mcp-steps" aria-label="Simulation steps">
            {['Grant', 'Ask AI', 'Review', 'Revoke'].map((label, i) => (
              <li
                key={label}
                aria-current={i === step ? 'step' : undefined}
                className={i < step || closed ? 'is-done' : ''}
              >
                <span>{i < step || closed ? <CheckmarkRegular aria-hidden /> : i + 1}</span>
                {i === 3 && closed ? (demo.phase === 'expired' ? 'Expired' : 'Revoked') : label}
              </li>
            ))}
          </ol>
          {review ? (
            <div>
              <div className="mcp-model">
                <DatabaseRegular aria-hidden />
                <div>
                  <strong>Wide World Importers · WWI Finance</strong>
                  <small>One model · Read-only · {minutes} minutes</small>
                </div>
              </div>
              <div className="mcp-prompt">
                <small>Sample question</small>
                <strong>{question}</strong>
              </div>
              <label className="cx-check">
                <input
                  type="checkbox"
                  ref={consentControl}
                  checked={consent}
                  onChange={(e) => setConsent(e.target.checked)}
                />
                Allow my simulated AI client to read visible measures, relationships and report
                usage in this model.
              </label>
              <div className="mcp-consent-actions">
                <button
                  type="button"
                  className="button-link primary"
                  disabled={!consent || previewBusy}
                  onClick={grant}
                >
                  <ShieldCheckmarkRegular />
                  Grant demo access
                </button>
                {preview}
              </div>
            </div>
          ) : (
            <>
              <div className="mcp-prompt">
                <small>{demo.busy || demo.answer ? 'You' : 'Sample question'}</small>
                <strong>{question}</strong>
              </div>
              {closed && (
                <div className="cx-callout" role="status" tabIndex={-1} ref={stopped}>
                  <strong>
                    {blocked
                      ? 'Request blocked · No new metadata returned'
                      : demo.phase === 'expired'
                        ? 'Demo access expired'
                        : 'Demo access revoked'}
                  </strong>
                  <p>
                    {demo.answer
                      ? 'The previous answer stays visible. Revocation cannot recall information already shared.'
                      : 'The client can no longer read this model.'}
                  </p>
                </div>
              )}
              {demo.answer && <Answer answer={demo.answer} />}
              {active && demo.error && <p role="alert">{demo.error}</p>}
              <div className="cx-actions">
                {active && !demo.answer && (
                  <button
                    className="button-link primary"
                    type="button"
                    ref={prompt}
                    disabled={demo.busy}
                    onClick={() => void ask()}
                  >
                    <SendRegular />
                    {demo.busy ? 'Reading sample metadata…' : 'Ask my AI'}
                  </button>
                )}
                {closed && !blocked && (
                  <button type="button" className="button-link" onClick={() => void ask()}>
                    Try asking again
                  </button>
                )}
                {closed && (
                  <button type="button" className="button-link" onClick={reset}>
                    <ArrowCounterclockwiseRegular />
                    Reset demo
                  </button>
                )}
                <button
                  type="button"
                  className={demo.answer && active ? 'button-link primary' : 'text-link'}
                  aria-controls="mcp-activity"
                  onClick={() => {
                    if (demo.answer) setReviewed(true);
                    document.getElementById('mcp-activity')?.focus();
                  }}
                >
                  Review activity
                </button>
              </div>
              <p className="mcp-footnote" role="status">
                {demo.busy
                  ? 'Checking measure dependencies and report bindings…'
                  : demo.answer
                    ? 'WWI Finance snapshot · ' + new Date(demo.answer.observedAt).toLocaleString()
                    : 'This guided question uses three read-only MCP tools.'}
              </p>
            </>
          )}
        </section>
        {review ? accessMap : <Activity demo={demo} revoke={() => stop('revoked', Date.now())} />}
      </div>
      <div className="cx-grid mcp-extra">
        <section className="panel cx-setup">{client}</section>
        {!review && accessMap}
      </div>
    </>
  );
}
