export interface CoverageLimitationObservation {
  reason: string | null;
  count?: number;
  subjectId?: string;
  affectedSubjects?: string[];
  visualUsage?: string;
  dependency?: string;
}

export interface CoverageLimitationSummary {
  reason: string;
  count: number;
  affectedSubjects: string[];
  severity: 'info' | 'warning' | 'critical';
  recommendedAction: string;
}

const defaultReason = 'Visual usage evidence incomplete';

function classifyCoverageRisk(
  reason: string,
  observation: CoverageLimitationObservation,
): Pick<CoverageLimitationSummary, 'severity' | 'recommendedAction'> {
  const normalized = reason.toLocaleLowerCase();
  if (
    normalized.includes('encrypted') ||
    normalized.includes('blocked') ||
    observation.visualUsage === 'UNAVAILABLE'
  ) {
    return {
      severity: 'critical',
      recommendedAction:
        'Request approved report-definition access or scan with a service principal allowed to inspect sensitivity-protected metadata.',
    };
  }
  if (normalized.includes('summary-page')) {
    return {
      severity: 'warning',
      recommendedAction:
        'Expand report-definition retrieval beyond summary pages, then re-run visual field usage capture.',
    };
  }
  return {
    severity: observation.dependency === 'PARTIAL' ? 'warning' : 'info',
    recommendedAction:
      'Re-run the scan after connector capabilities expose complete report definition and visual binding metadata.',
  };
}

export function summarizeCoverageLimitations(
  observations: CoverageLimitationObservation[],
): CoverageLimitationSummary[] {
  const grouped = new Map<
    string,
    {
      count: number;
      affectedSubjects: string[];
      severity: CoverageLimitationSummary['severity'];
      recommendedAction: string;
    }
  >();
  for (const observation of observations) {
    const reason = observation.reason?.trim() || defaultReason;
    const risk = classifyCoverageRisk(reason, observation);
    const current =
      grouped.get(reason) ??
      ({
        count: 0,
        affectedSubjects: [],
        severity: risk.severity,
        recommendedAction: risk.recommendedAction,
      } satisfies Omit<CoverageLimitationSummary, 'reason'>);
    current.count += observation.count ?? 1;
    const subjects =
      observation.affectedSubjects ?? (observation.subjectId ? [observation.subjectId] : []);
    for (const subject of subjects) {
      if (current.affectedSubjects.length < 4 && !current.affectedSubjects.includes(subject)) {
        current.affectedSubjects.push(subject);
      }
    }
    if (risk.severity === 'critical') current.severity = 'critical';
    if (current.severity === 'info' && risk.severity === 'warning') current.severity = 'warning';
    grouped.set(reason, current);
  }
  return [...grouped.entries()]
    .map(([reason, summary]) => ({ reason, ...summary }))
    .sort((left, right) => right.count - left.count || left.reason.localeCompare(right.reason));
}
