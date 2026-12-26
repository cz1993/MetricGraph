import {
  AppsListDetailRegular,
  BranchRegular,
  OrganizationRegular,
  BookOpenRegular,
  DataAreaRegular,
  DatabaseSearchRegular,
  GridRegular,
  HomeRegular,
  SearchRegular,
  SettingsRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
  NavigationRegular,
  DismissRegular,
  BeakerRegular,
  DocumentRegular,
  ShieldCheckmarkRegular,
  TableRegular,
  QuestionCircleRegular,
  EditRegular,
  BuildingRegular,
  ChevronDownRegular,
} from '@fluentui/react-icons';
import { FluentProvider } from '@fluentui/react-components';
import { studioThemes } from './fluentTheme.js';
import { useQuery } from '@tanstack/react-query';
import { lazy, Suspense, useEffect, useState, useRef } from 'react';
import { LoadingState } from './components.js';
import { queries } from './api.js';
import { ReviewProvider } from './lineage/reviews.js';
import { Link, NavLink, useLocation, useNavigate } from './router.js';
import {
  CatalogPage,
  ConnectionsPage,
  AgentPage,
  GovernancePage,
  GraphPage,
  KpiRecordPage,
  MeasuresPage,
  OverviewPage,
  ReportDesignerPage,
  ReviewPage,
  SandboxPage,
  SearchPage,
  SettingsPage,
} from './Pages.js';

import { SignInGate } from './connections/SignIn.js';
import { clearLogin, signedInWith } from './connections/session.js';
const RevenuePage = lazy(() => import('./revenue/RevenuePage.js'));
const LineagePage = lazy(() => import('./lineage/LineagePage.js'));
const groups = [
  {
    name: 'Workspace',
    links: [
      ['/overview', 'Overview', HomeRegular],
      ['/reviews', 'Work Queue', AppsListDetailRegular],
      ['/catalog', 'KPI Catalog', BookOpenRegular],
      ['/governance', 'Governance', ShieldCheckmarkRegular],
    ],
  },
  {
    name: 'Explore',
    links: [
      ['/graph', 'Graph Explorer', GridRegular],
      ['/revenue', 'Revenue demo', DataAreaRegular],
      ['/lineage', 'Data lineage', BranchRegular],
      ['/ontology', 'Fabric ontology', OrganizationRegular],
      ['/measures', 'Measures', TableRegular],
    ],
  },
  {
    name: 'Create',
    links: [
      ['/agent', 'Draft & Simulate', EditRegular],
      ['/report-designer', 'Report Designer', DocumentRegular],
      ['/sandbox', 'Sandbox', BeakerRegular],
    ],
  },
  {
    name: 'Manage',
    links: [
      ['/connections', 'Connections', DatabaseSearchRegular],
      ['/settings', 'Settings', SettingsRegular],
    ],
  },
] as const;
const destinations = groups.flatMap(({ links }) => [...links]);
const staticDemo = import.meta.env.VITE_METRICGRAPH_STATIC_DEMO === 'true';

function Brand() {
  return (
    <span className="brand">
      <img src={import.meta.env.BASE_URL + 'favicon.svg'} alt="" width="40" height="40" />
      MetricGraph
    </span>
  );
}

function Navigation({ close }: { close?: () => void }) {
  const session = useQuery({ queryKey: ['session'], queryFn: queries.session });
  const demo = staticDemo || session.data?.actor.tenantId === 'synthetic-tenant';
  return (
    <>
      <div className="brand-row">
        <Brand />
        {close && (
          <button type="button" className="icon-button" aria-label="Close menu" onClick={close}>
            <DismissRegular />
          </button>
        )}
      </div>
      <nav aria-label="Workspace">
        {groups.map((group) => (
          <div className="nav-group" role="group" aria-label={group.name} key={group.name}>
            <span className="nav-heading">{group.name}</span>
            {group.links.map(([to, label, Icon]) =>
              to === '/revenue' && !demo ? null : (
                <NavLink
                  key={to}
                  to={to}
                  onClick={() => close?.()}
                  className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
                >
                  <Icon aria-hidden />
                  {label}
                </NavLink>
              ),
            )}
          </div>
        ))}
      </nav>
    </>
  );
}

