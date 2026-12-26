import { createHash } from 'node:crypto';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type {
  LineageReport,
  ModelLineage,
  ObservedDimension,
  ObservedMeasure,
  Provenance,
  ReportDesignPlan,
  ReportDesignVisualType,
} from '@metricgraph/contracts';
import { PbirVisualUsageProvider } from '@metricgraph/fabric-connector/pbir';
import {
  createPbirArtifact,
  validatePbirFilesAgainstOfficialSchemas,
} from '@metricgraph/powerbi-integrations';
import { strFromU8, strToU8, unzipSync } from 'fflate';

const schemaRoot = 'https://developer.microsoft.com/json-schemas/fabric/';
const semanticSchema = schemaRoot + 'item/semanticModel/definitionProperties/1.0.0/schema.json';
const platformSchema = schemaRoot + 'gitIntegration/platformProperties/2.0.0/schema.json';
const hash = (value: string | Uint8Array) => createHash('sha256').update(value).digest('hex');
const json = (value: unknown) => strToU8(JSON.stringify(value, null, 2) + '\n');
const identifier = (value: string) => "'" + value.replaceAll("'", "''") + "'";
const text = (value: string) => '"' + value.replaceAll('"', '""') + '"';
const safeFile = (value: string) => {
  if (!value || /[\\/\p{Cc}]/u.test(value) || value === '.' || value === '..')
    throw new Error(`Unsupported project file name ${JSON.stringify(value)}.`);
  return value;
};
const slug = (value: string) =>
  value
    .normalize('NFKD')
    .replace(/[^a-zA-Z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 60) || 'WWI';
const modelFolder = (model: ModelLineage) =>
  `${slug(model.name)}-${hash(model.modelId).slice(0, 8)}.SemanticModel`;
const types: Record<string, { tmdl: string; m: string }> = {
  int64: { tmdl: 'int64', m: 'Int64.Type' },
  integer: { tmdl: 'int64', m: 'Int64.Type' },
  dateTime: { tmdl: 'dateTime', m: 'type date' },
  date: { tmdl: 'dateTime', m: 'type date' },
  string: { tmdl: 'string', m: 'type text' },
  decimal: { tmdl: 'decimal', m: 'Currency.Type' },
  double: { tmdl: 'double', m: 'type number' },
  boolean: { tmdl: 'boolean', m: 'type logical' },
};

function unique(values: string[], description: string) {
  const keys = values.map((v) => v.toLowerCase());
  if (new Set(keys).size !== keys.length) throw new Error(`Ambiguous ${description}.`);
}

function validateModel(model: ModelLineage) {
  unique(
    model.dimensions.map((d) => d.id),
    'column identifiers',
  );
  unique(
    model.measures.map((m) => m.id),
    'measure identifiers',
  );
  unique(
    model.measures.map((m) => m.name),
    'measure names',
  );
  unique(
    model.reports.map((r) => r.id),
    'report identifiers',
  );
  unique(
    model.reports.map((r) => r.name),
    'report names',
  );
  unique(
    model.dimensions.map((d) => JSON.stringify([d.tableName, d.columnName])),
    'column names',
  );
  const tables = new Set(model.dimensions.map((d) => d.tableName));
  unique([...tables], 'table names');
  unique(
    [...model.dimensions.map((d) => d.id), ...model.measures.map((m) => m.id)],
    'field identifiers',
  );
  unique(
    model.relationships.map((r) => r.name),
    'relationship names',
  );
  const fields = new Map([
    ...model.dimensions.map((d) => [d.id, 'DIMENSION'] as const),
    ...model.measures.map((m) => [m.id, 'MEASURE'] as const),
  ]);
  for (const table of tables) safeFile(table);
  for (const d of model.dimensions)
    if (!types[d.dataType]) throw new Error(`Unsupported Power BI data type ${d.dataType}.`);
  for (const m of model.measures)
    if (!tables.has(m.tableName)) throw new Error(`Missing physical table for measure ${m.name}.`);
  for (const r of model.relationships) {
    for (const [table, column] of [
      [r.fromTable, r.fromColumn],
      [r.toTable, r.toColumn],
    ])
      if (!model.dimensions.some((d) => d.tableName === table && d.columnName === column))
        throw new Error(`Missing relationship column ${table}.${column}.`);
  }
  for (const report of model.reports) {
    if (!report.visuals.length) throw new Error(`Report ${report.name} has no visuals.`);
    unique(
      report.visuals.map((v) => JSON.stringify([v.pageId, v.id])),
      'visual identifiers',
    );
    const pageNames = new Map<string, string>();
    for (const visual of report.visuals) {
      if (pageNames.has(visual.pageId) && pageNames.get(visual.pageId) !== visual.pageName)
        throw new Error(`Ambiguous page ${visual.pageId}.`);
      pageNames.set(visual.pageId, visual.pageName);
      for (const field of visual.fields)
        if (fields.get(field.fieldId) !== field.kind)
          throw new Error(`Missing ${field.kind} ${field.fieldId} in ${report.name}.`);
      if (!visual.fields.some((f) => f.kind === 'MEASURE'))
        throw new Error(`Visual ${visual.name} has no measure.`);
      if (
        (visual.type === 'lineChart' || visual.type === 'barChart') &&
        !visual.fields.some((f) => f.kind === 'DIMENSION')
      )
        throw new Error(`Visual ${visual.name} needs a category.`);
      if (
        (visual.type === 'cardVisual' || visual.type === 'card') &&
        (visual.fields.length !== 1 || visual.fields[0]?.kind !== 'MEASURE')
      )
        throw new Error(`Card ${visual.name} needs exactly one measure.`);
    }
  }
}

function planFor(model: ModelLineage, report: LineageReport): ReportDesignPlan {
  const mapping: Record<string, ReportDesignVisualType> = {
    card: 'KPI_CARD',
    cardVisual: 'KPI_CARD',
    lineChart: 'LINE_CHART',
    barChart: 'BAR_CHART',
    pivotTable: 'MATRIX',
    matrix: 'MATRIX',
  };
  const pages = [...new Set(report.visuals.map((v) => v.pageId))].map((id) => ({
    id,
    name: report.visuals.find((v) => v.pageId === id)!.pageName,
    purpose: 'Explore reconciled Wide World Importers results.',
    visuals: report.visuals
      .filter((v) => v.pageId === id)
      .map((visual) => {
        const type = mapping[visual.type];
        if (!type) throw new Error(`Unsupported report visual ${visual.type}.`);
        const dimensions = visual.fields.filter((f) => f.kind === 'DIMENSION');
        if ((type === 'LINE_CHART' || type === 'BAR_CHART') && dimensions.length > 2)
          throw new Error(`Chart ${visual.name} exceeds the supported two category fields.`);
        return {
          id: visual.id,
          title: visual.name,
          type,
          measureIds: visual.fields.filter((f) => f.kind === 'MEASURE').map((f) => f.fieldId),
          dimensionIds: dimensions.map((f) => f.fieldId),
          purpose: 'Inspect the calculation and its dimension context.',
          optimizationRationale: [],
        };
      }),
  }));
  return {
    title: `${model.name} ${report.name}`,
    objective: 'Wide World Importers Net Revenue demonstration.',
    semanticModelId: model.modelId,
    pages,
    globalFilterDimensionIds: [],
    assumptions: [],
    validation: { state: 'PASSED', issues: [] },
    optimization: { score: 0, applied: [] },
    evidence: {
      providers: ['METRICGRAPH'],
      selectedMeasureIds: model.measures.map((m) => m.id),
      excludedMeasureIds: [],
      criticalDriftCount: 0,
      ontologyEntityCount: model.tables.length,
    },
    publication: {
      state: 'DRAFT_ONLY',
      requiresHumanReview: true,
      targetFormat: 'POWER_BI_REPORT',
    },
  };
}

function semanticFiles(model: ModelLineage, dataFolder: string): Record<string, Uint8Array> {
  const folder = modelFolder(model);
  const files: Record<string, Uint8Array> = {};
  files[`${folder}/definition.pbism`] = json({
    $schema: semanticSchema,
    version: '4.0',
    settings: { qnaEnabled: false },
  });
  const id = hash(model.modelId);
  files[`${folder}/.platform`] = json({
    $schema: platformSchema,
    metadata: { type: 'SemanticModel', displayName: model.name },
    config: {
      version: '2.0',
      logicalId: `${id.slice(0, 8)}-${id.slice(8, 12)}-5${id.slice(13, 16)}-8${id.slice(17, 20)}-${id.slice(20, 32)}`,
    },
  });
  files[`${folder}/definition/database.tmdl`] = strToU8(
    `database ${identifier(model.name)}\n\tcompatibilityLevel: 1600\n`,
  );
  const tables = [...new Set(model.dimensions.map((d) => d.tableName))];
  files[`${folder}/definition/model.tmdl`] = strToU8(
    [
      'model Model',
      '\tculture: en-US',
      '\tsourceQueryCulture: en-US',
      '\tdefaultPowerBIDataSourceVersion: powerBI_V3',
      '\tdataAccessOptions',
      '\t\tlegacyRedirects',
      '\t\treturnErrorValuesAsNull',
      '',
      ...tables.map((table) => `ref table ${identifier(table)}`),
      '',
      'ref expression DataFolder',
      '',
    ].join('\n'),
  );
  files[`${folder}/definition/expressions.tmdl`] = strToU8(
    `expression DataFolder = ${text(dataFolder)} meta [IsParameterQuery=true, Type="Text", IsParameterQueryRequired=true]\n`,
  );
  files[`${folder}/definition/relationships.tmdl`] = strToU8(
    model.relationships
      .map((r, i) =>
        [
          `relationship ${identifier(r.name || `relationship-${i}`)}`,
          `\tfromColumn: ${identifier(r.fromTable)}.${identifier(r.fromColumn)}`,
          `\ttoColumn: ${identifier(r.toTable)}.${identifier(r.toColumn)}`,
          '\tfromCardinality: many',
          '\ttoCardinality: one',
          '\tcrossFilteringBehavior: oneDirection',
          ...(r.active ? [] : ['\tisActive: false']),
          '',
        ].join('\n'),
      )
      .join('\n'),
  );
  for (const table of tables) {
    const columns = model.dimensions.filter((d) => d.tableName === table);
    const measures = model.measures.filter((m) => m.tableName === table);
    const properties = columns.map((column) =>
      [
        `\tcolumn ${identifier(column.columnName)}`,
        `\t\tdataType: ${types[column.dataType]!.tmdl}`,
        `\t\tsourceColumn: ${text(column.columnName)}`,
        '\t\tsummarizeBy: none',
        ...(column.hidden ? ['\t\tisHidden'] : []),
        ...((table === 'Calendar' && column.columnName === 'DateKey') ||
        model.relationships.some((r) => r.toTable === table && r.toColumn === column.columnName)
          ? ['\t\tisKey']
          : []),
        '',
      ].join('\n'),
    );
    const calculations = measures.map((m) =>
      [
        ...(m.description ? m.description.split(/\r?\n/).map((line) => '\t/// ' + line) : []),
        `\tmeasure ${identifier(m.name)} =`,
        ...m.expression.split(/\r?\n/).map((line) => '\t\t\t' + line),
        ...(m.formatString ? [`\t\tformatString: ${text(m.formatString)}`] : []),
        ...(m.displayFolder ? [`\t\tdisplayFolder: ${text(m.displayFolder)}`] : []),
        ...(m.hidden ? ['\t\tisHidden'] : []),
        '',
      ].join('\n'),
    );
    const conversions = columns
      .map((column) => `{${text(column.columnName)}, ${types[column.dataType]!.m}}`)
      .join(', ');
    files[`${folder}/definition/tables/${table}.tmdl`] = strToU8(
      [
        `table ${identifier(table)}`,
        ...(table === 'Calendar' &&
        columns.some((c) => c.columnName === 'DateKey' && c.dataType === 'dateTime')
          ? ['\tdataCategory: Time']
          : []),
        '',
        ...properties,
        ...calculations,
        `\tpartition ${identifier(table)} = m`,
        '\t\tmode: import',
        '\t\tsource =',
        '\t\t\t\tlet',
        `\t\t\t\t\tSource = Csv.Document(File.Contents(DataFolder & "/" & ${text(table + '.csv')}), [Delimiter=",", Encoding=65001, QuoteStyle=QuoteStyle.Csv]),`,
        '\t\t\t\t\tHeaders = Table.PromoteHeaders(Source, [PromoteAllScalars=true]),',
        `\t\t\t\t\tTyped = Table.TransformColumnTypes(Headers, {${conversions}}, "en-US")`,
        '\t\t\t\tin',
        '\t\t\t\t\tTyped',
        '',
      ].join('\n'),
    );
  }
  return files;
}

/** Export a local CSV-backed PBIP and read its PBIR projections back into lineage. */
export async function writePowerBi(
  folder: string,
  models: ModelLineage[],
  options: { validateOfficialSchemas?: boolean; dataFolder?: string } = {},
): Promise<ModelLineage[]> {
  unique(
    models.map((m) => m.modelId),
    'semantic model identifiers',
  );
  for (const model of models) validateModel(model);
  const allFiles: Record<string, Uint8Array> = {};
  const output: ModelLineage[] = [];
  const parser = new PbirVisualUsageProvider();
  for (const model of models) {
    const origin: Provenance = {
      provider: 'WWI_LOCAL_ARTIFACT',
      sourceId: model.modelId,
      parserVersion: '1',
      apiVersion: 'LOCAL',
      evidenceState: 'OBSERVED',
      confidence: 1,
      coverageState: 'COMPLETE',
      coverageLimitations: [],
      firstObservedAt: model.observedAt,
      lastObservedAt: model.observedAt,
    };
    const base = {
      semanticModelId: model.modelId,
      createdAt: model.observedAt,
      updatedAt: model.observedAt,
      provenance: origin,
    };
    const measures: ObservedMeasure[] = model.measures.map((m) => ({
      ...m,
      ...base,
      sourceId: m.id,
      normalizedExpression: m.expression,
    }));
    const dimensions: ObservedDimension[] = model.dimensions.map((d) => ({
      ...d,
      ...base,
      sourceId: d.id,
    }));
    Object.assign(allFiles, semanticFiles(model, options.dataFolder ?? 'C:\\MetricGraph\\data'));
    const reports: LineageReport[] = [];
    for (const report of model.reports) {
      const artifact = await createPbirArtifact(
        planFor(model, report),
        {
          model: {
            id: model.modelId,
            workspaceId: model.workspaceId,
            sourceId: model.sourceId,
            name: model.name,
            description: null,
            endorsement: null,
            sensitivityLabel: null,
            ownerId: null,
            createdAt: model.observedAt,
            updatedAt: model.observedAt,
            provenance: origin,
          },
          workspaceName: model.workspaceName,
          measures,
          dimensions,
        },
        { validateOfficialSchemas: false },
      );
      const files = unzipSync(Buffer.from(artifact.base64, 'base64'));
      const reportFolder = Object.keys(files)
        .find((p) => p.endsWith('/definition.pbir'))!
        .split('/')[0]!;
      files[`${reportFolder}/definition.pbir`] = json({
        $schema: schemaRoot + 'item/report/definitionProperties/2.0.0/schema.json',
        version: '4.0',
        datasetReference: { byPath: { path: `../${modelFolder(model)}` } },
      });
      for (const path of Object.keys(files))
        if (allFiles[path]) throw new Error(`Ambiguous generated project path ${path}.`);
      Object.assign(allFiles, files);
      const definition = Object.entries(files)
        .filter(([path]) => path.startsWith(reportFolder + '/definition/'))
        .map(([path, contents]) => ({
          path: path.slice(reportFolder.length + 1),
          payload: Buffer.from(contents).toString('base64'),
          payloadType: 'InlineBase64' as const,
        }));
      const parsed = await parser.extractVisualUsage({
        format: 'PBIR',
        parts: definition,
        coverage: 'COMPLETE',
        limitation: null,
      });
      if (parsed.coverage !== 'COMPLETE')
        throw new Error(`Cannot round-trip ${report.name}: ${parsed.warnings.join(', ')}`);
      const visuals: LineageReport['visuals'] = [];
      for (const [path, contents] of Object.entries(files)) {
        const match = path.match(/\/definition\/pages\/([^/]+)\/visuals\/([^/]+)\/visual\.json$/);
        if (!match) continue;
        const value = JSON.parse(strFromU8(contents)) as {
          visual: {
            visualType: string;
            visualContainerObjects: {
              title: { properties: { text: { expr: { Literal: { Value: string } } } } }[];
            };
          };
        };
        const observations = parsed.observations.filter(
          (o) => o.pageSourceId === match[1] && o.visualSourceId === match[2],
        );
        const title =
          value.visual.visualContainerObjects.title[0]!.properties.text.expr.Literal.Value;
        visuals.push({
          id: match[2]!,
          pageId: match[1]!,
          pageName: observations[0]!.pageName!,
          name: title.slice(1, -1).replaceAll("''", "'"),
          type: value.visual.visualType,
          fields: observations.map((observation) => {
            const choices =
              observation.fieldKind === 'MEASURE'
                ? model.measures.filter(
                    (m) => m.tableName === observation.entity && m.name === observation.field,
                  )
                : model.dimensions.filter(
                    (d) => d.tableName === observation.entity && d.columnName === observation.field,
                  );
            if (choices.length !== 1)
              throw new Error(
                `Cannot resolve PBIR field ${observation.entity}.${observation.field}.`,
              );
            return { kind: observation.fieldKind, fieldId: choices[0]!.id, role: observation.role };
          }),
        });
      }
      reports.push({ ...report, visuals });
    }
    output.push({ ...model, reports });
  }
  const officialSchemas = options.validateOfficialSchemas ?? true;
  if (officialSchemas) {
    const issues = await validatePbirFilesAgainstOfficialSchemas(allFiles);
    if (issues.length)
      throw new Error(`Power BI project schema validation failed: ${issues.join('; ')}`);
  }
  for (const [path, contents] of Object.entries(allFiles)) {
    const target = join(folder, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, contents);
  }
  await writeFile(
    join(folder, 'powerbi-manifest.json'),
    JSON.stringify(
      {
        format: 'MetricGraph WWI Power BI project v1',
        officialSchemas: officialSchemas ? 'PASSED' : 'NOT_RUN',
        desktopRefresh: 'NOT_RUN',
        daxEngineExecution: 'NOT_RUN',
        files: Object.entries(allFiles).map(([path, contents]) => ({
          path,
          sha256: hash(contents),
        })),
      },
      null,
      2,
    ) + '\n',
  );
  await writeFile(
    join(folder, 'POWER-BI-README.md'),
    [
      '# Wide World Importers Power BI projects',
      '',
      'Open a .pbip project in Power BI Desktop with the project and TMDL previews enabled. Refresh to import the local CSV data.',
      '',
      'Each semantic model has one DataFolder parameter in definition/expressions.tmdl. Its portable default is C:\\MetricGraph\\data. Copy the generated data folder there or set the parameter to the folder containing the generated CSV files. The report references the local semantic model by relative path.',
      '',
      'CSV monetary columns use decimal USD amounts. Dates use ISO date values. Local SQL calculated the published demo results. Power BI Desktop refresh and DAX engine execution have not been performed by the generator.',
      '',
      'PBIR visual projections have been read back with the MetricGraph parser into lineage.json. The manifest lists generated file checksums and official JSON schema validation status.',
      '',
    ].join('\n'),
  );
  return output;
}
