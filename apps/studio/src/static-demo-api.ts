import type {
  GraphViewModel,
  KPIConcept,
  ScanJob,
  ScopePreflight,
  WorkspaceScope,
} from '@metricgraph/contracts';
import type {
  KPIRecordData,
  MeasureView,
  Paginated,
  ReviewCaseView,
  SandboxView,
  SearchResult,
} from './api.js';

type DemoFile =
  | 'core.json'
  | 'graph.json'
  | 'kpi-records.json'
  | 'measures.json'
  | 'reviews.json'
  | 'search.json';

interface CoreData {
  session: unknown;
  overview: unknown;
  kpis: { items: KPIConcept[] };
  sandbox: { items: SandboxView[] };
  governance: unknown;
  capabilities: unknown;
  scopes: { items: WorkspaceScope[] };
  matrix: unknown;
  resolutionExamples: { items: Array<Record<string, unknown> & { inputName: string }> };
  preflight: ScopePreflight;
  scope: WorkspaceScope;
  scan: { item: ScanJob };
}

const fileCache = new Map<DemoFile, Promise<unknown>>();
const decisions = new Map<string, { decision: string; decidedAt: string }>();
const sandboxOverrides = new Map<string, SandboxView>();
let scanPoll = 0;

function loadFile<T>(name: DemoFile): Promise<T> {
  const cached = fileCache.get(name);
  if (cached) return cached as Promise<T>;
  const base = import.meta.env.BASE_URL.endsWith('/')
    ? import.meta.env.BASE_URL
    : `${import.meta.env.BASE_URL}/`;
  const pending = fetch(`${base}demo-data/${name}`).then(async (response) => {
    if (!response.ok) throw new Error(`Static demo data could not be loaded (${response.status}).`);
    return response.json() as Promise<T>;
  });
  fileCache.set(name, pending);
  return pending;
}

function body<T>(init?: RequestInit): T {
  return JSON.parse(typeof init?.body === 'string' ? init.body : '{}') as T;
}

function paginate<T>(items: T[], params: URLSearchParams): Paginated<T> {
  const page = Math.max(1, Number(params.get('page') ?? 1));
  const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize') ?? 25)));
  const offset = (page - 1) * pageSize;
  return {
    items: items.slice(offset, offset + pageSize),
    page,
    pageSize,
    total: items.length,
    totalPages: Math.max(1, Math.ceil(items.length / pageSize)),
  };
}

function scanProgress(template: ScanJob): ScanJob {
  const steps: Array<[ScanJob['stage'], number]> = [
    ['RESOLVING_SCOPE', 8],
    ['INVENTORYING_ITEMS', 28],
    ['READING_SEMANTIC_METADATA', 48],
    ['ENRICHING_REPORT_USAGE', 68],
    ['PROJECTING_GRAPH', 82],
    ['CLASSIFYING_MEASURES', 92],
    ['CREATING_REVIEW_CASES', 97],
    ['COMPLETE', 100],
  ];
  const [stage, progress] = steps[Math.min(scanPoll, steps.length - 1)]!;
  scanPoll += 1;
  return {
    ...template,
    id: 'scan-static-demo',
    status: stage === 'COMPLETE' ? 'COMPLETED_WITH_GAPS' : 'RUNNING',
    stage,
    progress,
    updatedAt: new Date().toISOString(),
    completedAt: stage === 'COMPLETE' ? new Date().toISOString() : null,
  };
}

