import {
  months,
  territories,
  validFilter,
  type RevenueFilter,
  type RevenueModel,
} from '../revenue/evidence.js';

export const question = 'Which Power BI visuals depend on Net Revenue?';
export const compareQuestion = 'Why is Net Revenue different between Finance and Sales?';
export const totalQuestion = 'What was Finance Net Revenue in May 2016?';
export const approvalQuestion = 'Is either definition approved for board reporting?';
export type Intent = {
  topic:
    | 'visuals'
    | 'inputs'
    | 'dependents'
    | 'comparison'
    | 'rebates'
    | 'alignment'
    | 'total'
    | 'governance'
    | 'drift'
    | 'definitions';
  model: RevenueModel | 'both';
  filter: RevenueFilter;
  usage: 'all' | 'direct' | 'indirect';
  evidenceOnly?: true;
};
export type DemoScope = { metricGraph: 'off' | 'finance' | 'both'; fabricIq: boolean };
export const noAccess: DemoScope = { metricGraph: 'off', fabricIq: false };
export const isAmount = (intent: Intent) =>
  intent.topic === 'comparison' || intent.topic === 'rebates' || intent.topic === 'alignment';
export function requiredScope(current: DemoScope, intent: Intent): DemoScope {
  const fabricIq = current.fabricIq || isAmount(intent) || intent.topic === 'total';
  const metricGraph =
    intent.topic === 'total' || current.metricGraph === 'both'
      ? current.metricGraph
      : intent.model === 'wwi-finance'
        ? 'finance'
        : 'both';
  return metricGraph === current.metricGraph && fabricIq === current.fabricIq
    ? current
    : { metricGraph, fabricIq };
}
export function scopeLabel(scope: DemoScope) {
  return [
    scope.metricGraph !== 'off' &&
      'MetricGraph · ' + (scope.metricGraph === 'both' ? 'Finance + Sales' : 'Finance'),
    scope.fabricIq && 'Fabric IQ · WWI totals',
  ]
    .filter(Boolean)
    .join(' / ');
}
export const starter = (scope: DemoScope) =>
  scope.fabricIq ? (scope.metricGraph === 'off' ? totalQuestion : compareQuestion) : question;

const unsupported =
  'I can trace Net Revenue to visuals, compare Finance and Sales, check approval or show a WWI total. Which would you like to explore?';
const measureHelp =
  'I can trace visuals and measures for Net Revenue only. Ask which visuals depend on Net Revenue, or ask how rebates explain the gap.';
const dateHelp =
  'Choose a single year or month from January 2013 through May 2016. For example, try “What about May 2016?”';
const regionHelp =
  'Choose one WWI territory or ask for all territories. The sample includes ' +
  territories.join(', ') +
  '.';

