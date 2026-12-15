import type { ReportDesignRequest } from '@metricgraph/contracts';
import { syntheticEstate, demoEvidence } from '@metricgraph/test-fixtures';
import { strFromU8, unzipSync } from 'fflate';
import { createReportDesignPlan } from './index.js';
import { createPbirArtifact } from './pbir.js';

describe('Power BI PBIR artifact renderer', () => {
  it('renders a deterministic loadable project shape from governed model objects', async () => {
    const model = syntheticEstate.semanticModels.find(({ id }) => id === 'model-finance')!;
    const measures = syntheticEstate.observedMeasures.filter(
      ({ semanticModelId }) => semanticModelId === model.id,
    );
    const dimensions = syntheticEstate.observedDimensions.filter(
      ({ semanticModelId }) => semanticModelId === model.id,
    );
    const workspace = syntheticEstate.workspaces.find(
      ({ workspaceId }) => workspaceId === model.workspaceId,
    )!;
    const request: ReportDesignRequest = {
      description: 'Create a comprehensive Gross Sales dashboard by customer region.',
      semanticModelId: model.id,
      confirmedModel: true,
      effectiveDate: '2026-08-04',
    };
    const plan = createReportDesignPlan(request, demoEvidence(model.id)!);
    const context = { model, workspaceName: workspace.displayName, measures, dimensions };
    const first = await createPbirArtifact(plan, context, { validateOfficialSchemas: false });
    const second = await createPbirArtifact(plan, context, { validateOfficialSchemas: false });

    expect(first.sha256).toBe(second.sha256);
    expect(first.validation).toEqual(
      expect.objectContaining({ structural: 'PASSED', officialSchemas: 'NOT_RUN' }),
    );
    expect(first.publication).toEqual({
      state: 'DRAFT_ONLY',
      requiresPowerBiDesktopReview: true,
      semanticModelWritePerformed: false,
      reportPublishPerformed: false,
    });

    const archive = unzipSync(Buffer.from(first.base64, 'base64'));
    expect(Object.keys(archive)).toEqual(expect.arrayContaining([first.entryPoint]));
    expect(Object.keys(archive).filter((path) => path.endsWith('/page.json'))).toHaveLength(
      plan.pages.length,
    );
    expect(Object.keys(archive).filter((path) => path.endsWith('/visual.json'))).toHaveLength(
      plan.pages.reduce((sum, page) => sum + page.visuals.length, 0),
    );

    const definitionPath = Object.keys(archive).find((path) => path.endsWith('/definition.pbir'))!;
    const definition = JSON.parse(strFromU8(archive[definitionPath]!)) as {
      datasetReference: { byConnection: { connectionString: string } };
    };
    expect(definition.datasetReference.byConnection.connectionString).toContain(
      `semanticmodelid="${model.sourceId}"`,
    );
    expect(definition.datasetReference.byConnection.connectionString).toContain(
      `/${workspace.displayName}"`,
    );

    const visualPath = Object.keys(archive).find((path) => path.endsWith('/visual.json'))!;
    const visualText = strFromU8(archive[visualPath]!);
    const selectedNames = plan.evidence.selectedMeasureIds.map(
      (id) => measures.find((measure) => measure.id === id)!.name,
    );
    expect(selectedNames.some((name) => visualText.includes(name))).toBe(true);
    expect(visualText).not.toContain('measure-net-revenue');
  });

  it('refuses plan fields that are outside the confirmed model', async () => {
    const model = syntheticEstate.semanticModels.find(({ id }) => id === 'model-finance')!;
    const plan = createReportDesignPlan(
      {
        description: 'Show Gross Sales by customer region.',
        semanticModelId: model.id,
        confirmedModel: true,
        effectiveDate: '2026-08-04',
      },
      demoEvidence(model.id)!,
    );
    plan.pages[0]!.visuals[0]!.measureIds = ['measure-outside-model'];

    await expect(
      createPbirArtifact(
        plan,
        {
          model,
          workspaceName: 'Finance',
          measures: syntheticEstate.observedMeasures.filter(
            ({ semanticModelId }) => semanticModelId === model.id,
          ),
          dimensions: syntheticEstate.observedDimensions.filter(
            ({ semanticModelId }) => semanticModelId === model.id,
          ),
        },
        { validateOfficialSchemas: false },
      ),
    ).rejects.toThrow('outside the confirmed model');
  });
});
