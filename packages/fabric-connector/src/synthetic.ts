import type { ResolvedWorkspace, ScopePreflight } from '@metricgraph/contracts';
import { syntheticEstate } from '@metricgraph/test-fixtures';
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
            const tableNames = [
              ...new Set([
                ...measures.map(({ tableName }) => tableName),
                ...dimensions.map(({ tableName }) => tableName),
              ]),
            ];
            return {
              id: model.sourceId,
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
    return { scanId, workspaces, coverage: 'COMPLETE', errors: [] };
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
    const measureUsages = syntheticEstate.usageObservations
      .filter(({ reportId: candidate }) => candidate === reportId)
      .map(({ measureId, visualRole }) => {
        const measure = syntheticEstate.observedMeasures.find(({ id }) => id === measureId);
        return {
          role: visualRole,
          Measure: {
            Expression: { SourceRef: { Entity: measure?.tableName ?? 'Unknown' } },
            Property: measure?.name ?? measureId,
          },
        };
      });
    const dimensionUsages = syntheticEstate.dimensionUsageObservations
      .filter(({ reportId: candidate }) => candidate === reportId)
      .map(({ dimensionId, visualRole }) => {
        const dimension = syntheticEstate.observedDimensions.find(({ id }) => id === dimensionId);
        return {
          role: visualRole,
          Column: {
            Expression: { SourceRef: { Entity: dimension?.tableName ?? 'Unknown' } },
            Property: dimension?.columnName ?? dimensionId,
          },
        };
      });
    return {
      format: format ?? report.format,
      parts: [
        {
          path: 'definition/pages/Summary/visuals/metricgraph/visual.json',
          payload: Buffer.from(
            JSON.stringify({ query: { projections: [...measureUsages, ...dimensionUsages] } }),
          ).toString('base64'),
          payloadType: 'InlineBase64',
        },
      ],
      coverage: 'COMPLETE',
      limitation: null,
    };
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
    return {
      format: 'TMDL',
      parts: [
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
