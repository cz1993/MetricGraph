import { createHash } from 'node:crypto';
import type {
  ObservedDimension,
  ObservedMeasure,
  PbirArtifactResponse,
  ReportDesignPagePlan,
  ReportDesignPlan,
  ReportDesignVisualPlan,
  SemanticModel,
} from '@metricgraph/contracts';
import {
  Ajv,
  type AnySchemaObject,
  type ErrorObject,
  type ValidateFunction,
} from 'ajv/dist/ajv.js';
import { strToU8, zipSync } from 'fflate';

const SCHEMAS = {
  pbip: 'https://developer.microsoft.com/json-schemas/fabric/pbip/pbipProperties/1.0.0/schema.json',
  platform:
    'https://developer.microsoft.com/json-schemas/fabric/gitIntegration/platformProperties/2.0.0/schema.json',
  definition:
    'https://developer.microsoft.com/json-schemas/fabric/item/report/definitionProperties/2.0.0/schema.json',
  report:
    'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/report/3.1.0/schema.json',
  version:
    'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/versionMetadata/1.0.0/schema.json',
  pages:
    'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/pagesMetadata/1.0.0/schema.json',
  page: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/page/2.0.0/schema.json',
  visual:
    'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.4.0/schema.json',
} as const;

const SCHEMA_ORIGIN = 'https://developer.microsoft.com';
const SCHEMA_PATH_PREFIX = '/json-schemas/fabric/';
const ZIP_TIMESTAMP = new Date('1980-01-02T00:00:00.000Z');

type JsonObject = Record<string, unknown>;
type ArtifactFiles = Record<string, Uint8Array>;

export interface PbirArtifactContext {
  model: SemanticModel;
  workspaceName: string;
  measures: ObservedMeasure[];
  dimensions: ObservedDimension[];
}

export interface CreatePbirArtifactOptions {
  validateOfficialSchemas?: boolean;
  fetchImplementation?: typeof fetch;
}

export class PbirSchemaValidationError extends Error {
  readonly code = 'PBIR_SCHEMA_VALIDATION_FAILED';

  constructor(readonly issues: string[]) {
    super(`Generated PBIR failed official schema validation: ${issues.join('; ')}`);
  }
}

function sha256(value: Uint8Array | string): string {
  return createHash('sha256').update(value).digest('hex');
}

function stableName(value: string, length = 20): string {
  return sha256(value).slice(0, length);
}

