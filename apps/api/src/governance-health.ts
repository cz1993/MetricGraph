export interface GovernanceControlScore {
  key: string;
  label: string;
  numerator: number;
  denominator: number;
  score: number;
}

export interface GovernanceMaturity {
  level: 100 | 200 | 300 | 400 | 500;
  label: 'Initial' | 'Repeatable' | 'Defined' | 'Capable' | 'Efficient';
  narrative: string;
}

export interface GovernancePriorityAction {
  key: string;
  title: string;
  score: number;
  gap: number;
  impact: string;
  nextStep: string;
  targetMaturityLevel: 200 | 300 | 400 | 500;
  route: string;
}

const scoreNarratives: Record<
  string,
  Omit<GovernancePriorityAction, 'score' | 'gap' | 'targetMaturityLevel'>
> = {
  definitionCompleteness: {
    key: 'definitionCompleteness',
    title: 'Complete governed KPI definitions',
    impact:
      'Critical KPIs remain dependent on tribal knowledge instead of approved business contracts.',
    nextStep: 'Prioritize missing KPI contract definitions with the accountable data steward.',
    route: '/catalog',
  },
  ownershipCoverage: {
    key: 'ownershipCoverage',
    title: 'Assign owners and stewards',
    impact:
      'Unowned KPI definitions cannot move through approval, exception, or endorsement gates reliably.',
    nextStep:
      'Assign a business owner and data steward before promoting additional KPI candidates.',
    route: '/catalog',
  },
  mappingCoverage: {
    key: 'mappingCoverage',
    title: 'Map observed measures to governed KPI contracts',
    impact:
      'Reports can keep using unmanaged, conflicting, or replicated formulas without visible accountability.',
    nextStep:
      'Work the KPI Management board, starting with candidate and conflicting measure lanes.',
    route: '/reviews',
  },
  visualEvidence: {
    key: 'visualEvidence',
    title: 'Expand visual usage evidence',
    impact:
      'Impact assessment remains incomplete when report visual field bindings are not captured.',
    nextStep: 'Resolve report-definition coverage blockers, then re-run visual usage capture.',
    route: '/connections',
  },
  sandboxCompliance: {
    key: 'sandboxCompliance',
    title: 'Close expired sandbox metrics',
    impact:
      'Experimental metrics can leak into production decision paths after their intended review window.',
    nextStep:
      'Archive, dispose, extend, or promote each expired sandbox metric with a recorded rationale.',
    route: '/sandbox',
  },
};

function targetMaturityLevel(score: number): GovernancePriorityAction['targetMaturityLevel'] {
  if (score < 40) return 200;
  if (score < 60) return 300;
  if (score < 80) return 400;
  return 500;
}

function maturityFor(overallScore: number, weakestScore: number): GovernanceMaturity {
  if (overallScore < 40 || weakestScore < 25) {
    return {
      level: 100,
      label: 'Initial',
      narrative:
        'Governance is still heavily exposed to undocumented practice, weak mappings, or unmanaged lifecycle exceptions.',
    };
  }
  if (overallScore < 60 || weakestScore < 40) {
    return {
      level: 200,
      label: 'Repeatable',
      narrative:
        'Some repeatable governance controls exist, but they are uneven and still leave high-value KPI usage exposed.',
    };
  }
  if (overallScore < 75 || weakestScore < 60) {
    return {
      level: 300,
      label: 'Defined',
      narrative:
        'Core controls are defined, but adoption still needs broader consistency across KPI ownership, evidence, and lifecycle gates.',
    };
  }
  if (overallScore < 90 || weakestScore < 80) {
    return {
      level: 400,
      label: 'Capable',
      narrative:
        'Governance is measured and mostly reliable, with targeted improvement needed for weaker controls.',
    };
  }
  return {
    level: 500,
    label: 'Efficient',
    narrative:
      'Governance controls are operating as a continuous improvement system with strong automation and audit coverage.',
  };
}

export function enrichGovernanceHealth(scores: GovernanceControlScore[]) {
  const overallScore = scores.length
    ? Math.round(scores.reduce((sum, score) => sum + score.score, 0) / scores.length)
    : 0;
  const weakestScore = scores.length ? Math.min(...scores.map(({ score }) => score)) : 0;
  const priorityActions = scores
    .filter(({ denominator, score }) => denominator > 0 && score < 90)
    .sort((left, right) => left.score - right.score || right.denominator - left.denominator)
    .slice(0, 3)
    .map((score) => {
      const narrative = scoreNarratives[score.key] ?? {
        key: score.key,
        title: `Improve ${score.label.toLocaleLowerCase()}`,
        impact: 'This control is below the expected threshold for production KPI governance.',
        nextStep: 'Assign an accountable steward and define the next measurable remediation step.',
        route: '/governance',
      };
      return {
        ...narrative,
        score: score.score,
        gap: Math.max(0, score.denominator - score.numerator),
        targetMaturityLevel: targetMaturityLevel(score.score),
      };
    });
  return {
    scores,
    overallScore,
    maturity: maturityFor(overallScore, weakestScore),
    priorityActions,
  };
}
