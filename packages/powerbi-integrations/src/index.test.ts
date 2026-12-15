import type { ReportDesignRequest, SemanticModel } from '@metricgraph/contracts';
import { syntheticEstate, demoEvidence } from '@metricgraph/test-fixtures';
import { createReportDesignPlan, normalizeReportDesignRequest } from './index.js';

function contextFor(model: SemanticModel) {
  return demoEvidence(model.id)!;
}

describe('Power BI integration report planner', () => {
  it('normalizes native upstream snake_case output keys', () => {
    expect(
      normalizeReportDesignRequest({
        description: 'Build an executive finance report.',
        semanticModelId: 'model-finance',
        confirmedModel: true,
        integrationEvidence: {
          pbiAudit: [{ name: 'Revenue', table: 'Finance', calls_others: 'Margin' }],
          schemaDrift: [
            {
              drift_type: 'column_drop',
              old: 'decimal',
              new: null,
              downstream_impact: ['reports:Executive'],
            },
          ],
        },
      }),
    ).toEqual(
      expect.objectContaining({
        integrationEvidence: expect.objectContaining({
          pbiAudit: [expect.objectContaining({ callsOthers: 'Margin' })],
          schemaDrift: [
            expect.objectContaining({
              driftType: 'column_drop',
              oldValue: 'decimal',
              newValue: null,
              downstreamImpact: ['reports:Executive'],
            }),
          ],
        }),
      }),
    );
  });

  it('combines usage, drift, and ontology evidence into a bounded draft', () => {
    const model = syntheticEstate.semanticModels.find(({ id }) => id === 'model-finance')!;
    const request: ReportDesignRequest = {
      description: 'Create a comprehensive executive Gross Sales dashboard by customer region.',
      semanticModelId: model.id,
      confirmedModel: true,
      effectiveDate: '2026-08-04',
      integrationEvidence: {
        pbiAudit: [
          {
            name: 'Gross Sales',
            table: 'Finance',
            formula: '[Gross Sales] - [Returns]',
            status: 'USED (Visual + DAX)',
            pages: ['Executive Summary', 'Revenue Trend'],
          },
        ],
        schemaDrift: [
          {
            layer: 'gold',
            driftType: 'column_drop',
            severity: 'critical',
            table: 'Unrelated Inventory',
            column: 'Legacy Code',
            downstreamImpact: ['reports:Inventory'],
            confidence: null,
            workspace: 'Finance',
          },
        ],
        ontology: {
          ontologyItem: 'Finance_v1',
          version: '1',
          source: 'Finance.pbix',
          entities: [
            {
              name: 'Finance',
              properties: [
                { name: 'Region', type: 'string' },
                { name: 'Date', type: 'date' },
              ],
            },
          ],
          relationships: [],
          businessRules: [{ name: 'Gross Sales', entity: 'Finance', source: 'DAX: Net Revenue' }],
        },
      },
    };
    const plan = createReportDesignPlan(request, contextFor(model));
    expect(plan.pages.map(({ name }) => name)).toEqual(['Executive summary', 'Drivers', 'Detail']);
    expect(plan.evidence.providers).toEqual([
      'METRICGRAPH',
      'PBI_AUDIT',
      'FABRIC_SCHEMA_DRIFT_DETECTIVE',
      'POWERBI_ONTOLOGY_EXTRACTOR',
    ]);
    expect(plan.evidence.selectedMeasureIds).toContain('measure-gross-sales');
    expect(plan.validation.state).toBe('WARNING');
    expect(plan.publication).toEqual(
      expect.objectContaining({ state: 'DRAFT_ONLY', requiresHumanReview: true }),
    );
  });

  it('excludes a measure touched by critical drift', () => {
    const model = syntheticEstate.semanticModels.find(({ id }) => id === 'model-finance')!;
    const plan = createReportDesignPlan(
      {
        description: 'Create a Gross Sales executive report.',
        semanticModelId: model.id,
        confirmedModel: true,
        effectiveDate: '2026-08-04',
        integrationEvidence: {
          schemaDrift: [
            {
              layer: 'semantic_model',
              driftType: 'measure_change',
              severity: 'critical',
              table: 'Finance',
              column: 'Gross Sales',
              downstreamImpact: ['reports:Executive Summary'],
              confidence: 1,
              workspace: 'Finance',
            },
          ],
        },
      },
      contextFor(model),
    );
    expect(plan.evidence.selectedMeasureIds).not.toContain('measure-gross-sales');
    expect(plan.validation.issues.map(({ code }) => code)).toContain('CRITICAL_SCHEMA_DRIFT');
  });

  it('blocks unsupported intent and never rewards imported terms', () => {
    const data = demoEvidence('model-finance')!;
    const request = {
      semanticModelId: data.model.id,
      description: 'Show Gross Sales.',
      effectiveDate: '2026-08-04',
      confirmedModel: true,
    };
    const plan = createReportDesignPlan(request, data);
    expect(plan.evidence.selectedMeasureIds).toEqual(['measure-gross-sales']);
    for (const entities of [[], [{ name: 'Aircraft', properties: [] }]]) {
      const imported = createReportDesignPlan(
        {
          ...request,
          integrationEvidence: {
            ontology: {
              ontologyItem: 'import',
              source: 'test',
              version: '1',
              entities,
              relationships: [],
              businessRules: [],
            },
          },
        },
        data,
      );
      expect(imported.evidence.selectedMeasureIds).toEqual(plan.evidence.selectedMeasureIds);
      expect(imported.optimization.score).toBe(plan.optimization.score);
    }
    for (const description of [
      'Show advertising spend by campaign.',
      'Show Net Revenue.',
      'Show Gross Sales by campaign.',
      'Show Gross Sales by region.',
      'Show a dashboard with headline KPIs.',
    ]) {
      expect(createReportDesignPlan({ ...request, description }, data)).toMatchObject({
        validation: { state: 'BLOCKED' },
        pages: [],
        evidence: { selectedMeasureIds: [] },
      });
    }
  });
});