// Interpret a small, explicit vocabulary in the browser. Only the resulting
// enums and validated WWI filters can reach an evidence reader or graph link.
export function interpret(text: string, previous?: Intent): Intent | string {
  const q = text
    .toLowerCase()
    .replace(/^may (i|we|you) /, '')
    .replace(/[’']/g, '')
    .replace(/[^a-z0-9-]+/g, ' ')
    .trim();
  const impactQuestion =
    /\b(what|which|how many)\b.*\b(affected|impact\w*|break|depend\w*|visuals?|reports?|dashboards?)\b/.test(
      q,
    ) &&
    /\b(if|would|could)\b/.test(q) &&
    /\b(chang\w*|redefin\w*)\b/.test(q);
  const historyQuestion = /\b(when|has|did)\b.*\b(chang\w*|drift\w*|diverge\w*)\b/.test(q);
  if (
    !q ||
    (/\bchange\b/.test(q) && !impactQuestion && !historyQuestion) ||
    /\b(delete|write|approve|certify|update|publish|rename|edit|send|email|export|drop|password|secret|token|salary|margin|profit|inventory|customers?|forecast|orders?|budget|targets?|tax|costs?|units?|employees?|competitors?|expenses?|spend|weather|owner|owns?|permissions?|region breakdown|growth|trend|map|products?|countries|transactions?|invoices?|prices?|account|ebitda|headcount)\b/.test(
      q,
    )
  )
    return unsupported;
  const binding =
    /\b(visuals?|reports?|charts?|dashboards?|cards?|pages?|measures?|dependencies|depends? on|downstream|used|usage|affected|impacted)\b/.test(
      q,
    );
  const otherMetric =
    /\b(gross sales|booked sales|returns?|discounts?|average invoice|rebate exposure|revenue after rebates|revenue py|revenue yoy|revenue per|total sales)\b/.test(
      q,
    );
  if (
    (otherMetric && (binding || !q.includes('net revenue'))) ||
    (binding && /\brebates?\b/.test(q) && !/\b(gap|difference|variance|net revenue)\b/.test(q))
  )
    return measureHelp;
  // An explicit object of a usage question must be Net Revenue or a reference
  // to the current metric. Unknown names cannot select Net Revenue by default.
  const target = q.match(
    /\b(?:visuals?|reports?|charts?|measures?|pages?) (?:directly |indirectly )?(?:use|uses|show|depend on|reference|rely on) (?:the )?(.+)/,
  )?.[1];
  if (
    target &&
    !/^(?:(?:wwi )?(?:finance|sales)s? )?(?:net revenue|it|this|that|them)\b/.test(target)
  )
    return measureHelp;
  const all = /\b(full sample|entire sample|overall|reset filters|all data)\b/.test(q);
  const allDates = all || /\b(all (dates|months|years|time)|whole period)\b/.test(q);
  const allRegions = all || /\b(all (regions|territories)|every territory)\b/.test(q);
  const regions = territories.filter((t) => (' ' + q + ' ').includes(' ' + t.toLowerCase() + ' '));
  if (regions.length > 1 || (regions.length && allRegions)) return regionHelp;
  if (
    !regions.length &&
    !allRegions &&
    /\b(territory|territories|region|regions|northeast|northwest|midwest|north|south|canada|europe)\b/.test(
      q,
    ) &&
    !/\b(visuals?|reports?|charts?|by territory)\b/.test(q)
  )
    return regionHelp;
  const dates = q.match(/\b\d{4}(?:-\d{1,2})?\b/g) ?? [];
  const named = months.flatMap((name, i) =>
    new RegExp('\\b(?:' + name.toLowerCase() + '|' + name.slice(0, 3).toLowerCase() + ')\\b').test(
      q,
    )
      ? [i + 1]
      : [],
  );
  if (
    dates.length > 1 ||
    named.length > 1 ||
    (allDates && (named.length || dates.length)) ||
    /\b(q[1-4]|quarters?|today|yesterday|last|next|week|daily|day|ytd|mtd|between \d|since|before|after \d|to \d|through \d)\b/.test(
      historyQuestion ? q.replace(/\b(since (the )?)?last scan\b/g, '') : q,
    ) ||
    /\b\d{1,2}\b/.test(q.replace(/\d{4}-\d{1,2}/g, ''))
  )
    return dateHelp;
  let period = allDates ? '' : (dates[0] ?? previous?.filter.period ?? '');
  if (named[0]) {
    if (!period || dates[0]?.includes('-')) return dateHelp;
    period = period.slice(0, 4) + '-' + String(named[0]).padStart(2, '0');
  }
  const filter = {
    period,
    territory: allRegions ? '' : (regions[0] ?? previous?.filter.territory ?? ''),
  };
  if (!validFilter(filter)) return dateHelp;
  const filtered = Boolean(
    named.length || dates.length || regions.length || allDates || allRegions,
  );
  // A place can be the only filter. Reject unrecognized locations even
  // when there is no explicit date or previously selected territory.
  for (const match of q.matchAll(/\b(?:in|for|from|within|across)\s+(?:the )?([a-z]+)/g)) {
    const first = match[1]!;
    if (
      months.some((m) => [m.toLowerCase(), m.slice(0, 3).toLowerCase()].includes(first)) ||
      regions.some((t) => t.toLowerCase().split(' ')[0] === first)
    )
      continue;
    if (
      !/^(sales|finance|wwi|board|reporting|all|both|net|this|that|each|rebates?|revenue|the|my|our|power|graph|full|how|these|those|which|their|calculations?|calculating|models?|measures?|reports?|visuals?|it|them|terms|two|any|differences?|either|one|different|another|what|comparison|usd|place|dax)$/.test(
        first,
      )
    )
      return regionHelp;
  }
  const sales = /\bsales\b/.test(q.replace(/gross sales/g, ''));
  const finance = /\bfinance\b/.test(q);
  const model =
    (sales && finance) || /\bboth\b/.test(q)
      ? 'both'
      : sales
        ? 'wwi-sales'
        : finance
          ? 'wwi-finance'
          : (previous?.model ?? 'wwi-finance');
  const usage =
    /\bindirect(ly)?\b/.test(q) && !/\bdirect(ly)?\b/.test(q)
      ? 'indirect'
      : /\bdirect(ly)?\b/.test(q) && !/\bindirect(ly)?\b/.test(q)
        ? 'direct'
        : 'all';
  const result = (topic: Intent['topic']): Intent => ({
    topic,
    model: ['comparison', 'rebates', 'alignment', 'definitions'].includes(topic) ? 'both' : model,
    filter,
    usage: topic === 'visuals' ? usage : 'all',
  });
  if (impactQuestion) return result('visuals');
  if (historyQuestion) return result('drift');
  if (
    /\b(approved|approval|certified|governance|governed|official|authoritative|trusted|board reporting|which (one|definition) (can|should) (i|we) use)\b/.test(
      q,
    )
  )
    return {
      ...result('governance'),
      model: /\b(either|which|both)\b/.test(q) && !finance && !sales ? 'both' : model,
    };
  if (/\b(drift\w*|diverge\w*|changed|history|historical|earlier scan|previous scan)\b/.test(q))
    return result('drift');
  if (/\bdefinitions?\b/.test(q) && (model === 'both' || /\b(compare|differ\w*|vs)\b/.test(q)))
    return result('definitions');
  const amountOnly =
    /\b(how much|amount|totals?|value|what was|what is|whats|show me|give me)\b/.test(q) &&
    /\b(net revenue|totals?|value|amount)\b/.test(q) &&
    !/\b(why|compare\w*|differ\w*|gap|rebates?|variance|formulas?|inputs?|lineage|visuals?|reports?|measures?|charts?|cards?|pages?|dependencies|used|calculated|impact\w*|downstream|upstream|evidence)\b/.test(
      q,
    );
  if (
    (amountOnly &&
      (finance || sales || filtered || /\b(totals?|value|amount|what was|how much)\b/.test(q))) ||
    (filtered &&
      /\bnet revenue\b/.test(q) &&
      !previous &&
      !/\b(why|different|rebates?|visuals?|reports?|compare\w*)\b/.test(q))
  )
    return result('total');
  const visuals =
    /\b(visuals?|reports?|dashboards?|charts?|pages?|cards?|power ?bi|used|usage|affected|impacted)\b/.test(
      q,
    );
  const comparison =
    /\b(differ\w*|gap|variance|compare\w*|comparison|vs|versus|mismatch|discrepanc\w*|conflict|reconcile\w*|higher|lower|delta|disagree\w*|match|same|how (much|big|large)|amount|totals?|value)\b/.test(
      q,
    );
  const rebate = /\brebates?\b/.test(q);
  if (
    /\b(what if|would|align\w*|corrected|fix)\b/.test(q) &&
    (rebate || (previous && isAmount(previous)))
  ) {
    if (/\b(removed?|excluded?|omit\w*|without|ignore\w*|didnt|doesnt|not|never)\b/.test(q))
      return unsupported;
    return result('alignment');
  }
  if (
    comparison &&
    (finance || sales || /\b(net revenue|gap|variance|discrepanc\w*)\b/.test(q) || previous) &&
    !/\b(which|what|how many) (power bi )?(visuals?|reports?|pages?)\b/.test(q)
  )
    return result('comparison');
  if (
    /\b(dependent measures?|downstream measures?|measures? (depend|use|rely)|calculations? (depend|use))\b/.test(
      q,
    ) &&
    !visuals
  )
    return result('dependents');
  if (
    previous &&
    !filtered &&
    !sales &&
    !finance &&
    !rebate &&
    !visuals &&
    /\b(evidence|graph|verify|prove|proof|show me how|back that up)\b/.test(q)
  )
    return { ...previous, evidenceOnly: true };
  if (visuals || usage !== 'all' || /\b(downstream|where is|what depends on)\b/.test(q))
    return result('visuals');
  if (rebate) return result('rebates');
  if (
    /\b(upstream|feeds?|calculated?|calculations?|dax|formulas?|inputs?|derived|definition|define\w*|deduct\w*|subtract\w*|components?|depends? on|made up|lineage|sources?|comes? from|book of record)\b/.test(
      q,
    )
  )
    return result('inputs');
  if (finance && sales) return result('comparison');
  if (filtered && (previous || /\b(net revenue|finance|sales|rebates?)\b/.test(q)))
    return result(
      previous && (isAmount(previous) || previous.topic === 'total')
        ? previous.topic
        : 'comparison',
    );
  if ((sales || finance) && (previous || /\b(net revenue|rebates?)\b/.test(q))) {
    if (previous?.topic === 'visuals' && !/\bwhy\b/.test(q))
      return { ...result('visuals'), usage: previous.usage };
    if (
      previous?.topic === 'dependents' ||
      previous?.topic === 'inputs' ||
      previous?.topic === 'total' ||
      previous?.topic === 'governance' ||
      previous?.topic === 'drift'
    )
      return result(previous.topic);
    return result('comparison');
  }
  if (/^(what is|whats|tell me about|explain|show me) (wwi )?net revenue$/.test(q))
    return result('inputs');
  if (previous && /^(why|how so|why is that|why is it|what explains (it|that))$/.test(q))
    return result(previous.topic === 'visuals' ? 'inputs' : 'comparison');
  return unsupported;
}

export function suggestions(previous?: Intent) {
  if (!previous) return [compareQuestion, totalQuestion, 'How is Net Revenue calculated?'];
  if (previous.topic === 'total')
    return [compareQuestion, 'What about Sales?', 'Which visuals use it?'];
  if (previous.topic === 'governance' || previous.topic === 'definitions')
    return ['When did the definitions diverge?', compareQuestion, 'Which visuals are affected?'];
  if (isAmount(previous))
    return [
      previous.filter.period || previous.filter.territory
        ? 'Show the full sample'
        : 'What about May 2016?',
      previous.topic === 'alignment' ? 'Show me the rebates' : 'What if Sales deducted rebates?',
      'Which visuals are affected?',
      approvalQuestion,
    ];
  if (previous.topic === 'visuals')
    return [
      compareQuestion,
      previous.usage === 'indirect' ? 'Which are direct?' : 'Which are indirect?',
      'What feeds Net Revenue upstream?',
    ];
  return [compareQuestion, 'Which measures depend on it?', 'Which visuals use it?'];
}
