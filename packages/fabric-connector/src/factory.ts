import { createConfiguredTokenProvider } from './auth.js';
import { DefaultCapabilityRegistry } from './capabilities.js';
import {
  FabricPublicDefinitionProvider,
  FabricWorkspaceDirectoryProvider,
  PowerBiAdminScannerProvider,
} from './fabric.js';
import { MicrosoftApiClient } from './http.js';
import type {
  CapabilityRegistry,
  MetadataScannerProvider,
  ReportDefinitionProvider,
  SemanticModelDefinitionProvider,
  WorkspaceDirectoryProvider,
} from './providers.js';
import { SyntheticFabricProvider } from './synthetic.js';

export interface FabricProviderSet {
  mode: 'synthetic' | 'fabric';
  workspaceDirectory: WorkspaceDirectoryProvider;
  metadataScanner: MetadataScannerProvider;
  reportDefinitions: ReportDefinitionProvider;
  semanticModelDefinitions: SemanticModelDefinitionProvider;
  capabilities: CapabilityRegistry;
}

export function createFabricProviderSet(
  mode = process.env.METRICGRAPH_FABRIC_PROVIDER ?? 'synthetic',
): FabricProviderSet {
  if (mode === 'synthetic') {
    const provider = new SyntheticFabricProvider();
    return {
      mode: 'synthetic',
      workspaceDirectory: provider,
      metadataScanner: provider,
      reportDefinitions: provider,
      semanticModelDefinitions: provider,
      capabilities: new DefaultCapabilityRegistry({
        providerMode: 'synthetic',
        adminScanner: true,
        reportDefinitions: true,
        semanticDefinitions: true,
      }),
    };
  }
  if (mode !== 'fabric') throw new Error(`Unsupported Fabric provider mode: ${mode}.`);
  const tokenProvider = createConfiguredTokenProvider();
  const fabricClient = new MicrosoftApiClient(
    tokenProvider,
    'https://api.fabric.microsoft.com/.default',
  );
  const powerBiClient = new MicrosoftApiClient(
    tokenProvider,
    'https://analysis.windows.net/powerbi/api/.default',
  );
  const reportDefinitionsEnabled = process.env.METRICGRAPH_REPORT_DEFINITIONS === 'true';
  const semanticDefinitionsEnabled = process.env.METRICGRAPH_SEMANTIC_DEFINITIONS === 'true';
  const capabilities = new DefaultCapabilityRegistry({
    providerMode: 'fabric',
    adminScanner: process.env.METRICGRAPH_FABRIC_SCANNER_MODE === 'admin',
    reportDefinitions: reportDefinitionsEnabled,
    semanticDefinitions: semanticDefinitionsEnabled,
  });
  const definitions = new FabricPublicDefinitionProvider(fabricClient);
  const directoryCapabilities = capabilities
    .list()
    .map(({ capability, provider, state, limitation }) => ({
      capability,
      provider,
      state,
      limitation,
    }));
  return {
    mode: 'fabric',
    workspaceDirectory: new FabricWorkspaceDirectoryProvider(fabricClient, directoryCapabilities),
    metadataScanner: new PowerBiAdminScannerProvider(powerBiClient),
    reportDefinitions: definitions,
    semanticModelDefinitions: definitions,
    capabilities,
  };
}
