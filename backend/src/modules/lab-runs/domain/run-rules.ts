/**
 * How a plate (ELISA) or amplification (PCR) run is read. Every number comes from the kit instruction and is typed by
 * the laboratory in the assay setup: the application ships no cut-offs, control limits or Ct limits.
 */
export const RUN_METHODS = ['ELISA', 'PCR'] as const;
export type RunMethod = (typeof RUN_METHODS)[number];

export const WELL_OUTCOMES = ['POSITIVE', 'NEGATIVE', 'GREY', 'INVALID'] as const;
export type WellOutcome = (typeof WELL_OUTCOMES)[number];

export interface ControlRule {
  code: string;
  name: string;
  /** Wells needed at least. */
  wells: number;
  /** PCR: whether the target has to be detected in this control. ELISA: null. */
  detected: boolean | null;
  /** Allowed optical density (ELISA) or Ct (PCR), both ends included. A control with no signal expected may still have a Ct from `min` on. */
  min: number | null;
  max: number | null;
}

export interface RunRules {
  method: RunMethod;
  controls: ControlRule[];
  /** ELISA cut-off = factor × mean of the control's wells + constant; without a control the constant alone. */
  cutoffControl: string | null;
  cutoffFactor: number | null;
  cutoffConstant: number | null;
  /** ELISA: competitive kits read a low density as positive. */
  positiveWhen: 'ABOVE' | 'BELOW';
  /** ELISA: density / cut-off between these is a grey zone. */
  greyFrom: number | null;
  greyTo: number | null;
  /** PCR: positive up to this Ct, grey zone up to `ctGrey`, negative after it. */
  ctPositive: number | null;
  ctGrey: number | null;
  /** PCR: a negative sample counts only when its internal control has a Ct up to this one. */
  internalControlMax: number | null;
  positiveAnswer: string;
  negativeAnswer: string;
  greyAnswer: string | null;
}

export interface WellReading {
  position: string;
  kind: 'CONTROL' | 'SAMPLE';
  controlCode: string | null;
  value: number | null;
  /** PCR: read, and no signal appeared. */
  noSignal: boolean;
  internalControl: number | null;
}

export type RunProblem = { code: 'CONTROL_MISSING' | 'CONTROL_OUT' | 'CUTOFF'; control: string | null; position: string | null };

export interface RunReading {
  cutoff: number | null;
  problems: RunProblem[];
  /** Wells without a reading yet. */
  unread: string[];
  /** By position; samples get an outcome only when the controls are in order. */
  wells: Map<string, { ratio: number | null; outcome: WellOutcome | null }>;
}

const ROWS = 'ABCDEFGH';
const EPSILON = 1e-9;
export const WELL_POSITION = /^[A-H]([1-9]|1[0-2])$/;
export const PLATE_WELLS = 96;

/** Column by column, the way a plate is filled: A1, B1 ... H1, A2 ... */
export const wellIndex = (position: string): number => (Number(position.slice(1)) - 1) * ROWS.length + ROWS.indexOf(position[0]);

const round = (n: number, digits: number) => Number(n.toFixed(digits));
const isRead = (w: WellReading, method: RunMethod) => w.value !== null || (method === 'PCR' && w.noSignal);

const controlOk = (rule: ControlRule, w: WellReading): boolean => {
  if (rule.detected === false) return w.value === null || (rule.min !== null && w.value >= rule.min);
  if (w.value === null) return false;
  return (rule.min === null || w.value >= rule.min) && (rule.max === null || w.value <= rule.max);
};

const readElisa = (value: number, cutoff: number, rules: RunRules): WellOutcome => {
  const from = cutoff * (rules.greyFrom ?? 1);
  const to = cutoff * (rules.greyTo ?? 1);
  if (rules.positiveWhen === 'ABOVE') return value >= to - EPSILON ? 'POSITIVE' : value >= from - EPSILON ? 'GREY' : 'NEGATIVE';
  return value <= from + EPSILON ? 'POSITIVE' : value <= to + EPSILON ? 'GREY' : 'NEGATIVE';
};

