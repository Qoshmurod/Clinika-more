export const REFERRAL_STATES = ['SENT', 'RECEIVED', 'CANCELLED'] as const;
export type ReferralState = (typeof REFERRAL_STATES)[number];
/** OVERDUE is a filter: still SENT and past its due day. */
export const REFERRAL_FILTERS = [...REFERRAL_STATES, 'OVERDUE'] as const;
export type ReferralFilter = (typeof REFERRAL_FILTERS)[number];

export const referralState = (r: { receivedAt: Date | null; cancelledAt: Date | null }): ReferralState => {
  if (r.cancelledAt) return 'CANCELLED';
  return r.receivedAt ? 'RECEIVED' : 'SENT';
};

/** Whole days past the due day; 0 when the answer came, the entry is cancelled or the day has not passed. */
export const overdueDays = (r: { receivedAt: Date | null; cancelledAt: Date | null; dueOn: string }, today: string): number =>
  referralState(r) === 'SENT' ? Math.max(0, Math.round((Date.parse(`${today}T00:00:00Z`) - Date.parse(`${r.dueOn}T00:00:00Z`)) / 86_400_000)) : 0;

export interface ExternalSource {
  referralId: string;
  referralNumber: number;
  testId: string;
  testName: string;
  destination: string;
  dueOn: string;
  /** null: sent, no answer yet */
  receivedAt: string | null;
  documentNumber: string | null;
  documentDate: string | null;
}

const dot = (day: string): string => day.slice(0, 10).split('-').reverse().join('.');

/** Printed under the values: which of them another laboratory measured, one line per referral. */
export const externalLines = (sources: ExternalSource[], withValue: ReadonlySet<string>): string[] => {
  const byReferral = new Map<string, ExternalSource[]>();
  for (const s of sources) if (s.receivedAt && withValue.has(s.testId)) byReferral.set(s.referralId, [...(byReferral.get(s.referralId) ?? []), s]);
  return [...byReferral.values()].map((list) => {
    const [{ destination, documentNumber, documentDate }] = list;
    const document = [documentNumber && `№ ${documentNumber}`, documentDate && dot(documentDate)].filter(Boolean).join(', ');
    return `Boshqa laboratoriyada bajarilgan: ${list.map((s) => s.testName).join(', ')}. Laboratoriya: ${destination}${document ? `, hujjat ${document}` : ''}.`;
  });
};

/** A registered service with the last analysis stage whose reagents are counted here (0: none, another laboratory does it). */
export interface UsageLine {
  id: string;
  serviceId: string;
  serviceName: string;
  day: string;
  reached: number;
}

/** Lines whose counted stage is not what it was. */
export const usageChanges = (before: UsageLine[], after: UsageLine[]): UsageLine[] => {
  const old = new Map(before.map((l) => [l.id, Number(l.reached)]));
  return after.filter((l) => old.has(l.id) && old.get(l.id) !== Number(l.reached));
};