export async function staticDemoApi<T>(path: string, init?: RequestInit): Promise<T> {
  const url = new URL(path, window.location.origin);
  const core = await loadFile<CoreData>('core.json');

  if (url.pathname === '/api/v1/session') return core.session as T;
  if (url.pathname === '/api/v1/overview') return core.overview as T;
  if (url.pathname === '/api/v1/kpis') return core.kpis as T;
  if (url.pathname === '/api/v1/governance-health') return core.governance as T;
  if (url.pathname === '/api/v1/connections/capabilities') return core.capabilities as T;
  if (url.pathname === '/api/v1/scopes' && !init?.method) return core.scopes as T;
  if (url.pathname === '/api/v1/matrix') return core.matrix as T;

  const kpiMatch = /^\/api\/v1\/kpis\/([^/]+)$/.exec(url.pathname);
  if (kpiMatch?.[1]) {
    const records = await loadFile<Record<string, KPIRecordData>>('kpi-records.json');
    const record = records[decodeURIComponent(kpiMatch[1])];
    if (!record) throw new Error('KPI not found in the representative demo sample.');
    return record as T;
  }

  if (url.pathname === '/api/v1/measures') {
    const data = await loadFile<{ items: MeasureView[] }>('measures.json');
    const query = (url.searchParams.get('q') ?? '').trim().toLocaleLowerCase();
    const classification = url.searchParams.get('classification');
    const items = data.items
      .filter((item) =>
        query
          ? `${item.name} ${item.tableName} ${item.modelName ?? ''}`
              .toLocaleLowerCase()
              .includes(query)
          : true,
      )
      .filter((item) =>
        classification ? item.classification?.classification === classification : true,
      );
    return paginate(items, url.searchParams) as T;
  }

  if (url.pathname === '/api/v1/review-cases') {
    const data = await loadFile<{ items: ReviewCaseView[] }>('reviews.json');
    const triage = url.searchParams.get('triage');
    const items = data.items
      .filter((item) => (triage ? item.triageType === triage : true))
      .map((item) => {
        const override = decisions.get(item.id);
        return override
          ? { ...item, ...override, decidedBy: 'static-demo-user', updatedAt: override.decidedAt }
          : item;
      });
    return paginate(items, url.searchParams) as T;
  }

  if (url.pathname === '/api/v1/search') {
    const data = await loadFile<{ items: SearchResult[] }>('search.json');
    const query = (url.searchParams.get('q') ?? '').trim().toLocaleLowerCase();
    return {
      items: data.items
        .filter((item) => `${item.label} ${item.context}`.toLocaleLowerCase().includes(query))
        .slice(0, 60),
    } as T;
  }

  if (url.pathname === '/api/v1/sandbox' && !init?.method) {
    return {
      items: core.sandbox.items.map((item) => sandboxOverrides.get(item.id) ?? item),
    } as T;
  }

  const graphMatch = /^\/api\/v1\/graph\/([^/]+)$/.exec(url.pathname);
  if (graphMatch) {
    const graphs = await loadFile<Record<string, GraphViewModel>>('graph.json');
    const key = `${url.searchParams.get('lens') ?? 'BUSINESS'}:${url.searchParams.get('depth') ?? '2'}:${url.searchParams.get('direction') ?? 'BOTH'}`;
    const graph = graphs[key] ?? graphs['BUSINESS:2:BOTH'];
    if (!graph) throw new Error('The static graph snapshot is unavailable.');
    const requestedFocus = decodeURIComponent(graphMatch[1] ?? graph.focusNodeId);
    return {
      ...graph,
      focusNodeId: graph.nodes.some(({ id }) => id === requestedFocus)
        ? requestedFocus
        : graph.focusNodeId,
    } as T;
  }

  if (url.pathname === '/api/v1/connections/fabric/resolve') {
    const { names = [] } = body<{ names?: string[] }>(init);
    return {
      items: names.map((inputName) => {
        const example = core.resolutionExamples.items.find(
          (item) => item.inputName.toLocaleLowerCase() === inputName.toLocaleLowerCase(),
        );
        return (
          example ?? {
            inputName,
            state: 'NOT_FOUND',
            workspaceId: null,
            displayName: null,
            candidates: [],
          }
        );
      }),
    } as T;
  }

  if (url.pathname === '/api/v1/connections/fabric/preflight') return core.preflight as T;
  if (url.pathname === '/api/v1/scopes' && init?.method === 'POST') {
    return {
      item: {
        ...core.scope,
        id: 'scope-static-demo',
        name: body<{ name?: string }>(init).name ?? core.scope.name,
        updatedAt: new Date().toISOString(),
      },
    } as T;
  }
  if (/^\/api\/v1\/scopes\/[^/]+\/scans$/.test(url.pathname)) {
    scanPoll = 0;
    return { item: scanProgress(core.scan.item) } as T;
  }
  if (/^\/api\/v1\/scans\/[^/]+$/.test(url.pathname)) {
    return { item: scanProgress(core.scan.item) } as T;
  }

  const decisionMatch = /^\/api\/v1\/review-cases\/(.+)\/decision$/.exec(url.pathname);
  if (decisionMatch?.[1]) {
    const input = body<{ decision?: string }>(init);
    const decidedAt = new Date().toISOString();
    const id = decodeURIComponent(decisionMatch[1]);
    decisions.set(id, { decision: input.decision ?? 'APPROVED', decidedAt });
    return { item: { id, decision: input.decision ?? 'APPROVED' } } as T;
  }

  if (/^\/api\/v1\/review-cases\/.+\/promote-draft$/.test(url.pathname)) {
    return {
      draft: {
        concept: core.kpis.items[0],
        contractVersion: {},
        inheritedEndorsement: false,
        sourceReviewCaseId: 'static-demo',
      },
      rationale: 'Created only in this browser session.',
    } as T;
  }

  if (url.pathname === '/api/v1/sandbox/promote') {
    const input = body<{ sandboxMetricId?: string; rationale?: string }>(init);
    const item = core.sandbox.items.find(({ id }) => id === input.sandboxMetricId);
    return { draft: item, rationale: input.rationale ?? '' } as T;
  }

  const closeMatch = /^\/api\/v1\/sandbox\/([^/]+)\/(archive|dispose)$/.exec(url.pathname);
  if (closeMatch?.[1] && closeMatch[2]) {
    const id = decodeURIComponent(closeMatch[1]);
    const current = sandboxOverrides.get(id) ?? core.sandbox.items.find((item) => item.id === id);
    if (!current) throw new Error('Sandbox item not found in the static demo.');
    const item: SandboxView = {
      ...current,
      lifecycle: closeMatch[2] === 'archive' ? 'ARCHIVED' : 'DISPOSED',
      updatedAt: new Date().toISOString(),
    };
    sandboxOverrides.set(id, item);
    return { item } as T;
  }

  throw new Error(`The static demo does not provide ${url.pathname}.`);
}
