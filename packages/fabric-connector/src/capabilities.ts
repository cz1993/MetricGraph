import type {
  CapabilityRecord,
  CapabilityState,
  IdentityClass,
  TrustPlane,
} from '@metricgraph/contracts';
import type { CapabilityRegistry } from './providers.js';

const now = '2026-08-04T05:00:00.000Z';

export class DefaultCapabilityRegistry implements CapabilityRegistry {
  private readonly records: CapabilityRecord[];

  constructor(options: {
    providerMode: 'synthetic' | 'fabric';
    adminScanner: boolean;
    reportDefinitions: boolean;
    semanticDefinitions: boolean;
  }) {
    const record = (
      capability: string,
      provider: string,
      state: CapabilityState,
      limitation: string | null,
      trustPlane: TrustPlane = 'CONTROL_METADATA',
      identityClass: IdentityClass = 'SCANNER_WORKLOAD',
      formats: string[] = [],
      fallbackChain: string[] = [],
      requiredTenantSetting: string | null = null,
      requiredPermission: string | null = null,
    ): CapabilityRecord => ({
      id: `capability-${capability.toLowerCase()}-${provider.toLowerCase()}`,
      capability,
      provider,
      state,
      trustPlane,
      identityClass,
      scopeLevel: capability.startsWith('INFO_') ? 'SEMANTIC_MODEL' : 'TENANT',
      featureFlag: `METRICGRAPH_${capability}`,
      apiVersion: options.providerMode === 'synthetic' ? 'synthetic-v1' : 'v1',
      supportedFormats: formats,
      requiredTenantSetting,
      requiredPermission,
      fallbackChain,
      lastCheckedAt: now,
      limitation,
      createdAt: now,
      updatedAt: now,
    });
    this.records = [
      record('FABRIC_WORKSPACE_DIRECTORY', options.providerMode.toUpperCase(), 'AVAILABLE', null),
      record(
        'WORKSPACE_DIRECTORY',
        options.providerMode.toUpperCase(),
        'AVAILABLE',
        'Compatibility alias; use FABRIC_WORKSPACE_DIRECTORY for new integrations.',
      ),
      record(
        'POWER_BI_ADMIN_METADATA_SCAN',
        options.adminScanner ? 'POWER_BI_ADMIN_SCANNER' : options.providerMode.toUpperCase(),
        options.adminScanner || options.providerMode === 'synthetic' ? 'AVAILABLE' : 'UNAVAILABLE',
        options.adminScanner || options.providerMode === 'synthetic'
          ? null
          : 'Power BI read-only Admin Scanner tenant settings are not enabled.',
        'CONTROL_METADATA',
        'SCANNER_WORKLOAD',
        [],
        ['FABRIC_WORKSPACE_DIRECTORY'],
        'Service principals can access read-only admin APIs',
        'Tenant-scoped scanner authorization with selected-scope persistence',
      ),
      record(
        'BROAD_METADATA_SCAN',
        options.adminScanner ? 'POWER_BI_ADMIN_SCANNER' : options.providerMode.toUpperCase(),
        options.adminScanner || options.providerMode === 'synthetic' ? 'AVAILABLE' : 'UNAVAILABLE',
        'Compatibility alias; use POWER_BI_ADMIN_METADATA_SCAN for new integrations.',
      ),
      record(
        'REPORT_VISUAL_BINDINGS',
        options.reportDefinitions ? 'FABRIC_REPORT_DEFINITION' : options.providerMode.toUpperCase(),
        options.reportDefinitions || options.providerMode === 'synthetic'
          ? 'AVAILABLE'
          : 'ADDITIONAL_PERMISSION_REQUIRED',
        options.reportDefinitions || options.providerMode === 'synthetic'
          ? null
          : 'Fabric Get Report Definition currently requires read and write permission.',
        'CONTROL_METADATA',
        'PRIVILEGED_METADATA',
        ['PBIR', 'PBIRLegacy'],
      ),
      record(
        'SEMANTIC_MODEL_DEFINITION',
        options.semanticDefinitions
          ? 'FABRIC_SEMANTIC_MODEL_DEFINITION'
          : options.providerMode.toUpperCase(),
        options.semanticDefinitions || options.providerMode === 'synthetic'
          ? 'AVAILABLE'
          : 'ADDITIONAL_PERMISSION_REQUIRED',
        options.semanticDefinitions || options.providerMode === 'synthetic'
          ? null
          : 'Fabric Get Semantic Model Definition currently requires read and write permission.',
        'CONTROL_METADATA',
        'PRIVILEGED_METADATA',
        ['TMDL', 'TMSL'],
      ),
      record(
        'FABRIC_GRAPH',
        'FABRIC_GRAPH_GQL_PREVIEW',
        'UNAVAILABLE',
        'Preview integration is feature-flagged; the relational graph projection is active.',
      ),
      record(
        'POWER_BI_EXECUTE_QUERY_JSON',
        'POWER_BI_REST',
        'UNAVAILABLE',
        'The bounded delegated-user query adapter has not landed yet.',
        'SEMANTIC_QUERY',
        'INTERACTIVE_USER',
        ['JSON'],
        [],
        'Dataset Execute Queries REST API',
        'Delegated Dataset.Read.All or Dataset.ReadWrite.All plus model access',
      ),
      record(
        'POWER_BI_EXECUTE_DAX_ARROW',
        'POWER_BI_REST_ARROW',
        'UNAVAILABLE',
        'The Arrow adapter and capacity probe have not landed yet.',
        'SEMANTIC_QUERY',
        'INTERACTIVE_USER',
        ['ARROW_IPC'],
        ['POWER_BI_EXECUTE_QUERY_JSON'],
        'Dataset Execute Queries REST API and XMLA endpoint tenant settings',
        'Delegated semantic-model query access on Premium or Fabric capacity',
      ),
      ...['MEASURES', 'TABLES', 'COLUMNS', 'RELATIONSHIPS'].map((name) =>
        record(
          `INFO_VIEW_${name}`,
          'XMLA_OR_SEMPY',
          'ADDITIONAL_PERMISSION_REQUIRED',
          name === 'MEASURES'
            ? 'A successful selected-model INFO.VIEW.MEASURES probe is required for full INFO coverage.'
            : 'Optional metadata enrichment requires a separately authorized XMLA or SemPy path.',
          'CONTROL_METADATA',
          'PRIVILEGED_METADATA',
          ['ROWSET'],
          name === 'MEASURES' ? ['SEMANTIC_MODEL_DEFINITION'] : [],
          'XMLA endpoints enabled for the selected capacity',
          'Selected-model semantic-model admin; write permission is needed for expression visibility',
        ),
      ),
      record(
        'SEMPY_MEASURE_EVALUATION',
        'SEMANTIC_LINK_PYTHON',
        'UNAVAILABLE',
        'The version-pinned SemPy runner has not landed yet.',
        'SEMANTIC_QUERY',
        'INTERACTIVE_USER',
      ),
      record(
        'AI_FOUNDRY_ENTRA',
        'MICROSOFT_FOUNDRY',
        'UNAVAILABLE',
        'The approved Foundry deployment and keyless provider adapter are not configured.',
        'AGENT_ARTIFACT',
        'AI_WORKLOAD',
      ),
      record(
        'AI_CUSTOM_KEYED',
        'OPENAI_COMPATIBLE',
        'UNAVAILABLE',
        'Custom endpoints remain disabled until allowlist, vault reference, and data policy are configured.',
        'AGENT_ARTIFACT',
        'AI_WORKLOAD',
      ),
      ...['DOCUMENTATION', 'SKILL', 'MCP'].map((name) =>
        record(
          `ARTIFACT_${name}`,
          'METRICGRAPH',
          'UNAVAILABLE',
          'Artifact generation has not landed yet.',
          'AGENT_ARTIFACT',
          'AI_WORKLOAD',
        ),
      ),
      record(
        'PBIR_ARTIFACT_GENERATION',
        'METRICGRAPH_PBIR',
        'UNAVAILABLE',
        'Offline PBIR generation is gated on the read-only phases.',
        'PUBLICATION',
        'PUBLISHER_WORKLOAD',
        ['PBIR'],
      ),
      record(
        'FABRIC_REPORT_PUBLICATION',
        'FABRIC_REPORT_API',
        'UNAVAILABLE',
        'Publication is disabled until an exact test workspace and publisher identity are approved.',
        'PUBLICATION',
        'PUBLISHER_WORKLOAD',
        ['PBIR'],
      ),
    ];
  }

  list(): CapabilityRecord[] {
    return structuredClone(this.records);
  }

  get(capability: string): CapabilityRecord | null {
    return structuredClone(this.records.find((record) => record.capability === capability) ?? null);
  }

  isAvailable(capability: string): boolean {
    return this.records.some(
      (record) => record.capability === capability && record.state === 'AVAILABLE',
    );
  }
}
