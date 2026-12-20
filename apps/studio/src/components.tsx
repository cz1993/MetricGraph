import { StudioDrawing, type Drawing } from './StudioDrawing.js';
import type { KeyboardEvent, ReactNode } from 'react';
import {
  ArrowRightRegular,
  CheckmarkCircleRegular,
  WarningRegular,
  DismissCircleRegular,
  InfoRegular,
  TagRegular,
} from '@fluentui/react-icons';

export function StatusBadge({
  children,
  tone = 'neutral',
}: {
  children: ReactNode;
  tone?: string;
}) {
  const Icon =
    tone === 'success'
      ? CheckmarkCircleRegular
      : tone === 'danger'
        ? DismissCircleRegular
        : tone === 'warning'
          ? WarningRegular
          : tone === 'info'
            ? InfoRegular
            : TagRegular;
  const simple =
    typeof children === 'string' &&
    /^(APPROVED|CANDIDATE|DRAFT|HIGH|MEDIUM|LOW|CRITICAL|PENDING|REJECTED|ACTIVE|EXPIRED|OBSERVED|DISABLED)$/.test(
      children,
    );
  return (
    <span className={`status-badge ${tone}`}>
      <Icon aria-hidden />
      <span className={simple ? 'state-name' : undefined}>{children}</span>
    </span>
  );
}

export function CoverageBadge({ state }: { state: string }) {
  const normalized = state.toLowerCase();
  const Icon =
    normalized === 'complete' || normalized === 'approved'
      ? CheckmarkCircleRegular
      : WarningRegular;
  return (
    <span className={`coverage-badge ${normalized}`}>
      <Icon aria-hidden />
      <span className="state-name">{state.replaceAll('_', ' ')}</span>
    </span>
  );
}

export function PageHeader({
  title,
  description,
  drawing,
}: {
  title: string;
  description: string;
  drawing: Drawing;
}) {
  return (
    <header className="page-header">
      <div>
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <StudioDrawing kind={drawing} />
    </header>
  );
}

export function MetricCard({
  label,
  value,
  meta,
  tone = 'accent',
}: {
  label: string;
  value: string | number;
  meta: string;
  tone?: string;
}) {
  return (
    <article className={`metric-card ${tone}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      <small>{meta}</small>
    </article>
  );
}

export function EmptyState({ title, body }: { title: string; body: string }) {
  return (
    <div className="empty-state">
      <StudioDrawing kind="search" />
      <h3>{title}</h3>
      <p>{body}</p>
    </div>
  );
}

export function LoadingState({ label = 'Loading current evidence' }: { label?: string }) {
  return (
    <div className="loading-state" role="status">
      <span className="loading-lines" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      <span>{label}</span>
    </div>
  );
}

export function ErrorState({ error, retry }: { error: Error; retry?: () => void }) {
  return (
    <div className="notice error" role="alert">
      <WarningRegular aria-hidden />
      <div>
        <strong>We could not load this view.</strong>
        <p>{error.message}</p>
        {retry ? (
          <button type="button" className="button-link" onClick={retry}>
            Try again
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function SectionTitle({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <div className="section-title">
      <h2>{title}</h2>
      {action}
    </div>
  );
}

export function ExplanationPath({ items }: { items: string[] }) {
  return (
    <ol className="explanation-path" aria-label="Relationship explanation">
      {items.map((item, index) => (
        <li key={`${item}-${index}`}>
          <span>{item}</span>
          {index < items.length - 1 ? <ArrowRightRegular aria-hidden /> : null}
        </li>
      ))}
    </ol>
  );
}

// Scroll only the tray, never the page. A selected tab may start outside the
// visible area after navigation, orientation changes or a sidebar resize.
export function revealSelectedTab(tab: HTMLButtonElement | null) {
  const tray = tab?.parentElement;
  if (!tab || !tray) return;
  const observer = new ResizeObserver(() => {
    const { left, right } = tab.getBoundingClientRect();
    const bounds = tray.getBoundingClientRect();
    if (left < bounds.left || right > bounds.right) {
      tray.scrollLeft += (left + right - bounds.left - bounds.right) / 2;
    }
  });
  observer.observe(tray);
  observer.observe(tab);
  return () => observer.disconnect();
}

export function moveTab(event: KeyboardEvent<HTMLButtonElement>) {
  const list = event.currentTarget.parentElement;
  if (!list) return;
  const tabs = Array.from(list.querySelectorAll('button'));
  const index = tabs.indexOf(event.currentTarget);
  const last = tabs.length - 1;
  const next =
    event.key === 'ArrowRight'
      ? (index + 1) % tabs.length
      : event.key === 'ArrowLeft'
        ? (index + last) % tabs.length
        : event.key === 'Home'
          ? 0
          : event.key === 'End'
            ? last
            : null;
  if (next === null) return;
  event.preventDefault();
  tabs[next]?.focus();
  tabs[next]?.click();
}
