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
  isAmount,
  question,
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
  amounts: RevenueAmounts;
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
      <p>
        Both start with gross sales and subtract returns and discounts. Finance also deducts
        post-invoice rebates. Sales leaves them out of Net Revenue.
      </p>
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
        : answer.paths.map(({ model, names, partial }) => (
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
                    Inspect the formula, source columns and proposed book of record in Graph
                    Explorer.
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
  const totals = !!last?.intent && isAmount(last.intent);
  const sensitive = looksSensitive(draft);
  const text = draft.trim() || (!last && !draft ? question : '');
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
                  <Answer answer={turn.answer} intent={turn.intent} />
                ) : turn.note ? (
                  <p>{turn.note}</p>
                ) : awaiting ? (
                  <div className="mcp-request">
                    <h3>
                      {scope === 'finance' ? 'Include WWI Sales?' : 'Include WWI sample totals?'}
                    </h3>
                    <p>
                      {scope === 'finance' && 'Allow the same read-only metadata in WWI Sales. '}
                      {totals
                        ? 'To explain the gap, also allow sample totals by month and territory. Studio calculates them separately from MCP.'
                        : 'This question only needs metadata. Sample totals stay off.'}
                    </p>
                    <p>
                      Access still expires at {new Date(expiresAt).toLocaleTimeString()}. Revoke all
                      permissions together at any time.
                    </p>
                    <div className="cx-actions">
                      <button
                        type="button"
                        className="button-link primary"
                        ref={consent}
                        onClick={() => ask(turn.text, true)}
                      >
                        <ShieldCheckmarkRegular />
                        {totals ? 'Allow comparison' : 'Allow Sales metadata'}
                      </button>
                      <button type="button" className="text-link" onClick={decline}>
                        {scope === 'finance' ? 'Keep Finance only' : 'Keep metadata only'}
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
              placeholder={last ? 'Type your next question…' : question}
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
              {suggestions(lastAnswer(turns)?.intent).map((q) => (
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
