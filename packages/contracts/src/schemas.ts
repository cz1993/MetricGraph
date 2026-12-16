import { z } from 'zod';

export const identifierSchema = z.string().min(1).max(200);
export const isoDateTimeSchema = z.string().datetime({ offset: true });

export const trustPlaneSchema = z.enum([
  'CONTROL_METADATA',
  'SEMANTIC_QUERY',
  'AGENT_ARTIFACT',
  'PUBLICATION',
]);

export const identityClassSchema = z.enum([
  'INTERACTIVE_USER',
  'SCANNER_WORKLOAD',
  'PRIVILEGED_METADATA',
  'AI_WORKLOAD',
  'PUBLISHER_WORKLOAD',
]);

export const capabilityStateSchema = z.enum([
  'AVAILABLE',
  'AVAILABLE_PREVIEW',
  'AVAILABLE_WITH_USER_CONSENT',
  'ADDITIONAL_PERMISSION_REQUIRED',
  'TENANT_SETTING_REQUIRED',
  'CAPACITY_REQUIRED',
  'UNSUPPORTED_MODEL',
  'UNAVAILABLE',
  'DEGRADED',
  'STALE_COMPATIBILITY_TEST',
]);

export const workspaceNameListSchema = z.object({
  names: z.array(z.string().trim().min(1).max(256)).min(1).max(1000),
});

export const resolvedWorkspaceSchema = z.object({
  inputName: z.string(),
  workspaceId: z.string().uuid().nullable(),
  displayName: z.string(),
  status: z.enum(['MATCHED', 'AMBIGUOUS', 'NOT_FOUND', 'INACCESSIBLE']),
  candidates: z.array(
    z.object({
      workspaceId: z.string().uuid(),
      displayName: z.string(),
      capacityId: z.string().uuid().nullable(),
      domainId: z.string().uuid().nullable(),
    }),
  ),
  message: z.string().nullable(),
});

export const scopePreflightSchema = z.object({
  workspaces: z.array(resolvedWorkspaceSchema),
  counts: z.object({
    workspaces: z.number().int().nonnegative(),
    semanticModels: z.number().int().nonnegative(),
    reports: z.number().int().nonnegative(),
    accessibleReports: z.number().int().nonnegative(),
    visualUsageReports: z.number().int().nonnegative(),
  }),
  capabilities: z.array(
    z.object({
      capability: z.string(),
      provider: z.string(),
      state: capabilityStateSchema,
      limitation: z.string().nullable(),
    }),
  ),
});

export const microsoftCapabilityProbeSchema = z.object({
  workspaceIds: z.array(z.string().uuid()).min(1).max(100),
  semanticModelIds: z.array(identifierSchema).max(100).default([]),
  includePreview: z.boolean().default(false),
});

