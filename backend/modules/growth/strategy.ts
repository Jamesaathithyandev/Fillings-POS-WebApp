export const stages = ['Idea', 'Scheduled', 'Running', 'Review', 'Complete'] as const;
export type Stage = (typeof stages)[number];
export type Strategy = {
  stage: Stage;
  channel: string;
  objective: string;
  audience: string;
  offer: string;
  creative: string;
  owner: string;
  start: string;
  end: string;
  targetOrders: number | null;
  targetSalesPaise: number | null;
  impressions: number | null;
  clicks: number | null;
  learning: string;
  decision: string;
  tasks: { label: string; due: string; done: boolean }[];
};
export function blankStrategy(): Strategy {
  return {
    stage: 'Idea',
    channel: '',
    objective: '',
    audience: '',
    offer: '',
    creative: '',
    owner: '',
    start: '',
    end: '',
    targetOrders: null,
    targetSalesPaise: null,
    impressions: null,
    clicks: null,
    learning: '',
    decision: '',
    tasks: [],
  };
}
export const validMonth = (s: string) => /^\d{4}-(0[1-9]|1[0-2])$/.test(s);
function validDate(s: string) {
  return (
    /^\d{4}-\d{2}-\d{2}$/.test(s) &&
    Number.isFinite(Date.parse(s)) &&
    new Date(s).toISOString().slice(0, 10) === s
  );
}
export function checkedStrategy(value: Strategy): Strategy {
  const s = { ...blankStrategy(), ...value };
  if (!stages.includes(s.stage)) throw Error('Choose a campaign stage.');
  for (const k of [
    'owner',
    'objective',
    'audience',
    'offer',
    'creative',
    'channel',
    'learning',
    'decision',
  ] as const) {
    if (typeof s[k] !== 'string' || s[k].length > 2000)
      throw Error('Keep strategy text under 2,000 characters per field.');
    s[k] = s[k].trim();
  }
  if (
    (s.start && !validDate(s.start)) ||
    (s.end && !validDate(s.end)) ||
    (s.start && s.end && s.end < s.start)
  )
    throw Error('Check the campaign dates.');
  for (const n of [s.targetOrders, s.targetSalesPaise, s.impressions, s.clicks]) {
    if (n !== null && (!Number.isSafeInteger(n) || n < 0))
      throw Error('Targets and results must be non-negative whole counts or amounts in paise.');
  }
  if (s.clicks !== null && s.impressions !== null && s.clicks > s.impressions)
    throw Error('Clicks cannot exceed impressions.');
  if (
    !Array.isArray(s.tasks) ||
    s.tasks.length > 30 ||
    s.tasks.some(
      (t) =>
        !t ||
        typeof t.label !== 'string' ||
        !t.label.trim() ||
        t.label.length > 250 ||
        typeof t.done !== 'boolean' ||
        (t.due && !validDate(t.due)),
    )
  )
    throw Error('Each action needs a description and a valid date if supplied.');
  return s;
}