const readPcr = (w: WellReading, rules: RunRules): WellOutcome => {
  if (w.value !== null && w.value <= rules.ctPositive!) return 'POSITIVE';
  if (w.value !== null && rules.ctGrey !== null && w.value <= rules.ctGrey) return 'GREY';
  const internal = rules.internalControlMax === null || (w.internalControl !== null && w.internalControl <= rules.internalControlMax);
  return internal ? 'NEGATIVE' : 'INVALID';
};

export const readRun = (rules: RunRules, wells: WellReading[]): RunReading => {
  const problems: RunProblem[] = [];
  const unread = wells.filter((w) => !isRead(w, rules.method)).map((w) => w.position);
  const of = (code: string) => wells.filter((w) => w.kind === 'CONTROL' && w.controlCode === code);
  for (const rule of rules.controls) {
    const own = of(rule.code);
    if (own.length < rule.wells) problems.push({ code: 'CONTROL_MISSING', control: rule.code, position: null });
    for (const w of own) if (isRead(w, rules.method) && !controlOk(rule, w)) problems.push({ code: 'CONTROL_OUT', control: rule.code, position: w.position });
  }

  let cutoff: number | null = null;
  if (rules.method === 'ELISA') {
    const values = rules.cutoffControl ? of(rules.cutoffControl).flatMap((w) => (w.value === null ? [] : [w.value])) : [];
    if (!rules.cutoffControl) cutoff = rules.cutoffConstant;
    else if (values.length) cutoff = (rules.cutoffFactor ?? 1) * (values.reduce((a, b) => a + b, 0) / values.length) + (rules.cutoffConstant ?? 0);
    if (cutoff !== null && cutoff <= 0) {
      problems.push({ code: 'CUTOFF', control: rules.cutoffControl, position: null });
      cutoff = null;
    }
  }

  const controlsRead = wells.every((w) => w.kind === 'SAMPLE' || isRead(w, rules.method));
  const usable = !problems.length && controlsRead && (rules.method === 'PCR' || cutoff !== null);
  const result: RunReading['wells'] = new Map();
  for (const w of wells) {
    const ratio = cutoff !== null && w.value !== null ? round(w.value / cutoff, 3) : null;
    const outcome = w.kind === 'SAMPLE' && usable && isRead(w, rules.method) ? (rules.method === 'ELISA' ? readElisa(w.value!, cutoff!, rules) : readPcr(w, rules)) : null;
    result.set(w.position, { ratio, outcome });
  }
  return { cutoff: cutoff === null ? null : round(cutoff, 4), problems, unread, wells: result };
};

export const answerFor = (rules: RunRules, outcome: WellOutcome | null): string | null => {
  if (outcome === 'POSITIVE') return rules.positiveAnswer;
  if (outcome === 'NEGATIVE') return rules.negativeAnswer;
  return outcome === 'GREY' ? rules.greyAnswer : null;
};

/** What is wrong with an assay setup, or null. */
export const checkRules = (r: RunRules): string | null => {
  const codes = r.controls.map((c) => c.code.toLowerCase());
  if (new Set(codes).size !== codes.length) return 'Two controls have the same code';
  for (const c of r.controls) {
    if (c.min !== null && c.max !== null && c.min > c.max) return 'A lower limit is above its upper limit';
    if (r.method === 'PCR' && c.detected === null) return 'Say whether each PCR control has to be detected';
  }
  if (r.method === 'ELISA') {
    if (r.cutoffControl && !r.controls.some((c) => c.code === r.cutoffControl)) return 'The cut-off uses a control that is not in the list';
    if (!r.cutoffControl && !(r.cutoffConstant! > 0)) return 'Enter how the cut-off is worked out';
    if ((r.greyFrom === null) !== (r.greyTo === null)) return 'Enter both ends of the grey zone';
    if (r.greyFrom !== null && r.greyFrom > r.greyTo!) return 'A lower limit is above its upper limit';
  } else {
    if (r.ctPositive === null) return 'Enter the Ct limit';
    if (r.ctGrey !== null && r.ctGrey < r.ctPositive) return 'A lower limit is above its upper limit';
  }
  return null;
};
