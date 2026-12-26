import { useEffect, useRef, useState, type RefObject } from 'react';
import {
  ArrowUpRightRegular,
  ChatRegular,
  DataBarHorizontalRegular,
  DataLineRegular,
  SendRegular,
  ShieldCheckmarkRegular,
  TableRegular,
  WindowRegular,
} from '@fluentui/react-icons';
import { linkHref } from '../router.js';
import {
  filterLabel,
  modelName,
  money,
  revenueGraph,
  type RevenueAmounts,
  type RevenueModel,
} from '../revenue/evidence.js';
import { looksSensitive } from './manifest.js';
import {
  requiredScope,
  starter,
  suggestions,
  type DemoScope,
  type Intent,
} from './revenue-questions.js';
import type { DemoAnswer } from './mcp-simulation.js';

export type Turn = { text: string; intent?: Intent; answer?: DemoAnswer; note?: string };
export const lastAnswer = (turns: Turn[]) => turns.findLast((turn) => turn.answer);

const visualIcons = new Map<string, typeof WindowRegular>(
  Object.entries({
    cardVisual: WindowRegular,
    barChart: DataBarHorizontalRegular,
    lineChart: DataLineRegular,
    pivotTable: TableRegular,
  }),
);

function Evidence({ to, label = 'Verify in Graph Explorer' }: { to: string; label?: string }) {
  return (
    <a className="text-link" target="_blank" rel="noreferrer" href={linkHref(to)}>
      {label} <ArrowUpRightRegular aria-hidden />
    </a>
  );
}

function Comparison({
  amounts,
  intent,
  observedAt,
}: {
  amounts: Pick<RevenueAmounts, 'finance' | 'sales' | 'rebates'>;
  intent: Intent;
  observedAt: string;
}) {
  const { sales, finance, rebates } = amounts;
  const aligned = intent.topic === 'alignment';
  const rebate = intent.topic === 'rebates';
  return (
    <>
      <h3>
        {aligned
          ? 'Deducting rebates would bring Sales to ' + money(sales - rebates)
          : rebate
            ? 'Rebates account for ' + money(rebates)
            : rebates === 0
              ? 'Finance and Sales agree for this selection'
              : 'Finance reports ' + money(sales - finance) + ' less than Sales'}
      </h3>
      <div className="mcp-attribution">
        <span>MetricGraph MCP</span> Definition evidence
      </div>
      <p>
        Both subtract returns and discounts from gross sales. Only Finance also deducts post-invoice
        rebates.
      </p>
      <div className="mcp-attribution is-iq">
        <span>Microsoft Fabric IQ MCP</span> Two simulated queries
      </div>
      <div className="mcp-totals">
        <div>
          <span>Sales</span>
          <strong>{money(sales)}</strong>
        </div>
        <div>
          <span>Less rebates</span>
          <strong>{money(rebates)}</strong>
        </div>
        <div>
          <span>Finance</span>
          <strong>{money(finance)}</strong>
        </div>
      </div>
      <p className="mcp-source">{filterLabel(intent.filter)} · USD · Simulated rebates</p>
      {aligned && (
        <p>
          The remaining gap would be {money(sales - rebates - finance)}. This is a preview. Both
          models are unchanged.
        </p>
      )}
      <Evidence
        to={revenueGraph(
          'wwi-finance',
          rebate ? 'rebates' : 'comparison',
          observedAt,
          intent.filter,
        )}
        label={rebate ? 'Trace rebates in Graph Explorer' : 'Compare in Graph Explorer'}
      />
    </>
  );
}

