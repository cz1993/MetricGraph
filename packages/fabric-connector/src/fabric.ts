import type { ResolvedWorkspace, ScopePreflight } from '@metricgraph/contracts';
import type {
  DefinitionResult,
  MetadataScannerProvider,
  MetadataScanRequest,
  MetadataScanResult,
  MetadataScanStatus,
  ReportDefinitionProvider,
  SemanticModelDefinitionProvider,
  WorkspaceDirectoryEntry,
  WorkspaceDirectoryProvider,
} from './providers.js';
import { normalizeScannerWorkspace, readDatasources } from './lineage.js';
import { FabricHttpError } from './http.js';
import type { MicrosoftApiClient } from './http.js';

interface PagedResponse<T> {
  value?: T[];
  continuationUri?: string;
  continuationToken?: string;
}

async function readAllPages<T>(
  client: MicrosoftApiClient,
  initialUrl: string,
  signal?: AbortSignal,
): Promise<T[]> {
  const results: T[] = [];
  let url: string | null = initialUrl;
  const seen = new Set<string>();
  while (url) {
    if (seen.has(url))
      throw new Error('Microsoft API pagination returned a repeated continuation URI.');
    seen.add(url);
    const page: PagedResponse<T> = await client.requestJson<PagedResponse<T>>(url, {}, signal);
    results.push(...(page.value ?? []));
    url = page.continuationUri ?? null;
  }
  return results;
}

export class FabricWorkspaceDirectoryProvider implements WorkspaceDirectoryProvider {
  constructor(
    private readonly client: MicrosoftApiClient,
    private readonly capabilities: ScopePreflight['capabilities'],
  ) {}

  async listWorkspaces(signal?: AbortSignal): Promise<WorkspaceDirectoryEntry[]> {
    const rows = await readAllPages<{
      id: string;
      displayName: string;
      capacityId?: string;
      domainId?: string;
      type?: string;
    }>(this.client, 'https://api.fabric.microsoft.com/v1/workspaces', signal);
    return rows
      .filter(({ type }) => type !== 'Personal')
      .map(({ id, displayName, capacityId, domainId }) => ({
        id,
        displayName,
        capacityId: capacityId ?? null,
        domainId: domainId ?? null,
      }));
  }

