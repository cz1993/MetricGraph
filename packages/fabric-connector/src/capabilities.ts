import type { CapabilityRecord } from '@metricgraph/contracts';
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
      state: CapabilityRecord['state'],
      limitation: string | null,
      formats: string[] = [],
    ): CapabilityRecord => ({
      id: `capability-${capability.toLowerCase()}-${provider.toLowerCase()}`,
      capability,
      provider,
      state,
      featureFlag: `METRICGRAPH_${capability}`,
      apiVersion: options.providerMode === 'synthetic' ? 'synthetic-v1' : 'v1',
      supportedFormats: formats,
      lastCheckedAt: now,
      limitation,
      createdAt: now,
      updatedAt: now,
    });
    this.records = [
      record('WORKSPACE_DIRECTORY', options.providerMode.toUpperCase(), 'AVAILABLE', null),
      record(
        'BROAD_METADATA_SCAN',
        options.adminScanner ? 'POWER_BI_ADMIN_SCANNER' : options.providerMode.toUpperCase(),
        options.adminScanner || options.providerMode === 'synthetic' ? 'AVAILABLE' : 'UNAVAILABLE',
        options.adminScanner || options.providerMode === 'synthetic'
          ? null
          : 'Power BI read-only Admin Scanner tenant settings are not enabled.',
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
        ['TMDL', 'TMSL'],
      ),
      record(
        'FABRIC_GRAPH',
        'FABRIC_GRAPH_GQL_PREVIEW',
        'UNAVAILABLE',
        'Preview integration is feature-flagged; the relational graph projection is active.',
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