export const capabilityRecordSchema = z.object({
  id: identifierSchema,
  capability: identifierSchema,
  provider: identifierSchema,
  state: capabilityStateSchema,
  trustPlane: trustPlaneSchema,
  identityClass: identityClassSchema,
  scopeLevel: z.enum(['TENANT', 'WORKSPACE', 'SEMANTIC_MODEL']),
  featureFlag: identifierSchema,
  apiVersion: identifierSchema,
  supportedFormats: z.array(z.string()),
  requiredTenantSetting: z.string().nullable(),
  requiredPermission: z.string().nullable(),
  fallbackChain: z.array(z.string()),
  lastCheckedAt: isoDateTimeSchema,
  limitation: z.string().nullable(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export const identityPolicySchema = z.object({
  id: identifierSchema,
  tenantId: identifierSchema,
  trustPlane: trustPlaneSchema,
  allowedIdentityClasses: z.array(identityClassSchema).min(1),
  downstreamAudience: z.string().nullable(),
  downstreamScopes: z.array(z.string()),
  interactiveUserRequired: z.boolean(),
  rlsPolicy: z.enum(['PRESERVE_USER_CONTEXT', 'METADATA_ONLY', 'NOT_APPLICABLE']),
  enabled: z.boolean(),
  createdAt: isoDateTimeSchema,
  updatedAt: isoDateTimeSchema,
});

export const microsoftCapabilityProbeResponseSchema = z.object({
  providerProfile: z.enum(['FABRIC_ENTERPRISE', 'SYNTHETIC_LOCAL']),
  liveTenantValidated: z.boolean(),
  target: z.object({
    workspaceIds: z.array(z.string().uuid()),
    semanticModelIds: z.array(identifierSchema),
  }),
  capabilities: z.array(capabilityRecordSchema),
  identityPolicies: z.array(identityPolicySchema),
  evidenceBoundary: z.literal('SYNTHETIC_OR_CONFIGURATION_ONLY'),
});

export const authorizedResourceBindingSchema = z.object({
  tenantId: identifierSchema,
  workspaceId: identifierSchema,
  semanticModelId: identifierSchema.nullable(),
  trustPlane: trustPlaneSchema,
  identityClass: identityClassSchema,
});

export const createScopeSchema = z.object({
  name: z.string().trim().min(1).max(200),
  tenantId: z.string().min(1),
  workspaceIds: z.array(z.string().uuid()).min(1),
  inputNames: z.array(z.string().trim().min(1)).min(1),
  externalDependencyPolicy: z
    .enum(['STRICT', 'EVIDENCE_ONLY', 'PROMPT_TO_EXPAND'])
    .default('PROMPT_TO_EXPAND'),
});

export const startScanSchema = z.object({
  scopeId: identifierSchema,
  type: z.enum(['INITIAL', 'INCREMENTAL', 'RETRY', 'RECLASSIFY']).default('INITIAL'),
});

export const graphQuerySchema = z.object({
  focusNodeId: identifierSchema,
  lens: z.enum(['BUSINESS', 'DEPENDENCIES', 'USAGE_IMPACT', 'RECONCILIATION', 'SANDBOX']),
  depth: z.number().int().min(1).max(3).default(1),
  direction: z.enum(['BOTH', 'UPSTREAM', 'DOWNSTREAM']).default('BOTH'),
  effectiveDate: z.string().date().optional(),
  limit: z.number().int().min(1).max(150).default(100),
});

export const approvalInputSchema = z.object({
  subjectType: z.string().min(1),
  subjectId: identifierSchema,
  decision: z.enum(['APPROVED', 'REJECTED', 'CHANGES_REQUESTED']),
  reason: z.string().trim().min(10).max(2000),
  evidenceLinks: z.array(z.string()).default([]),
});

export const promoteSandboxSchema = z.object({
  sandboxMetricId: identifierSchema,
  proposedName: z.string().trim().min(1).max(200),
  rationale: z.string().trim().min(10).max(2000),
});

export const promoteCandidateDraftSchema = z.object({
  rationale: z.string().trim().min(10).max(2000),
});

export const kpiContextSchema = z.object({
  effectiveDate: z.iso.date().optional(),
  businessContext: z
    .record(z.string().min(1).max(80), z.string().trim().min(1).max(100))
    .refine((c) => Object.keys(c).length <= 12)
    .optional(),
  period: z
    .enum([
      'CURRENT_PERIOD',
      'MTD',
      'QTD',
      'YTD',
      'PRIOR_YEAR',
      'ROLLING_PERIOD',
      'TARGET',
      'VARIANCE',
    ])
    .optional(),
  regionRole: z.enum(['CUSTOMER_REGION', 'SHIPMENT_DESTINATION']).optional(),
  scopeId: identifierSchema.optional(),
});
export type KpiContextInput = z.infer<typeof kpiContextSchema>;
export const daxPreviewRequestSchema = kpiContextSchema.extend({
  inputMode: z.enum(['NATURAL_LANGUAGE', 'DAX']),
  input: z.string().trim().min(3).max(12_000),
  sourceMeasureId: identifierSchema,
  semanticModelId: identifierSchema,
  confirmedModel: z.boolean(),
  dimensionId: identifierSchema.optional(),
});

export const agentDraftOutputSchema = z.object({
  proposedName: z.string().trim().min(1).max(200),
  measureExpression: z.string().trim().min(1).max(8_000),
  daxQuery: z.string().trim().min(1).max(12_000),
  explanation: z.string().trim().min(1).max(4_000),
  assumptions: z.array(z.string().trim().min(1).max(500)).max(12),
  confidence: z.number().min(0).max(1),
});

const boundedEvidenceText = z.string().trim().min(1).max(8_000);

export const pbiAuditMeasureEvidenceSchema = z.object({
  name: z.string().trim().min(1).max(300),
  table: z.string().trim().min(1).max(300),
  formula: z.string().max(8_000),
  status: z.enum(['UNUSED', 'USED (DAX only)', 'USED (Visual only)', 'USED (Visual + DAX)']),
  pages: z.union([z.string().max(4_000), z.array(z.string().max(300)).max(200)]),
  callers: z.union([z.string().max(4_000), z.array(z.string().max(300)).max(500)]).optional(),
  callsOthers: z.union([z.string().max(4_000), z.array(z.string().max(300)).max(500)]).optional(),
});

export const fabricSchemaDriftEvidenceSchema = z.object({
  layer: z.string().trim().min(1).max(200),
  driftType: z.string().trim().min(1).max(200),
  severity: z.enum(['info', 'warning', 'critical']),
  table: z.string().trim().min(1).max(300),
  column: z.string().max(300).nullable(),
  oldValue: z.unknown().optional(),
  newValue: z.unknown().optional(),
  downstreamImpact: z.array(z.string().max(1_000)).max(2_000),
  confidence: z.number().min(0).max(1).nullable(),
  workspace: z.string().max(300).nullable(),
});

export const powerBiOntologyEvidenceSchema = z.object({
  ontologyItem: z.string().trim().min(1).max(300),
  version: z.string().trim().min(1).max(100),
  source: z.string().trim().min(1).max(1_000),
  entities: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(300),
        description: z.string().max(2_000).optional(),
        properties: z
          .array(
            z.object({
              name: z.string().trim().min(1).max(300),
              type: z.string().trim().min(1).max(200),
              description: z.string().max(2_000).optional(),
            }),
          )
          .max(5_000),
      }),
    )
    .max(1_000),
  relationships: z
    .array(
      z.object({
        from: z.string().trim().min(1).max(300),
        fromProperty: z.string().max(300).optional(),
        to: z.string().trim().min(1).max(300),
        toProperty: z.string().max(300).optional(),
        type: z.string().max(200).optional(),
        cardinality: z.string().max(100).optional(),
      }),
    )
    .max(5_000),
  businessRules: z
    .array(
      z.object({
        name: z.string().trim().min(1).max(300),
        entity: z.string().max(300).optional(),
        description: z.string().max(2_000).optional(),
        source: z.string().max(1_000).optional(),
      }),
    )
    .max(5_000),
});

