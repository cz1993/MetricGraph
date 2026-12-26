import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import {
  ArrowCounterclockwiseRegular,
  CheckmarkRegular,
  DatabaseRegular,
  LockClosedRegular,
  PlugConnectedRegular,
  ShieldCheckmarkRegular,
} from '@fluentui/react-icons';
import { api } from '../api.js';
import { StatusBadge } from '../components.js';
import { demoScope, modelName, type RevenueSnapshot } from '../revenue/evidence.js';
import { Conversation, lastAnswer, type Turn } from './McpConversation.js';
import { askDemo, type DemoRead, type ToolPreview } from './mcp-simulation.js';
import { interpret, requiredScope, question, type DemoScope } from './revenue-questions.js';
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
  scope: DemoScope;
  turns: Turn[];
};
const initial: Demo = {
  phase: 'review',
  expiresAt: 0,
  events: [],
  busy: false,
  scope: 'finance',
  turns: [],
};
const localTime = (time: number) => new Date(time).toLocaleTimeString();
const finish = (turns: Turn[], update: Partial<Turn>) =>
  turns.map((turn, i) => (i === turns.length - 1 ? { ...turn, ...update } : turn));

function Activity({ demo, revoke }: { demo: Demo; revoke: () => void }) {
  const active = demo.phase === 'active';
  const log = useRef<HTMLOListElement>(null);
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }, [demo.events]);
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
        {demo.scope !== 'finance' ? 'WWI Finance + WWI Sales' : 'WWI Finance'} · {reads} successful{' '}
        {reads === 1 ? 'read' : 'reads'} · {blocked} blocked
      </p>
      <ol ref={log} aria-label="Demo access history">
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
              {demo.scope !== 'finance' && event.read && (
                <small className="mcp-event-model">
                  {event.read.model === 'both'
                    ? 'Studio · WWI sample'
                    : modelName(event.read.model)}
                </small>
              )}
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
        Leaving this view clears the simulated grant, chat and activity.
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
  const answer = lastAnswer(demo.turns)?.answer;
  const step = review ? 0 : closed || reviewed ? 3 : answer ? 2 : 1;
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
      s.phase === 'active'
        ? {
            ...s,
            busy: false,
            phase: reason,
            events: [...s.events, event],
            turns: s.turns.map((t) =>
              t.answer || t.note
                ? t
                : { ...t, note: 'Access ended before this question was answered.' },
            ),
          }
        : s,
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
  function decline() {
    if (Date.now() >= demo.expiresAt) return stop('expired', demo.expiresAt);
    const event = {
      time: Date.now(),
      title: 'Comparison declined',
      detail: 'Existing access is unchanged.',
    };
    setDemo((s) => ({
      ...s,
      events: [...s.events, event],
      turns: finish(s.turns, {
        note:
          demo.scope === 'finance'
            ? 'I kept access to Finance only. You can still ask about its measures or visuals.'
            : 'I kept metadata access for both models. No totals were read.',
      }),
    }));
  }
  async function ask(text: string, approve = false) {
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
    const last = demo.turns.at(-1);
    const pending = last?.intent && !last.answer && !last.note;
    if (!!pending !== approve) return;
    const previous = lastAnswer(demo.turns);
    const intent = approve ? last!.intent! : interpret(text, previous?.intent);
    if (typeof intent === 'string') {
      setDemo((s) => ({ ...s, turns: [...s.turns, { text, note: intent }] }));
      return;
    }
    if (intent.evidenceOnly && previous?.answer) {
      const turn = { text, intent, answer: previous.answer };
      setDemo((s) => ({ ...s, turns: [...s.turns, turn] }));
      return;
    }
    const turns = approve ? demo.turns : [...demo.turns, { text, intent }];
    const scope = requiredScope(demo.scope, intent);
    if (!approve && scope !== demo.scope) {
      setDemo((s) => ({
        ...s,
        turns,
        events: [
          ...s.events,
          {
            time,
            title: 'Permission requested',
            detail: 'Paused before reading any additional evidence.',
          },
        ],
      }));
      return;
    }
    const controller = new AbortController();
    request.current = controller;
    setDemo((s) => ({
      ...s,
      turns,
      busy: true,
      scope,
      events: approve
        ? [
            ...s.events,
            {
              time,
              title: scope === 'comparison' ? 'Comparison allowed' : 'Sales metadata allowed',
              detail:
                scope === 'comparison'
                  ? 'WWI Sales metadata and Studio sample totals. Original expiry retained.'
                  : 'WWI Sales metadata only. Original expiry retained.',
            },
          ]
        : s.events,
    }));
    try {
      const response = await askDemo(
        intent,
        {
          scope,
          signal: controller.signal,
          expiresAt: demo.expiresAt,
          ...(answer ? { observedAt: answer.observedAt } : {}),
        },
        {
          preview: (modelId, tool) =>
            api<ToolPreview>('/api/v1/connections/mcp/preview', {
              method: 'POST',
              body: JSON.stringify({ scopeId: demoScope, modelId, tool }),
              signal: controller.signal,
            }),
          summary: () => api<RevenueSnapshot>('/api/v1/demo/wwi', { signal: controller.signal }),
        },
        (read) => {
          const event = { time: Date.now(), title: read.tool, detail: read.summary, read };
          setDemo((s) => ({ ...s, events: [...s.events, event] }));
        },
      );
      if (controller.signal.aborted) return;
      if (Date.now() >= demo.expiresAt) return stop('expired', demo.expiresAt);
      setDemo((s) => ({ ...s, busy: false, turns: finish(s.turns, { answer: response }) }));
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
        turns: finish(s.turns, {
          note: 'I could not verify the WWI sample. Try again or reset the demo to load a fresh snapshot.',
        }),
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
            Ask about Net Revenue in your own words. This MCP simulation matches questions locally.
            No real grant, credentials or AI service.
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
                <small>Start here or type your own question</small>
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
              <Conversation
                turns={demo.turns}
                scope={demo.scope}
                busy={demo.busy}
                active={active}
                expiresAt={demo.expiresAt}
                prompt={prompt}
                ask={(text, approve) => void ask(text, approve)}
                decline={decline}
              />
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
                    {answer
                      ? 'Previous answers stay visible. Revocation cannot recall information already shared.'
                      : 'The client can no longer read the sample.'}
                  </p>
                </div>
              )}
              <div className="cx-actions mcp-review">
                {closed && !blocked && (
                  <button type="button" className="button-link" onClick={() => void ask('')}>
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
                  className="text-link"
                  aria-controls="mcp-activity"
                  onClick={() => {
                    if (answer) setReviewed(true);
                    document.getElementById('mcp-activity')?.focus();
                  }}
                >
                  Review activity
                </button>
              </div>
              <p className="mcp-footnote" role="status">
                {demo.busy
                  ? 'Checking sample evidence…'
                  : answer
                    ? 'WWI snapshot · ' + new Date(answer.observedAt).toLocaleString()
                    : 'Sales and sample totals require separate approval.'}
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
