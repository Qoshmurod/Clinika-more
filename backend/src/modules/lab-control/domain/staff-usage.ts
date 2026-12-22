/**
 * Per-staff reagent use (like the staff sheets of the virology workbook): analyses each person did, per service,
 * times the service's norm; a norm line of a later stage counts only the tests that reached it. Pure, for tests.
 */
import { mediumPerTest, mediumUnitDivisor } from './reagent-control';

export interface StaffWork {
  userId: string | null;
  serviceId: string;
  tests: number;
  controls: number;
  /** last analysis stage these tests reached (left out = all stages) */
  reached?: number;
}

export interface NormLine {
  serviceId: string;
  reagentId: string;
  amount: number;
  mediumLiters: number | null;
  powderGramsPerLiter: number | null;
  unit: string;
  /** analysis stage of the line (left out = 1) */
  stage?: number;
}

export interface StaffReagentUse {
  reagentId: string;
  perTest: number;
  /** tests that reached this line's stage */
  tests: number;
  used: number;
}

export interface StaffServiceUse {
  serviceId: string;
  tests: number;
  controls: number;
  /** tests by the last stage they reached */
  reached: Map<number, number>;
  reagents: StaffReagentUse[];
}

export interface StaffUse {
  userId: string | null;
  tests: number;
  controls: number;
  services: StaffServiceUse[];
  /** Σ used per reagent over the person's services */
  totals: { reagentId: string; used: number }[];
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** The per-test amount in the reagent's unit (culture media from liters × g/L, like the daily deduction). */
export const perTestOf = (n: Pick<NormLine, 'amount' | 'mediumLiters' | 'powderGramsPerLiter' | 'unit'>): number => {
  const divisor = mediumUnitDivisor(n.unit);
  return n.mediumLiters && n.powderGramsPerLiter && divisor ? mediumPerTest(n.mediumLiters, n.powderGramsPerLiter, divisor) : n.amount;
};

/** Tests that reached `stage` (a result at an earlier stage skips the later stages' reagents). */
export const testsAtStage = (reached: Map<number, number>, stage: number): number => {
  let n = 0;
  for (const [r, tests] of reached) if (r >= stage) n += tests;
  return n;
};

/** Groups work by person (unattributed work, `userId` null, last), people by most analyses. */
export const staffUsage = (work: StaffWork[], norms: NormLine[]): StaffUse[] => {
  const byUser = new Map<string | null, StaffUse>();
  for (const w of work) {
    if (!w.tests && !w.controls) continue;
    const person = byUser.get(w.userId) ?? { userId: w.userId, tests: 0, controls: 0, services: [], totals: [] };
    byUser.set(w.userId, person);
    person.tests += w.tests;
    person.controls += w.controls;
    let svc = person.services.find((s) => s.serviceId === w.serviceId);
    if (!svc) {
      svc = { serviceId: w.serviceId, tests: 0, controls: 0, reached: new Map(), reagents: [] };
      person.services.push(svc);
    }
    svc.tests += w.tests;
    svc.controls += w.controls;
    const reached = w.reached ?? Number.MAX_SAFE_INTEGER;
    svc.reached.set(reached, (svc.reached.get(reached) ?? 0) + w.tests);
  }
  for (const person of byUser.values()) {
    const totals = new Map<string, number>();
    for (const svc of person.services) {
      svc.reagents = norms
        .filter((n) => n.serviceId === svc.serviceId)
        .map((n) => {
          const perTest = perTestOf(n);
          const tests = testsAtStage(svc.reached, n.stage ?? 1);
          const used = r6(perTest * (tests + svc.controls));
          totals.set(n.reagentId, r6((totals.get(n.reagentId) ?? 0) + used));
          return { reagentId: n.reagentId, perTest: r6(perTest), tests, used };
        });
    }
    person.totals = [...totals].map(([reagentId, used]) => ({ reagentId, used }));
  }
  return [...byUser.values()].sort((a, b) => (a.userId === null ? 1 : b.userId === null ? -1 : b.tests + b.controls - (a.tests + a.controls)));
};
