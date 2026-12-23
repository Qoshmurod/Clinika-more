import type { SampleStatus } from '../../lab-samples/domain/sample-rules';

/** SAMPLE = a registered sample as a whole; CULTURE = grown from a sample or a control strain; OTHER = used media, leftovers. */
export const DISPOSAL_ITEM_KINDS = ['SAMPLE', 'CULTURE', 'OTHER'] as const;
export type DisposalItemKind = (typeof DISPOSAL_ITEM_KINDS)[number];

export const DISPOSAL_STATES = ['WAITING', 'DONE', 'CANCELLED'] as const;
export type DisposalState = (typeof DISPOSAL_STATES)[number];

export const disposalState = (d: { needsConfirmation: boolean; confirmedAt: Date | null; cancelledAt: Date | null }): DisposalState => {
  if (d.cancelledAt) return 'CANCELLED';
  return d.needsConfirmation && !d.confirmedAt ? 'WAITING' : 'DONE';
};

/** Work on the sample has to be over. */
export const canDispose = (status: SampleStatus): boolean => status === 'READY' || status === 'REJECTED';

export type ItemProblem = 'sample-missing' | 'name-missing' | 'repeated';

/** A sample needs its id and is listed once; anything else needs a name. */
export const itemProblem = (items: { kind: DisposalItemKind; sampleId?: string | null; name?: string | null }[]): ItemProblem | null => {
  const samples = items.filter((i) => i.kind === 'SAMPLE');
  if (samples.some((i) => !i.sampleId)) return 'sample-missing';
  if (items.some((i) => i.kind !== 'SAMPLE' && !i.name)) return 'name-missing';
  return new Set(samples.map((i) => i.sampleId)).size === samples.length ? null : 'repeated';
};
