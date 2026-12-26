import type { LineageIndexItem, ModelLineage } from '@metricgraph/contracts';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api.js';
import { useDrafts } from './reviews.js';
import { startReview } from './fabric-definition.js';

export function selection(model: Pick<LineageIndexItem, 'scopeId' | 'modelId'>) {
  return { scopeId: model.scopeId, modelId: model.modelId };
}
export function metricPath(
  model: LineageIndexItem,
  measureId: string,
  destination: 'graph' | 'ontology' | 'lineage',
  entity?: string,
) {
  return (
    '/' +
    destination +
    '?' +
    new URLSearchParams({
      ...(destination === 'graph' ? { lens: 'LINEAGE' } : {}),
      ...selection(model),
      measureId,
      ...(entity ? { entity } : {}),
    }).toString()
  );
}
export function useLineageIndex(enabled = true) {
  return useQuery({
    queryKey: ['lineage'],
    queryFn: () => api<{ items: LineageIndexItem[] }>('/api/v1/lineage'),
    staleTime: 0,
    enabled,
  });
}
export function useModelReview(selected?: LineageIndexItem) {
  const { drafts, update } = useDrafts();
  const snapshot = useQuery({
    queryKey: [
      'lineage',
      selected?.scopeId,
      selected?.modelId,
      selected?.observedAt,
      selected?.stale,
    ],
    enabled: !!selected,
    queryFn: () =>
      api<ModelLineage>(
        '/api/v1/lineage/' +
          encodeURIComponent(selected!.modelId) +
          '?scopeId=' +
          encodeURIComponent(selected!.scopeId),
      ),
    staleTime: 0,
  });
  const model = selected && !snapshot.isError ? snapshot.data : undefined;
  const key = JSON.stringify([model?.scopeId, model?.workspaceId, model?.modelId, model?.checksum]);
  const draft = useMemo(
    () => (model ? (drafts.get(key) ?? startReview(model)) : null),
    [drafts, key, model],
  );
  return { snapshot, model, key, draft, update };
}