function AppHeader({
  theme,
  setTheme,
}: {
  theme: 'light' | 'dark';
  setTheme: (value: 'light' | 'dark') => void;
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const [query, setQuery] = useState('');
  const search = useRef<HTMLInputElement>(null);
  const previous = useRef<HTMLElement | null>(null);
  const drawer = useRef<HTMLDialogElement>(null);
  const help = useRef<HTMLDialogElement>(null);
  const scopes = useQuery({ queryKey: ['scopes'], queryFn: queries.scopes });
  const session = useQuery({ queryKey: ['session'], queryFn: queries.session });
  const actor = session.data?.actor;
  const active = scopes.data?.items.filter((s) => s.status === 'ACTIVE') ?? [];
  const access = scopes.isError
    ? 'Scope unavailable'
    : scopes.isLoading
      ? 'Loading access…'
      : active.length === 1
        ? active[0]?.name
        : active.length
          ? active.length + ' active scopes'
          : 'No active scope';
  useEffect(() => {
    setQuery(
      location.pathname === '/search' ? (new URLSearchParams(location.search).get('q') ?? '') : '',
    );
  }, [location.pathname, location.search]);
  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if (
        (event.metaKey || event.ctrlKey) &&
        event.key.toLowerCase() === 'k' &&
        !document.querySelector('dialog[open]')
      ) {
        event.preventDefault();
        if (
          document.activeElement instanceof HTMLElement &&
          document.activeElement !== search.current
        )
          previous.current = document.activeElement;
        search.current?.focus();
        search.current?.select();
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => window.removeEventListener('keydown', shortcut);
  }, []);
  return (
    <>
      <header className="app-header">
        <button
          type="button"
          className="icon-button menu-toggle"
          aria-label="Open menu"
          onClick={() => drawer.current?.showModal()}
        >
          <NavigationRegular />
        </button>
        <img
          className="mobile-mark"
          src={import.meta.env.BASE_URL + 'favicon.svg'}
          alt="MetricGraph"
          width="32"
          height="32"
        />
        <dialog className="drawer" ref={drawer} aria-label="Navigation">
          <Navigation close={() => drawer.current?.close()} />
        </dialog>
        <div className="access">
          <BuildingRegular aria-hidden />
          <span>{access}</span>
        </div>
        <form
          className="global-search"
          role="search"
          onSubmit={(event) => {
            event.preventDefault();
            if (query.trim()) navigate('/search?q=' + encodeURIComponent(query.trim()));
          }}
        >
          <SearchRegular aria-hidden />
          <input
            name="q"
            autoComplete="off"
            aria-keyshortcuts="Control+k Meta+k"
            aria-label="Search MetricGraph"
            placeholder="Search KPIs, measures, reports…"
            ref={search}
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                setQuery('');
                if (previous.current?.isConnected) previous.current.focus();
                else search.current?.blur();
                previous.current = null;
              }
            }}
          />
          <span className="shortcut" aria-hidden="true">
            <kbd>{navigator.platform.includes('Mac') ? '⌘' : 'Ctrl'}</kbd>
            <kbd>K</kbd>
          </span>
        </form>
        <div className="utilities">
          <button
            type="button"
            className="icon-button"
            aria-label="Workspace help"
            onClick={() => help.current?.showModal()}
          >
            <QuestionCircleRegular />
          </button>
          <button
            type="button"
            className="icon-button"
            aria-label={'Use ' + (theme === 'dark' ? 'light' : 'dark') + ' theme'}
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
          >
            {theme === 'dark' ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
          </button>
          <button
            className="account"
            type="button"
            aria-label="Account and access"
            popoverTarget="identity"
          >
            <span>{actor?.id.slice(0, 2).toUpperCase() ?? '–'}</span>
            <ChevronDownRegular />
          </button>
          <div popover="auto" id="identity" className="floating-panel">
            <strong>
              {actor?.id ?? (session.isLoading ? 'Loading account…' : 'Account unavailable')}
            </strong>
            <p>{actor?.roles.join(', ') || 'No active roles'}</p>
            <h3>Active scopes</h3>
            <p>{active.length ? active.map((s) => s.name).join(', ') : access}</p>
            <Link
              className="text-link"
              to="/connections"
              onClick={() => document.getElementById('identity')?.hidePopover()}
            >
              Manage connections
            </Link>
            {signedInWith() && (
              <button className="button-link" onClick={clearLogin}>
                Sign out of MetricGraph
              </button>
            )}
          </div>
        </div>
        <dialog ref={help} aria-labelledby="help-heading" className="floating-panel">
          <form method="dialog">
            <button className="icon-button" aria-label="Close help">
              <DismissRegular />
            </button>
          </form>
          <h2 id="help-heading">Working in MetricGraph</h2>
          <h3>Find a definition</h3>
          <p>
            Press ⌘ K or Ctrl K to search. Open a KPI in the catalog to check the date, owner and
            approved implementation.
          </p>
          <h3>Resolve a conflict</h3>
          <p>
            Open Work Queue and choose Conflicting. Compare the formulas and affected reports before
            recording a decision.
          </p>
          <h3>Prepare a report</h3>
          <p>
            Confirm the model and effective date in Report Designer. Review coverage gaps before
            downloading a draft. Publication requires separate approval.
          </p>
        </dialog>
      </header>
      {!staticDemo && actor?.tenantId === 'synthetic-tenant' ? (
        <div className="mobile-environment">Synthetic data · Local demo</div>
      ) : null}
    </>
  );
}

