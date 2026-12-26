import type { ResolvedWorkspace, ScopePreflight } from '@metricgraph/contracts';
import {
  syntheticEstate,
  wwiModels,
  financeColumns,
  financeLinks,
  ledgerSource,
  ledgerTables,
} from '@metricgraph/test-fixtures';
import type {
  DefinitionResult,
  EndorsementProvider,
  LineageProvider,
  MetadataScannerProvider,
  MetadataScanRequest,
  MetadataScanResult,
  MetadataScanStatus,
  ReportDefinitionProvider,
  SemanticModelDefinitionProvider,
  WorkspaceDirectoryEntry,
  WorkspaceDirectoryProvider,
} from './providers.js';

export class SyntheticFabricProvider
  implements
    WorkspaceDirectoryProvider,
    MetadataScannerProvider,
    ReportDefinitionProvider,
    SemanticModelDefinitionProvider,
    EndorsementProvider,
    LineageProvider
{
  private readonly scans = new Map<string, { request: MetadataScanRequest; polls: number }>();

  async listWorkspaces(): Promise<WorkspaceDirectoryEntry[]> {
    return syntheticEstate.workspaces.map(({ workspaceId, displayName, capacityId, domainId }) => ({
      id: workspaceId,
      displayName,
      capacityId,
      domainId,
    }));
  }

  async resolveNames(names: string[]): Promise<ResolvedWorkspace[]> {
    const directory = await this.listWorkspaces();
    const seen = new Set<string>();
    return names.map((inputName) => {
      const normalized = inputName.trim().toLocaleLowerCase();
      if (seen.has(normalized)) {
        return {
          inputName,
          workspaceId: null,
          displayName: inputName,
          status: 'AMBIGUOUS',
          candidates: [],
          message: 'The pasted list contains this workspace name more than once.',
        };
      }
      seen.add(normalized);
      const matches = directory.filter(
        ({ displayName }) => displayName.toLocaleLowerCase() === normalized,
      );
      if (matches.length === 1) {
        const match = matches[0]!;
        return {
          inputName,
          workspaceId: match.id,
          displayName: match.displayName,
          status: 'MATCHED',
          candidates: [
            {
              workspaceId: match.id,
              displayName: match.displayName,
              capacityId: match.capacityId,
              domainId: match.domainId,
            },
          ],
          message: null,
        };
      }
      if (matches.length > 1) {
        return {
          inputName,
          workspaceId: null,
          displayName: inputName,
          status: 'AMBIGUOUS',
          candidates: matches.map(({ id, displayName, capacityId, domainId }) => ({
            workspaceId: id,
            displayName,
            capacityId,
            domainId,
          })),
          message: 'Two workspaces have this exact name. Select a stable workspace ID.',
        };
      }
      return {
        inputName,
        workspaceId: null,
        displayName: inputName,
        status: 'NOT_FOUND',
        candidates: [],
        message: 'No accessible workspace has this exact name.',
      };
    });
  }

  async preflight(workspaceIds: string[]): Promise<ScopePreflight> {
    const selected = syntheticEstate.workspaces.filter(({ workspaceId }) =>
      workspaceIds.includes(workspaceId),
    );
    const selectedModels = syntheticEstate.semanticModels.filter(({ workspaceId }) =>
      workspaceIds.includes(workspaceId),
    );
    const selectedReports = syntheticEstate.reports.filter(({ workspaceId }) =>
      workspaceIds.includes(workspaceId),
    );
    return {
      workspaces: await this.resolveNames(selected.map(({ displayName }) => displayName)),
      counts: {
        workspaces: selected.length,
        semanticModels: selectedModels.length,
        reports: selectedReports.length,
        accessibleReports: selectedReports.length,
        visualUsageReports: selectedReports.filter(
          ({ provenance }) => provenance.coverageState === 'COMPLETE',
        ).length,
      },
      capabilities: [
        {
          capability: 'BROAD_METADATA_SCAN',
          provider: 'SYNTHETIC',
          state: 'AVAILABLE',
          limitation: null,
        },
        {
          capability: 'REPORT_VISUAL_BINDINGS',
          provider: 'SYNTHETIC',
          state: 'AVAILABLE',
          limitation: null,
        },
        {
          capability: 'SEMANTIC_MODEL_DEFINITION',
          provider: 'SYNTHETIC',
          state: 'AVAILABLE',
          limitation: null,
        },
      ],
    };
  }

  async startScan(request: MetadataScanRequest): Promise<{ scanId: string }> {
    if (request.workspaceIds.length === 0 || request.workspaceIds.length > 100) {
      throw new Error('Synthetic scanner batches require 1–100 workspace IDs.');
    }
    const scanId = `synthetic-scan-${String(this.scans.size + 1).padStart(3, '0')}`;
    this.scans.set(scanId, { request: structuredClone(request), polls: 0 });
    return { scanId };
  }

  async getScanStatus(scanId: string): Promise<MetadataScanStatus> {
    const scan = this.scans.get(scanId);
    if (!scan) return { scanId, status: 'Failed', error: 'Synthetic scan not found.' };
    scan.polls += 1;
    return {
      scanId,
      status: scan.polls >= 2 ? 'Succeeded' : 'Running',
      error: null,
    };
  }

  async getScanResult(scanId: string): Promise<MetadataScanResult> {
    const scan = this.scans.get(scanId);
    if (!scan) throw new Error(`Synthetic scan ${scanId} was not found.`);
    if (scan.polls < 2) throw new Error(`Synthetic scan ${scanId} is not complete.`);
    const projectFiles = new Map<string, { id: string; database: string; connector: string }>();
    const workspaces = syntheticEstate.workspaces
      .filter(({ workspaceId }) => scan.request.workspaceIds.includes(workspaceId))
      .map((workspace) => {
        const datasets = syntheticEstate.semanticModels
          .filter(({ workspaceId }) => workspaceId === workspace.workspaceId)
          .map((model) => {
            const measures = syntheticEstate.observedMeasures.filter(
              ({ semanticModelId }) => semanticModelId === model.id,
            );
            const dimensions = syntheticEstate.observedDimensions.filter(
              ({ semanticModelId }) => semanticModelId === model.id,
            );
            if (model.id === 'model-finance') dimensions.push(...financeColumns);
            const project = wwiModels.find((p) => p.modelId === model.id);
            for (const t of project?.tables ?? []) {
              for (const id of t.sourceIds)
                projectFiles.set(id, { id, connector: 'File', database: t.name + '.csv' });
            }
            const tableNames = [
              ...new Set([
                ...measures.map(({ tableName }) => tableName),
                ...dimensions.map(({ tableName }) => tableName),
              ]),
            ];
            return {
              id: model.sourceId,
              datasourceUsages:
                model.id === 'model-finance'
                  ? [{ datasourceInstanceId: ledgerSource.id }]
                  : (project?.tables.flatMap((t) =>
                      t.sourceIds.map((datasourceInstanceId) => ({ datasourceInstanceId })),
                    ) ?? []),
              name: model.name,
              description: model.description ?? undefined,
              configuredBy: model.ownerId ?? undefined,
              endorsementDetails: model.endorsement
                ? { endorsement: model.endorsement }
                : undefined,
              sensitivityLabel: model.sensitivityLabel
                ? { labelId: model.sensitivityLabel }
                : undefined,
              tables: tableNames.map((tableName) => ({
                name: tableName,
                matchedSources:
                  model.id === 'model-finance' && ledgerTables.includes(tableName)
                    ? [ledgerSource.id]
                    : (project?.tables.find((t) => t.name === tableName)?.sourceIds ?? []),
                measures: measures
                  .filter((measure) => measure.tableName === tableName)
                  .map((measure) => ({
                    name: measure.name,
                    expression: measure.expression,
                    description: measure.description ?? undefined,
                    formatString: measure.formatString ?? undefined,
                    isHidden: measure.hidden,
                    displayFolder: measure.displayFolder ?? undefined,
                  })),
                columns: dimensions
                  .filter((dimension) => dimension.tableName === tableName)
                  .map((dimension) => ({
                    name: dimension.columnName,
                    dataType: dimension.dataType,
                    isHidden: dimension.hidden,
                  })),
              })),
            };
          });
        const reports = syntheticEstate.reports
          .filter(({ workspaceId }) => workspaceId === workspace.workspaceId)
          .map((report) => ({
            id: report.sourceId,
            name: report.name,
            datasetId:
              syntheticEstate.semanticModels.find(({ id }) => id === report.semanticModelId)
                ?.sourceId ?? undefined,
            datasetWorkspaceId: syntheticEstate.semanticModels.find(
              (m) => m.id === report.semanticModelId,
            )?.workspaceId,
            reportType: report.format ?? undefined,
            configuredBy: report.ownerId ?? undefined,
          }));
        return {
          id: workspace.workspaceId,
          name: workspace.displayName,
          capacityId: workspace.capacityId ?? undefined,
          domainId: workspace.domainId ?? undefined,
          state: workspace.state,
          datasets,
          reports,
        };
      });
    return {
      scanId,
      workspaces,
      synthetic: true,
      datasources: scan.request.datasourceDetails
        ? [
            ...(workspaces.some((w) => w.datasets.some((d) => d.id === 'model-finance'))
              ? [ledgerSource]
              : []),
            ...projectFiles.values(),
          ]
        : [],
      coverage: 'COMPLETE',
      errors: [],
    };
  }

  async getReportDefinition(
    workspaceId: string,
    reportId: string,
    format?: 'PBIR' | 'PBIRLegacy',
  ): Promise<DefinitionResult> {
    const report = syntheticEstate.reports.find(
      (candidate) => candidate.workspaceId === workspaceId && candidate.id === reportId,
    );
    if (!report) {
      return {
        format: format ?? null,
        parts: [],
        coverage: 'UNAVAILABLE',
        limitation: 'Report not found.',
      };
    }
    if (report.provenance.coverageState !== 'COMPLETE') {
      return {
        format: report.format,
        parts: [],
        coverage: report.provenance.coverageState,
        limitation: report.provenance.coverageLimitations[0] ?? 'Definition unavailable.',
      };
    }
    const parts: DefinitionResult['parts'] = [];
    for (const page of syntheticEstate.reportPages.filter((p) => p.reportId === report.id)) {
      const folder = 'definition/pages/' + page.sourceId;
      parts.push({
        path: folder + '/page.json',
        payload: Buffer.from(JSON.stringify({ displayName: page.displayName })).toString('base64'),
        payloadType: 'InlineBase64',
      });
      for (const visual of syntheticEstate.reportVisuals.filter(
        (v) => v.reportPageId === page.id,
      )) {
        const projections: unknown[] = [];
        for (const usage of [
          ...syntheticEstate.usageObservations,
          ...syntheticEstate.dimensionUsageObservations,
        ]) {
          if (
            !usage.direct ||
            usage.visualId !== visual.id ||
            usage.reportId !== report.id ||
            usage.pageId !== page.id
          )
            continue;
          const field =
            'measureId' in usage
              ? syntheticEstate.observedMeasures.find((m) => m.id === usage.measureId)
              : syntheticEstate.observedDimensions.find((d) => d.id === usage.dimensionId);
          if (!field || field.semanticModelId !== report.semanticModelId) continue;
          projections.push({
            role: usage.visualRole,
            ['measureId' in usage ? 'Measure' : 'Column']: {
              Expression: { SourceRef: { Entity: field.tableName } },
              Property: 'columnName' in field ? field.columnName : field.name,
            },
          });
        }
        parts.push({
          path: folder + '/visuals/' + visual.sourceId + '/visual.json',
          payload: Buffer.from(
            JSON.stringify({
              visual: {
                visualType: visual.visualType,
                ...(projections.length ? { query: { projections } } : {}),
              },
            }),
          ).toString('base64'),
          payloadType: 'InlineBase64',
        });
      }
    }
    return { format: format ?? report.format, parts, coverage: 'COMPLETE', limitation: null };
  }

  async getSemanticModelDefinition(
    workspaceId: string,
    semanticModelId: string,
  ): Promise<DefinitionResult> {
    const model = syntheticEstate.semanticModels.find(
      (candidate) => candidate.workspaceId === workspaceId && candidate.id === semanticModelId,
    );
    if (!model) {
      return {
        format: 'TMDL',
        parts: [],
        coverage: 'UNAVAILABLE',
        limitation: 'Semantic model not found.',
      };
    }
    const measures = syntheticEstate.observedMeasures.filter(
      ({ semanticModelId: candidate }) => candidate === semanticModelId,
    );
    const relationships =
      semanticModelId === 'model-finance'
        ? financeLinks
        : (wwiModels.find((p) => p.modelId === semanticModelId)?.relationships ?? []);
    return {
      format: 'TMDL',
      parts: [
        ...(relationships.length
          ? [
              {
                path: 'definition/relationships.tmdl',
                payloadType: 'InlineBase64' as const,
                payload: Buffer.from(
                  relationships
                    .map(
                      (l) =>
                        `relationship '${l.name}'\n\tfromColumn: ${l.fromTable}.${l.fromColumn}\n\ttoColumn: ${l.toTable}.${l.toColumn}`,
                    )
                    .join('\n'),
                ).toString('base64'),
              },
            ]
          : []),
        {
          path: 'definition/model.tmdl',
          payload: Buffer.from(
            measures.map(({ name, expression }) => `measure '${name}' = ${expression}`).join('\n'),
          ).toString('base64'),
          payloadType: 'InlineBase64',
        },
      ],
      coverage: 'COMPLETE',
      limitation: null,
    };
  }

  async getEndorsements(workspaceIds: string[]): Promise<unknown[]> {
    return syntheticEstate.semanticModels
      .filter(({ workspaceId }) => workspaceIds.includes(workspaceId))
      .map(({ id, endorsement }) => ({ itemId: id, endorsement }));
  }

  async getLineage(workspaceIds: string[]): Promise<unknown[]> {
    return syntheticEstate.reports
      .filter(({ workspaceId }) => workspaceIds.includes(workspaceId))
      .map(({ id, semanticModelId }) => ({
        source: semanticModelId,
        target: id,
        relationship: 'BINDS_TO',
      }));
  }
}