function Visuals({
  match,
  usage,
}: {
  match: Extract<DemoAnswer, { kind: 'visuals' }>['matches'][number];
  usage: Intent['usage'];
}) {
  const { count, direct } = match;
  const qualifier = usage === 'all' ? '' : usage + ' ';
  return (
    <>
      <h3>
        {count
          ? count +
            ' ' +
            qualifier +
            'Power BI visual' +
            (count === 1 ? '' : 's') +
            ' depend' +
            (count === 1 ? 's' : '') +
            ' on Net Revenue'
          : 'No ' + qualifier + 'visuals found in this snapshot'}
      </h3>
      {count > 0 && usage === 'all' && (
        <p>
          {direct} direct · {count - direct} through dependent measures
        </p>
      )}
      {match.partial && <p>Coverage is partial. Other visuals may be missing.</p>}
      {match.pages.map((group, i) => (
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
    </>
  );
}

function Answer({ answer, intent }: { answer: DemoAnswer; intent: Intent }) {
  function graph(model: RevenueModel, target: 'visuals' | 'inputs' | 'dependents') {
    return (
      <Evidence
        to={revenueGraph(model, target, answer.observedAt)}
        label={
          intent.model === 'both'
            ? 'Verify ' + modelName(model) + ' in Graph Explorer'
            : 'Verify in Graph Explorer'
        }
      />
    );
  }
  if (answer.kind === 'total')
    return (
      <>
        <div className="mcp-attribution is-iq">
          <span>Microsoft Fabric IQ MCP</span> Simulated query
        </div>
        {answer.totals.map((t) => (
          <h3 key={t.model}>
            {modelName(t.model)} Net Revenue was {money(t.cents)}
          </h3>
        ))}
        <p>{filterLabel(intent.filter)} · USD · WWI sample</p>
        <p>
          {intent.evidenceOnly
            ? 'Open ExecuteQuery in Access activity to inspect the saved result.'
            : 'Ask why Finance and Sales differ to check the definitions with MetricGraph.'}
        </p>
      </>
    );
  if (answer.kind === 'records')
    return (
      <>
        <h3>
          {intent.topic === 'governance'
            ? 'I can’t verify approval for board reporting'
            : 'There’s no earlier scan to compare'}
        </h3>
        <p>
          {intent.topic === 'governance'
            ? 'Check with the metric steward before using these figures. The WWI sample has no verified board approval.'
            : 'Comparing two models today cannot establish when their definitions diverged. I need a previous scan of the same model.'}
        </p>
        {answer.records.map((r) => (
          <div className="mcp-record cx-between" key={r.model}>
            <strong>
              {modelName(r.model)} · {r.label}
            </strong>
            {graph(r.model, 'inputs')}
          </div>
        ))}
      </>
    );
  if (answer.kind === 'definitions')
    return (
      <>
        <h3>Only Finance includes {answer.primaryOnlyInputs.join(', ')}</h3>
        <p>
          Both use {new Intl.ListFormat('en-US').format(answer.sharedInputs)}. This comparison
          checks their dependencies without reading amounts.
        </p>
        <div className="mcp-evidence-links">
          {graph('wwi-finance', 'inputs')}
          {graph('wwi-sales', 'inputs')}
        </div>
      </>
    );
  if (intent.evidenceOnly) {
    return (
      <div className="mcp-evidence-links">
        <p>Open the evidence behind my last answer. These links require no new simulated reads.</p>
        {answer.kind === 'amounts' ? (
          <>
            <small>{filterLabel(intent.filter)}</small>
            <Evidence
              to={revenueGraph('wwi-finance', 'comparison', answer.observedAt, intent.filter)}
              label="Finance definition in Graph Explorer"
            />
            <Evidence
              to={revenueGraph('wwi-sales', 'comparison', answer.observedAt, intent.filter)}
              label="Sales definition in Graph Explorer"
            />
            <Evidence
              to={revenueGraph('wwi-finance', 'rebates', answer.observedAt, intent.filter)}
              label="Trace rebates in Graph Explorer"
            />
          </>
        ) : (
          (answer.kind === 'visuals' ? answer.matches : answer.paths).map(({ model }) => (
            <div key={model}>
              {graph(
                model,
                answer.kind === 'visuals'
                  ? 'visuals'
                  : intent.topic === 'inputs'
                    ? 'inputs'
                    : 'dependents',
              )}
            </div>
          ))
        )}
      </div>
    );
  }
  if (answer.kind === 'amounts') return <Comparison {...answer} intent={intent} />;
  const inputs = intent.topic === 'inputs';
  return (
    <>
      {(intent.filter.period || intent.filter.territory) && (
        <p>Model dependencies are the same across dates and territories.</p>
      )}
      {answer.kind === 'visuals'
        ? answer.matches.map((match) => (
            <div key={match.model} className="mcp-result">
              <small>{modelName(match.model)}</small>
              <Visuals match={match} usage={intent.usage} />
              {graph(match.model, 'visuals')}
            </div>
          ))
        : answer.paths.map(({ model, names, partial, origins, transformations }) => (
            <div key={model} className="mcp-result">
              <small>{modelName(model)}</small>
              <h3>{inputs ? 'What feeds Net Revenue' : 'Measures that depend on Net Revenue'}</h3>
              <p>
                {names.length
                  ? new Intl.ListFormat('en-US').format(names) + '.'
                  : 'No matching measures in this snapshot.'}
              </p>
              {partial ? (
                <p>Coverage is partial. Other measures may be missing.</p>
              ) : (
                inputs && (
                  <p>
                    {origins} source input{origins === 1 ? '' : 's'} · {transformations}{' '}
                    transformation{transformations === 1 ? '' : 's'}. Inspect the source columns and
                    proposed book of record in Graph Explorer.
                  </p>
                )
              )}
              {graph(model, inputs ? 'inputs' : 'dependents')}
            </div>
          ))}
    </>
  );
}

type Props = {
  turns: Turn[];
  scope: DemoScope;
  busy: boolean;
  active: boolean;
  expiresAt: number;
  prompt: RefObject<HTMLButtonElement | null>;
  ask: (text: string, approve?: boolean) => void;
  decline: () => void;
};

export function Conversation({
  turns,
  scope,
  busy,
  active,
  expiresAt,
  prompt,
  ask,
  decline,
}: Props) {
  const [draft, setDraft] = useState('');
  const input = useRef<HTMLTextAreaElement>(null);
  const composer = useRef<HTMLFormElement>(null);
  const chat = useRef<HTMLDivElement>(null);
  const consent = useRef<HTMLButtonElement>(null);
  const last = turns.at(-1);
  const awaiting = active && !!last?.intent && !last.answer && !last.note && !busy;
  const needed = last?.intent ? requiredScope(scope, last.intent) : scope;
  const totals = needed.fabricIq && !scope.fabricIq;
  const metadata = needed.metricGraph !== scope.metricGraph;
  const initialQuestion = starter(scope);
  const sensitive = looksSensitive(draft);
  const text = draft.trim() || (!last && !draft ? initialQuestion : '');
  useEffect(() => {
    if (!last || !active) return;
    const thread = chat.current;
    const latest = thread?.lastElementChild;
    if (thread && latest)
      thread.scrollTop =
        latest.getBoundingClientRect().top - thread.getBoundingClientRect().top + thread.scrollTop;
    if (awaiting) consent.current?.focus();
    else if (!busy) {
      input.current?.focus({ preventScroll: true });
      // Keep the answer and the follow-up field together after the chat grows.
      composer.current?.scrollIntoView({ block: 'nearest' });
    }
  }, [last, busy, active, awaiting]);
  function send(value: string) {
    if (!active || busy || !value || looksSensitive(value)) return;
    setDraft('');
    ask(value);
  }
  return (
    <>
      {last && (
        <div ref={chat} className="mcp-thread" role="log" aria-label="Conversation" tabIndex={0}>
          {turns.map((turn, i) => (
            <div className="mcp-turn" key={i}>
              <div className="mcp-prompt">
                <small>You</small>
                <strong>{turn.text}</strong>
              </div>
              <section className="mcp-answer" aria-label="Simulated AI answer">
                <div className="mcp-label">
                  <ChatRegular aria-hidden /> Your AI · Simulated answer
                </div>
                {turn.answer && turn.intent ? (
                  <>
                    {turn.answer.kind !== 'amounts' && turn.answer.kind !== 'total' && (
                      <div className="mcp-attribution">
                        <span>MetricGraph MCP</span>{' '}
                        {turn.intent.evidenceOnly ? 'Saved evidence' : 'Scanned metadata'}
                      </div>
                    )}
                    <Answer answer={turn.answer} intent={turn.intent} />
                  </>
                ) : turn.note ? (
                  <p>{turn.note}</p>
                ) : awaiting ? (
                  <div className="mcp-request">
                    <h3>
                      {metadata && totals
                        ? 'Use both providers for this question?'
                        : totals
                          ? 'Allow Fabric IQ sample totals?'
                          : scope.metricGraph === 'off'
                            ? 'Allow MetricGraph metadata?'
                            : 'Include WWI Sales?'}
                    </h3>
                    {metadata && (
                      <p>
                        <strong>MetricGraph MCP</strong> needs read-only access to definitions,
                        governance and visual dependencies in{' '}
                        {scope.metricGraph === 'finance'
                          ? 'WWI Sales'
                          : needed.metricGraph === 'both'
                            ? 'WWI Finance and Sales'
                            : 'WWI Finance'}
                        .
                      </p>
                    )}
                    {totals && (
                      <p>
                        <strong>Microsoft Fabric IQ MCP</strong> needs simulated Power BI queries
                        for WWI Finance and Sales totals, including rebates, by month and territory.
                      </p>
                    )}
                    <p>
                      Access still expires at {new Date(expiresAt).toLocaleTimeString()}. You can
                      revoke each provider separately.
                    </p>
                    <div className="cx-actions">
                      <button
                        type="button"
                        className="button-link primary"
                        ref={consent}
                        onClick={() => ask(turn.text, true)}
                      >
                        <ShieldCheckmarkRegular />
                        {totals
                          ? turn.intent?.topic === 'total'
                            ? 'Allow Fabric IQ totals'
                            : 'Allow comparison'
                          : scope.metricGraph === 'off'
                            ? 'Allow MetricGraph'
                            : 'Allow Sales metadata'}
                      </button>
                      <button type="button" className="text-link" onClick={decline}>
                        {scope.fabricIq
                          ? 'Keep current access'
                          : scope.metricGraph === 'finance'
                            ? 'Keep Finance only'
                            : 'Keep metadata only'}
                      </button>
                    </div>
                  </div>
                ) : (
                  <p>Checking the WWI sample…</p>
                )}
              </section>
            </div>
          ))}
        </div>
      )}
      {active && !awaiting && (
        <form
          ref={composer}
          className="mcp-chat"
          onSubmit={(e) => {
            e.preventDefault();
            send(text);
          }}
        >
          <div className="mcp-composer">
            <label htmlFor="mcp-question">
              {last ? 'Ask a follow-up' : 'Ask about Net Revenue'}
            </label>
            <textarea
              ref={input}
              id="mcp-question"
              rows={2}
              maxLength={500}
              autoComplete="off"
              spellCheck={false}
              readOnly={busy}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder={last ? 'Type your next question…' : initialQuestion}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  send(text);
                }
              }}
            />
            <div className="cx-between">
              <small>Local simulation · No AI calls</small>
              <button
                type="submit"
                className="button-link primary"
                ref={prompt}
                disabled={busy || !text || sensitive}
              >
                <SendRegular />
                {busy ? 'Checking…' : 'Ask my AI'}
              </button>
            </div>
          </div>
          {sensitive && <p role="alert">Remove credentials before asking a question.</p>}
          {!busy && (
            <div className="mcp-suggestions" role="group" aria-label="Suggested questions">
              {suggestions(lastAnswer(turns)?.intent)
                .filter((q) => last || q !== initialQuestion)
                .map((q) => (
                  <button key={q} type="button" onClick={() => send(q)}>
                    {q}
                  </button>
                ))}
            </div>
          )}
        </form>
      )}
    </>
  );
}