function Sidebar() {
  const session = useQuery({ queryKey: ['session'], queryFn: queries.session });
  const demo = staticDemo || session.data?.actor.tenantId === 'synthetic-tenant';
  return (
    <aside className="sidebar" aria-label="MetricGraph workspace">
      <Navigation />
      <div className="environment">
        <DataAreaRegular aria-hidden />
        <span>
          {staticDemo
            ? 'Public demo'
            : demo
              ? 'Synthetic data'
              : session.data
                ? 'Metadata access'
                : 'Session status'}
          <small>
            {staticDemo
              ? 'Browser session only'
              : demo
                ? 'Local demo'
                : session.isError
                  ? 'Unavailable'
                  : session.isLoading
                    ? 'Connecting…'
                    : 'See Connections'}
          </small>
        </span>
      </div>
    </aside>
  );
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light',
  );
  function changeTheme(next: 'light' | 'dark') {
    document.documentElement.dataset.theme = next;
    setTheme(next);
    try {
      localStorage.setItem('metricgraph-theme', next);
    } catch {
      // The toggle still works for this visit when storage is unavailable.
    }
  }
  return (
    <FluentProvider
      theme={studioThemes[theme]}
      className={`app-provider${staticDemo ? ' static-demo' : ''}`}
    >
      <SignInGate>
        <a
          className="skip-link"
          href="#main-content"
          onClick={(event) => {
            event.preventDefault();
            document.getElementById('main-content')?.focus();
          }}
        >
          Skip to main content
        </a>
        {staticDemo ? (
          <div className="static-demo-banner">
            <span>
              <strong>Public demo</strong> · Sample and synthetic data · No tenant access
            </span>
            <nav aria-label="Demo tour">
              <Link to="/revenue">Net Revenue</Link>
              <Link to="/graph">Trace lineage</Link>
              <Link to="/connections?method=mcp">Ask with MCP</Link>
              <a href="https://github.com/cz1993/MetricGraph">GitHub ↗</a>
            </nav>
          </div>
        ) : null}
        <div className="app-shell">
          <Sidebar />
          <div className="workspace">
            <AppHeader theme={theme} setTheme={changeTheme} />
            <main id="main-content" tabIndex={-1}>
              <ReviewProvider>
                <RouteContent />
              </ReviewProvider>
            </main>
          </div>
        </div>
      </SignInGate>
    </FluentProvider>
  );
}

function RouteContent() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const route = destinations.find(([path]) => path === pathname);
    const record = pathname.startsWith('/catalog/');
    document.title =
      (record ? 'KPI record' : pathname === '/search' ? 'Search' : (route?.[1] ?? 'Overview')) +
      ' · MetricGraph';
    if (!route && !record && pathname !== '/search') {
      navigate('/overview', { replace: true });
    }
  }, [navigate, pathname]);
  if (pathname === '/revenue')
    return (
      <Suspense fallback={<LoadingState />}>
        <RevenuePage />
      </Suspense>
    );
  if (pathname === '/catalog') return <CatalogPage />;
  if (pathname.startsWith('/catalog/')) return <KpiRecordPage />;
  if (pathname === '/measures') return <MeasuresPage />;
  if (pathname === '/reviews') return <ReviewPage />;
  if (pathname === '/search') return <SearchPage />;
  if (pathname === '/lineage' || pathname === '/ontology')
    return (
      <Suspense fallback={<LoadingState />}>
        <LineagePage />
      </Suspense>
    );
  if (pathname === '/graph') return <GraphPage />;
  if (pathname === '/sandbox') return <SandboxPage />;
  if (pathname === '/agent') return <AgentPage />;
  if (pathname === '/report-designer') return <ReportDesignerPage />;
  if (pathname === '/governance') return <GovernancePage />;
  if (pathname === '/connections') return <ConnectionsPage />;
  if (pathname === '/settings') return <SettingsPage />;
  return <OverviewPage />;
}