  async resolveNames(names: string[], signal?: AbortSignal): Promise<ResolvedWorkspace[]> {
    const workspaces = await this.listWorkspaces(signal);
    return names.map((inputName) => {
      const candidates = workspaces.filter(
        ({ displayName }) =>
          displayName.localeCompare(inputName, undefined, { sensitivity: 'accent' }) === 0,
      );
      if (candidates.length === 1) {
        const match = candidates[0]!;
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
      if (candidates.length > 1) {
        return {
          inputName,
          workspaceId: null,
          displayName: inputName,
          status: 'AMBIGUOUS',
          candidates: candidates.map(({ id, displayName, capacityId, domainId }) => ({
            workspaceId: id,
            displayName,
            capacityId,
            domainId,
          })),
          message: 'More than one accessible workspace has this exact name. Select a stable ID.',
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

  async preflight(workspaceIds: string[], signal?: AbortSignal): Promise<ScopePreflight> {
    const workspaces = await this.listWorkspaces(signal);
    const selected = workspaces.filter(({ id }) => workspaceIds.includes(id));
    const counts = await Promise.all(
      selected.map(async ({ id }) => {
        const [models, reports] = await Promise.all([
          readAllPages<unknown>(
            this.client,
            `https://api.fabric.microsoft.com/v1/workspaces/${id}/semanticModels`,
            signal,
          ),
          readAllPages<unknown>(
            this.client,
            `https://api.fabric.microsoft.com/v1/workspaces/${id}/reports`,
            signal,
          ),
        ]);
        return { models: models.length, reports: reports.length };
      }),
    );
    const workspacesById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
    const resolved: ResolvedWorkspace[] = workspaceIds.map((workspaceId) => {
      const workspace = workspacesById.get(workspaceId);
      if (!workspace) {
        return {
          inputName: workspaceId,
          workspaceId: null,
          displayName: workspaceId,
          status: 'NOT_FOUND',
          candidates: [],
          message: 'The selected stable workspace ID is no longer accessible.',
        };
      }
      return {
        inputName: workspace.displayName,
        workspaceId: workspace.id,
        displayName: workspace.displayName,
        status: 'MATCHED',
        candidates: [
          {
            workspaceId: workspace.id,
            displayName: workspace.displayName,
            capacityId: workspace.capacityId,
            domainId: workspace.domainId,
          },
        ],
        message: null,
      };
    });
    return {
      workspaces: resolved,
      counts: {
        workspaces: selected.length,
        semanticModels: counts.reduce((sum, item) => sum + item.models, 0),
        reports: counts.reduce((sum, item) => sum + item.reports, 0),
        accessibleReports: counts.reduce((sum, item) => sum + item.reports, 0),
        visualUsageReports: 0,
      },
      capabilities: this.capabilities,
    };
  }
}

export class PowerBiAdminScannerProvider implements MetadataScannerProvider {
  constructor(private readonly client: MicrosoftApiClient) {}

  async startScan(request: MetadataScanRequest, signal?: AbortSignal): Promise<{ scanId: string }> {
    if (request.workspaceIds.length < 1 || request.workspaceIds.length > 100) {
      throw new Error('Power BI Admin Scanner batches require 1–100 workspace IDs.');
    }
    const query = new URLSearchParams({
      lineage: String(request.lineage),
      datasourceDetails: String(request.datasourceDetails),
      datasetSchema: String(request.datasetSchema),
      datasetExpressions: String(request.datasetExpressions),
      getArtifactUsers: String(request.artifactUsers),
    });
    const payload = await this.client.requestJson<{ id?: string }>(
      `https://api.powerbi.com/v1.0/myorg/admin/workspaces/getInfo?${query.toString()}`,
      { method: 'POST', body: JSON.stringify({ workspaces: request.workspaceIds }) },
      signal,
    );
    if (!payload.id) throw new Error('Power BI Admin Scanner did not return a scan ID.');
    return { scanId: payload.id };
  }

  async getScanStatus(scanId: string, signal?: AbortSignal): Promise<MetadataScanStatus> {
    const payload = await this.client.requestJson<{
      status?: MetadataScanStatus['status'];
      error?: unknown;
    }>(
      `https://api.powerbi.com/v1.0/myorg/admin/workspaces/scanStatus/${encodeURIComponent(scanId)}`,
      {},
      signal,
    );
    return {
      scanId,
      status: payload.status ?? 'Failed',
      error: payload.error
        ? 'The scanner returned an error; inspect administrator-safe diagnostics.'
        : null,
    };
  }

  async getScanResult(scanId: string, signal?: AbortSignal): Promise<MetadataScanResult> {
    const payload = await this.client.requestJson<{
      workspaces?: unknown[];
      datasourceInstances?: unknown[];
    }>(
      `https://api.powerbi.com/v1.0/myorg/admin/workspaces/scanResult/${encodeURIComponent(scanId)}`,
      {},
      signal,
    );
    const datasources = readDatasources(payload.datasourceInstances);
    return {
      scanId,
      datasources,
      workspaces: (payload.workspaces ?? []).map((w) => normalizeScannerWorkspace(w, datasources)),
      coverage: 'COMPLETE',
      errors: [],
    };
  }
}

interface DefinitionResponse {
  definition?: {
    format?: string;
    parts?: Array<{ path: string; payload: string; payloadType: 'InlineBase64' }>;
  };
}

function normalizeDefinition(payload: DefinitionResponse): DefinitionResult {
  return {
    format: payload.definition?.format ?? null,
    parts: payload.definition?.parts ?? [],
    coverage: 'COMPLETE',
    limitation: null,
  };
}

function definitionGap(error: unknown): DefinitionResult | never {
  if (error instanceof FabricHttpError && [400, 401, 403, 404].includes(error.status)) {
    return {
      format: null,
      parts: [],
      coverage: 'UNAVAILABLE',
      limitation:
        error.status === 403
          ? 'Definition access requires additional item permission or is blocked by sensitivity policy.'
          : `Definition access returned HTTP ${error.status}.`,
    };
  }
  throw error;
}

export class FabricPublicDefinitionProvider
  implements SemanticModelDefinitionProvider, ReportDefinitionProvider
{
  constructor(private readonly client: MicrosoftApiClient) {}

  async getSemanticModelDefinition(
    workspaceId: string,
    semanticModelId: string,
    signal?: AbortSignal,
  ): Promise<DefinitionResult> {
    try {
      const payload = await this.client.pollLongRunningOperation<DefinitionResponse>(
        `https://api.fabric.microsoft.com/v1/workspaces/${workspaceId}/semanticModels/${semanticModelId}/getDefinition?format=TMDL`,
        { method: 'POST' },
        signal,
      );
      return normalizeDefinition(payload);
    } catch (error) {
      return definitionGap(error);
    }
  }

  async getReportDefinition(
    workspaceId: string,
    reportId: string,
    format?: 'PBIR' | 'PBIRLegacy',
    signal?: AbortSignal,
  ): Promise<DefinitionResult> {
    try {
      const query = format ? `?format=${format}` : '';
      const payload = await this.client.pollLongRunningOperation<DefinitionResponse>(
        `https://api.fabric.microsoft.com/v1/workspaces/${workspaceId}/reports/${reportId}/getDefinition${query}`,
        { method: 'POST' },
        signal,
      );
      return normalizeDefinition(payload);
    } catch (error) {
      return definitionGap(error);
    }
  }
}