export const reportDesignIntegrationEvidenceSchema = z.object({
  pbiAudit: z.array(pbiAuditMeasureEvidenceSchema).max(10_000).optional(),
  schemaDrift: z.array(fabricSchemaDriftEvidenceSchema).max(10_000).optional(),
  ontology: powerBiOntologyEvidenceSchema.optional(),
});

export const reportDesignRequestSchema = kpiContextSchema.extend({
  previewRevision: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .optional(),
  description: boundedEvidenceText.min(10).max(12_000),
  semanticModelId: identifierSchema,
  confirmedModel: z.boolean(),
  integrationEvidence: reportDesignIntegrationEvidenceSchema.optional(),
});

export type WorkspaceNameListInput = z.infer<typeof workspaceNameListSchema>;
export type ResolvedWorkspace = z.infer<typeof resolvedWorkspaceSchema>;
export type ScopePreflight = z.infer<typeof scopePreflightSchema>;
export type MicrosoftCapabilityProbeInput = z.input<typeof microsoftCapabilityProbeSchema>;
export type AuthorizedResourceBindingInput = z.input<typeof authorizedResourceBindingSchema>;
export type CreateScopeInput = z.input<typeof createScopeSchema>;
export type StartScanInput = z.input<typeof startScanSchema>;
export type GraphQueryInput = z.input<typeof graphQuerySchema>;
export type ApprovalInput = z.input<typeof approvalInputSchema>;
export type PromoteSandboxInput = z.input<typeof promoteSandboxSchema>;
export type PromoteCandidateDraftInput = z.input<typeof promoteCandidateDraftSchema>;
export type DaxPreviewRequestInput = z.input<typeof daxPreviewRequestSchema>;
export type AgentDraftOutput = z.infer<typeof agentDraftOutputSchema>;
export type ReportDesignRequestInput = z.input<typeof reportDesignRequestSchema>;

const reviewEvidence = z.object({
  decisionId: identifierSchema,
  bindingId: identifierSchema,
  semanticModelId: identifierSchema,
  sourceId: identifierSchema,
  sourceChecksum: z.string().regex(/^[a-f0-9]{64}$/),
  validFrom: z.iso.date(),
  validTo: z.iso.date().nullable(),
  decidedAt: isoDateTimeSchema,
});
export const bindingReviewSchema = reviewEvidence.extend({
  measureId: identifierSchema,
  expressionHash: z.string().min(1),
  contractVersionId: identifierSchema,
  variantId: identifierSchema.nullable(),
  projectionId: identifierSchema.nullable(),
  grain: identifierSchema,
  timeBasis: identifierSchema,
  unit: identifierSchema,
  format: identifierSchema,
  conformance: z.enum(['EXACT', 'EQUIVALENT']),
});
export const regionPathSchema = reviewEvidence.extend({
  id: identifierSchema,
  role: z.enum(['CUSTOMER_REGION', 'SHIPMENT_DESTINATION']),
  dimensionId: identifierSchema,
  dimensionSourceId: identifierSchema,
  measureId: identifierSchema,
  active: z.boolean(),
  direction: z.enum(['DIMENSION_TO_FACT', 'FACT_TO_DIMENSION', 'BOTH']),
  cardinality: z.enum(['ONE_TO_MANY', 'MANY_TO_MANY', 'ONE_TO_ONE']),
});
export type BindingReview = z.infer<typeof bindingReviewSchema>;
export type RegionPath = z.infer<typeof regionPathSchema>;