function logicalId(value: string): string {
  const source = sha256(value).slice(0, 32).split('');
  source[12] = '5';
  source[16] = ['8', '9', 'a', 'b'][Number.parseInt(source[16] ?? '0', 16) % 4] ?? '8';
  const hex = source.join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function artifactSlug(title: string): string {
  const slug = title
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return slug || 'MetricGraph-Report';
}

function json(value: JsonObject): Uint8Array {
  return strToU8(`${JSON.stringify(value, null, 2)}\n`);
}

function schemaOf(value: Uint8Array): string | null {
  try {
    const parsed = JSON.parse(Buffer.from(value).toString('utf8')) as { $schema?: unknown };
    return typeof parsed.$schema === 'string' ? parsed.$schema : null;
  } catch {
    return null;
  }
}

function escapeConnectionValue(value: string): string {
  return value.replaceAll('"', '""');
}

function connectionString(context: PbirArtifactContext): string {
  const workspace = escapeConnectionValue(context.workspaceName);
  const modelName = escapeConnectionValue(context.model.name);
  const modelId = escapeConnectionValue(context.model.sourceId);
  return `Data Source="powerbi://api.powerbi.com/v1.0/myorg/${workspace}";initial catalog="${modelName}";access mode=readonly;integrated security=ClaimsToken;semanticmodelid="${modelId}"`;
}

function literal(value: string): JsonObject {
  return { Literal: { Value: `'${value.replaceAll("'", "''")}'` } };
}

function measureProjection(measure: ObservedMeasure): JsonObject {
  return {
    field: {
      Measure: {
        Expression: { SourceRef: { Entity: measure.tableName } },
        Property: measure.name,
      },
    },
    queryRef: `${measure.tableName}.${measure.name}`,
  };
}

function dimensionProjection(dimension: ObservedDimension): JsonObject {
  return {
    field: {
      Column: {
        Expression: { SourceRef: { Entity: dimension.tableName } },
        Property: dimension.columnName,
      },
    },
    queryRef: `${dimension.tableName}.${dimension.columnName}`,
    active: true,
  };
}

function visualType(type: ReportDesignVisualPlan['type']): string {
  return {
    KPI_CARD: 'cardVisual',
    LINE_CHART: 'lineChart',
    BAR_CHART: 'barChart',
    MATRIX: 'pivotTable',
    SLICER: 'slicer',
    NARRATIVE: 'textbox',
  }[type];
}

function queryState(
  visual: ReportDesignVisualPlan,
  measures: ObservedMeasure[],
  dimensions: ObservedDimension[],
): JsonObject | null {
  const measureProjections = measures.map(measureProjection);
  const dimensionProjections = dimensions.map(dimensionProjection);
  const projections = (values: JsonObject[]) => ({ projections: values });
  if (visual.type === 'KPI_CARD' && measureProjections[0])
    return { Data: projections([measureProjections[0]]) };
  if (visual.type === 'LINE_CHART' || visual.type === 'BAR_CHART') {
    if (measureProjections.length === 0 || dimensionProjections.length === 0) return null;
    return {
      Category: projections(dimensionProjections.slice(0, 2)),
      Y: projections(measureProjections),
    };
  }
  if (visual.type === 'MATRIX') {
    if (measureProjections.length === 0) return null;
    return {
      ...(dimensionProjections.length > 0 ? { Rows: projections(dimensionProjections) } : {}),
      Values: projections(measureProjections),
    };
  }
  if (visual.type === 'SLICER' && dimensionProjections[0])
    return { Values: projections([dimensionProjections[0]]) };
  return null;
}

function positions(page: ReportDesignPagePlan): Array<JsonObject> {
  const count = page.visuals.length;
  const cardCount = page.visuals.filter(({ type }) => type === 'KPI_CARD').length;
  if (cardCount > 0) {
    const cardGap = 32;
    const cardWidth = (1840 - Math.max(0, cardCount - 1) * cardGap) / cardCount;
    let nonCardIndex = 0;
    return page.visuals.map((visual, index) => {
      if (visual.type === 'KPI_CARD') {
        const cardIndex = page.visuals
          .slice(0, index)
          .filter(({ type }) => type === 'KPI_CARD').length;
        return {
          x: 40 + cardIndex * (cardWidth + cardGap),
          y: 70,
          z: index,
          width: cardWidth,
          height: 260,
          tabOrder: index,
        };
      }
      const nonCards = count - cardCount;
      const width = (1840 - Math.max(0, nonCards - 1) * cardGap) / nonCards;
      const position = {
        x: 40 + nonCardIndex * (width + cardGap),
        y: 370,
        z: index,
        width,
        height: 650,
        tabOrder: index,
      };
      nonCardIndex += 1;
      return position;
    });
  }
  const columns = count === 1 ? 1 : 2;
  const rows = Math.max(1, Math.ceil(count / columns));
  const gap = 32;
  const width = (1840 - (columns - 1) * gap) / columns;
  const height = (950 - (rows - 1) * gap) / rows;
  return page.visuals.map((_visual, index) => ({
    x: 40 + (index % columns) * (width + gap),
    y: 70 + Math.floor(index / columns) * (height + gap),
    z: index,
    width,
    height,
    tabOrder: index,
  }));
}

function visualJson(
  visual: ReportDesignVisualPlan,
  position: JsonObject,
  measureById: Map<string, ObservedMeasure>,
  dimensionById: Map<string, ObservedDimension>,
  name: string,
): JsonObject {
  const measures = visual.measureIds.flatMap((id) => {
    const measure = measureById.get(id);
    return measure ? [measure] : [];
  });
  const dimensions = visual.dimensionIds.flatMap((id) => {
    const dimension = dimensionById.get(id);
    return dimension ? [dimension] : [];
  });
  const state = queryState(visual, measures, dimensions);
  return {
    $schema: SCHEMAS.visual,
    name,
    position,
    visual: {
      visualType: visualType(visual.type),
      ...(state ? { query: { queryState: state } } : {}),
      visualContainerObjects: {
        title: [
          {
            properties: {
              show: { expr: { Literal: { Value: 'true' } } },
              text: { expr: literal(visual.title) },
            },
          },
        ],
      },
    },
  };
}

function buildFiles(
  plan: ReportDesignPlan,
  context: PbirArtifactContext,
): {
  files: ArtifactFiles;
  slug: string;
  entryPoint: string;
} {
  const measureById = new Map(context.measures.map((measure) => [measure.id, measure]));
  const dimensionById = new Map(context.dimensions.map((dimension) => [dimension.id, dimension]));
  const missingIds = plan.pages.flatMap((page) =>
    page.visuals.flatMap((visual) => [
      ...visual.measureIds.filter((id) => !measureById.has(id)),
      ...visual.dimensionIds.filter((id) => !dimensionById.has(id)),
    ]),
  );
  if (missingIds.length > 0)
    throw new Error(
      `PBIR plan references model objects outside the confirmed model: ${missingIds.join(', ')}`,
    );

  const slug = artifactSlug(plan.title);
  const reportFolder = `${slug}.Report`;
  const entryPoint = `${slug}.pbip`;
  const files: ArtifactFiles = {};
  const pageNames = plan.pages.map((page) => stableName(`${plan.semanticModelId}:page:${page.id}`));

  files[entryPoint] = json({
    $schema: SCHEMAS.pbip,
    version: '1.0',
    artifacts: [{ report: { path: reportFolder } }],
    settings: { enableAutoRecovery: true },
  });
  files[`${reportFolder}/.platform`] = json({
    $schema: SCHEMAS.platform,
    metadata: { type: 'Report', displayName: plan.title },
    config: { version: '2.0', logicalId: logicalId(`${plan.semanticModelId}:${plan.title}`) },
  });
  files[`${reportFolder}/definition.pbir`] = json({
    $schema: SCHEMAS.definition,
    version: '4.0',
    datasetReference: { byConnection: { connectionString: connectionString(context) } },
  });
  files[`${reportFolder}/definition/report.json`] = json({
    $schema: SCHEMAS.report,
    themeCollection: {},
    settings: { useStylableVisualContainerHeader: true, useEnhancedTooltips: true },
  });
  files[`${reportFolder}/definition/version.json`] = json({
    $schema: SCHEMAS.version,
    version: '2.0.0',
  });
  files[`${reportFolder}/definition/pages/pages.json`] = json({
    $schema: SCHEMAS.pages,
    pageOrder: pageNames,
    ...(pageNames[0] ? { activePageName: pageNames[0] } : {}),
  });

  plan.pages.forEach((page, pageIndex) => {
    const pageName = pageNames[pageIndex]!;
    files[`${reportFolder}/definition/pages/${pageName}/page.json`] = json({
      $schema: SCHEMAS.page,
      name: pageName,
      displayName: page.name,
      displayOption: 'FitToPage',
      height: 1080,
      width: 1920,
    });
    const pagePositions = positions(page);
    page.visuals.forEach((visual, visualIndex) => {
      const name = stableName(`${pageName}:visual:${visual.id}`);
      files[`${reportFolder}/definition/pages/${pageName}/visuals/${name}/visual.json`] = json(
        visualJson(visual, pagePositions[visualIndex]!, measureById, dimensionById, name),
      );
    });
  });

  return { files, slug, entryPoint };
}

function formatAjvErrors(path: string, errors: ErrorObject[] | null | undefined): string[] {
  return (errors ?? []).map(
    (error) => `${path}${error.instancePath || '/'} ${error.message ?? error.keyword}`,
  );
}

const schemaDocuments = new Map<string, Promise<AnySchemaObject>>();
const validators = new Map<string, Promise<ValidateFunction>>();

async function fetchSchema(
  url: string,
  fetchImplementation: typeof fetch,
): Promise<AnySchemaObject> {
  const parsed = new URL(url);
  if (parsed.origin !== SCHEMA_ORIGIN || !parsed.pathname.startsWith(SCHEMA_PATH_PREFIX))
    throw new Error(`Refused unexpected PBIR schema URL: ${url}`);
  let pending = schemaDocuments.get(url);
  if (!pending) {
    pending = (async () => {
      const response = await fetchImplementation(url, { signal: AbortSignal.timeout(15_000) });
      if (!response.ok) throw new Error(`PBIR schema request failed (${response.status}): ${url}`);
      return response.json() as Promise<AnySchemaObject>;
    })();
    schemaDocuments.set(url, pending);
  }
  return pending;
}

async function validatorFor(
  schemaUrl: string,
  fetchImplementation: typeof fetch,
): Promise<ValidateFunction> {
  let pending = validators.get(schemaUrl);
  if (!pending) {
    pending = (async () => {
      const ajv = new Ajv({
        allErrors: true,
        loadSchema: (url: string) => fetchSchema(url, fetchImplementation),
        strict: false,
        validateFormats: false,
      });
      return ajv.compileAsync(await fetchSchema(schemaUrl, fetchImplementation));
    })();
    validators.set(schemaUrl, pending);
  }
  return pending;
}

export async function validatePbirFilesAgainstOfficialSchemas(
  files: ArtifactFiles,
  fetchImplementation: typeof fetch = fetch,
): Promise<string[]> {
  const issues: string[] = [];
  for (const [path, contents] of Object.entries(files)) {
    const schema = schemaOf(contents);
    if (!schema) continue;
    const value = JSON.parse(Buffer.from(contents).toString('utf8')) as unknown;
    try {
      const validate = await validatorFor(schema, fetchImplementation);
      if (!validate(value)) issues.push(...formatAjvErrors(path, validate.errors));
    } catch (error) {
      issues.push(`${path}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  return issues;
}

export async function createPbirArtifact(
  plan: ReportDesignPlan,
  context: PbirArtifactContext,
  options: CreatePbirArtifactOptions = {},
): Promise<PbirArtifactResponse> {
  if (plan.validation.state === 'BLOCKED')
    throw new Error('A blocked report plan cannot be rendered as PBIR.');
  const { files, slug, entryPoint } = buildFiles(plan, context);
  const schemaUrls = [...new Set(Object.values(files).map(schemaOf).filter(Boolean))] as string[];
  const validateOfficialSchemas = options.validateOfficialSchemas ?? true;
  if (validateOfficialSchemas) {
    const issues = await validatePbirFilesAgainstOfficialSchemas(
      files,
      options.fetchImplementation ?? fetch,
    );
    if (issues.length > 0) throw new PbirSchemaValidationError(issues);
  }
  const archive = zipSync(files, { level: 6, mtime: ZIP_TIMESTAMP });
  return {
    fileName: `${slug}.pbip.zip`,
    mediaType: 'application/zip',
    base64: Buffer.from(archive).toString('base64'),
    bytes: archive.byteLength,
    sha256: sha256(archive),
    entryPoint,
    manifest: Object.entries(files)
      .map(([path, value]) => ({
        path,
        bytes: value.byteLength,
        sha256: sha256(value),
        schema: schemaOf(value),
      }))
      .toSorted((left, right) => left.path.localeCompare(right.path)),
    validation: {
      state: 'PASSED',
      structural: 'PASSED',
      officialSchemas: validateOfficialSchemas ? 'PASSED' : 'NOT_RUN',
      schemaUrls,
    },
    publication: {
      state: 'DRAFT_ONLY',
      requiresPowerBiDesktopReview: true,
      semanticModelWritePerformed: false,
      reportPublishPerformed: false,
    },
    plan,
  };
}
