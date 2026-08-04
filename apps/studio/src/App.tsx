import {
  AppsListDetailRegular,
  ArrowSyncRegular,
  BeakerRegular,
  BookDatabaseRegular,
  ChevronDownRegular,
  DataAreaRegular,
  DatabaseSearchRegular,
  GridRegular,
  HeartPulseRegular,
  HomeRegular,
  PersonCircleRegular,
  SearchRegular,
  SettingsRegular,
  WeatherMoonRegular,
  WeatherSunnyRegular,
} from '@fluentui/react-icons';
import { Button, FluentProvider, webDarkTheme, webLightTheme } from '@fluentui/react-components';
import { useEffect, useState } from 'react';
import { NavLink, useLocation, useNavigate } from './router.js';
import {
  CatalogPage,
  ConnectionsPage,
  GovernancePage,
  GraphPage,
  KpiRecordPage,
  OverviewPage,
  ReviewPage,
  SandboxPage,
  SettingsPage,
} from './Pages.js';

const nav = [
  { to: '/overview', label: 'Overview', icon: HomeRegular },
  { to: '/catalog', label: 'KPI Catalog', icon: BookDatabaseRegular },
  { to: '/reviews', label: 'Review Queue', icon: AppsListDetailRegular, count: 6 },
  { to: '/graph', label: 'Graph Explorer', icon: GridRegular },
  { to: '/sandbox', label: 'Sandbox', icon: BeakerRegular },
  { to: '/governance', label: 'Governance Health', icon: HeartPulseRegular },
];

const adminNav = [
  { to: '/connections', label: 'Connections', icon: DatabaseSearchRegular },
  { to: '/settings', label: 'Settings', icon: SettingsRegular },
];

function Sidebar() {
  return (
    <aside className="sidebar">
      <div className="brand">
        <div className="brand-mark">
          <DataAreaRegular />
        </div>
        <div>
          <strong>MetricGraph</strong>
          <span>Trusted KPI intelligence</span>
        </div>
      </div>
      <nav aria-label="Workspace">
        <span className="nav-heading">Workspace</span>
        {nav.map(({ to, label, icon: Icon, count }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            <Icon aria-hidden />
            <span>{label}</span>
            {count ? <b>{count}</b> : null}
          </NavLink>
        ))}
        <span className="nav-heading admin">Administration</span>
        {adminNav.map(({ to, label, icon: Icon }) => (
          <NavLink
            key={to}
            to={to}
            className={({ isActive }) => (isActive ? 'nav-link active' : 'nav-link')}
          >
            <Icon aria-hidden />
            <span>{label}</span>
          </NavLink>
        ))}
      </nav>
      <div className="connector-status">
        <span className="pulse-dot" />
        <div>
          <strong>Fabric connector</strong>
          <span>Synthetic provider · healthy</span>
        </div>
        <ArrowSyncRegular aria-hidden />
      </div>
    </aside>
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
  const title =
    [...nav, ...adminNav].find(({ to }) => location.pathname.startsWith(to))?.label ?? 'KPI Record';
  return (
    <header className="app-header">
      <div className="breadcrumb">
        <span>Enterprise KPI scope</span>
        <span>/</span>
        <strong>{title}</strong>
      </div>
      <form
        className="global-search"
        role="search"
        onSubmit={(event) => {
          event.preventDefault();
          void navigate(`/catalog?q=${encodeURIComponent(query)}`);
        }}
      >
        <SearchRegular aria-hidden />
        <input
          aria-label="Search MetricGraph"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Search KPIs, measures, reports…"
        />
        <kbd>⌘ K</kbd>
      </form>
      <button className="header-control">
        <span>
          <small>Scope</small>Enterprise
        </span>
        <ChevronDownRegular />
      </button>
      <label className="date-control">
        <small>Effective date</small>
        <input type="date" defaultValue="2026-08-04" />
      </label>
      <Button
        appearance="subtle"
        icon={theme === 'dark' ? <WeatherSunnyRegular /> : <WeatherMoonRegular />}
        aria-label={`Use ${theme === 'dark' ? 'light' : 'dark'} theme`}
        onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
      />
      <button className="profile">
        <PersonCircleRegular />
        <span>
          <strong>Local admin</strong>
          <small>Administrator</small>
        </span>
      </button>
    </header>
  );
}

export default function App() {
  const [theme, setTheme] = useState<'light' | 'dark'>(() =>
    localStorage.getItem('metricgraph-theme') === 'light' ? 'light' : 'dark',
  );
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('metricgraph-theme', theme);
  }, [theme]);
  return (
    <FluentProvider
      theme={theme === 'dark' ? webDarkTheme : webLightTheme}
      className="app-provider"
    >
      <a className="skip-link" href="#main-content">
        Skip to main content
      </a>
      <div className="app-shell">
        <Sidebar />
        <div className="workspace">
          <AppHeader theme={theme} setTheme={setTheme} />
          <main id="main-content">
            <RouteContent />
          </main>
        </div>
      </div>
    </FluentProvider>
  );
}

function RouteContent() {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    if (
      pathname === '/' ||
      ![
        '/overview',
        '/catalog',
        '/reviews',
        '/graph',
        '/sandbox',
        '/governance',
        '/connections',
        '/settings',
      ].some((route) => pathname === route || pathname.startsWith(`${route}/`))
    ) {
      navigate('/overview', { replace: true });
    }
  }, [navigate, pathname]);
  if (pathname === '/catalog') return <CatalogPage />;
  if (pathname.startsWith('/catalog/')) return <KpiRecordPage />;
  if (pathname === '/reviews') return <ReviewPage />;
  if (pathname === '/graph') return <GraphPage />;
  if (pathname === '/sandbox') return <SandboxPage />;
  if (pathname === '/governance') return <GovernancePage />;
  if (pathname === '/connections') return <ConnectionsPage />;
  if (pathname === '/settings') return <SettingsPage />;
  return <OverviewPage />;
}
