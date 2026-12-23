import { ExternalSource, externalLines, overdueDays, referralState, usageChanges, UsageLine } from './referral';

const at = new Date();
const source = (over: Partial<ExternalSource>): ExternalSource => ({
  referralId: 'r1',
  referralNumber: 1,
  testId: 'a',
  testName: 'A',
  destination: 'Lab X',
  dueOn: '2026-03-10',
  receivedAt: '2026-03-09T10:00:00Z',
  documentNumber: '12',
  documentDate: '2026-03-08',
  ...over,
});

describe('samples sent to another laboratory', () => {
  it('knows its state', () => {
    expect(referralState({ receivedAt: null, cancelledAt: null })).toBe('SENT');
    expect(referralState({ receivedAt: at, cancelledAt: null })).toBe('RECEIVED');
    expect(referralState({ receivedAt: null, cancelledAt: at })).toBe('CANCELLED');
  });

  it('is overdue from the day after the due day until the answer comes', () => {
    const open = { receivedAt: null, cancelledAt: null, dueOn: '2026-03-10' };
    expect(overdueDays(open, '2026-03-10')).toBe(0);
    expect(overdueDays(open, '2026-03-13')).toBe(3);
    expect(overdueDays({ ...open, receivedAt: at }, '2026-03-13')).toBe(0);
  });

  it('prints the source once per referral, only for values that came', () => {
    const lines = externalLines(
      [source({}), source({ testId: 'b', testName: 'B' }), source({ testId: 'c', testName: 'C' }), source({ referralId: 'r2', testId: 'd', receivedAt: null }), source({ referralId: 'r3', testId: 'e', testName: 'E', destination: 'Lab Y', documentNumber: null, documentDate: null })],
      new Set(['a', 'b', 'd', 'e']),
    );
    expect(lines).toEqual([
      'Boshqa laboratoriyada bajarilgan: A, B. Laboratoriya: Lab X, hujjat № 12, 08.03.2026.',
      'Boshqa laboratoriyada bajarilgan: E. Laboratoriya: Lab Y.',
    ]);
  });
});

describe('usageChanges', () => {
  const line = (id: string, reached: number): UsageLine => ({ id, serviceId: 's', serviceName: 'S', day: '2026-03-10', reached });

  it('returns only the lines counted differently now', () => {
    expect(usageChanges([line('a', 32767), line('b', 2), line('c', 0)], [line('a', 0), line('b', 2), line('c', 0)])).toEqual([line('a', 0)]);
    expect(usageChanges([line('a', 0)], [line('a', 32767), line('new', 0)])).toEqual([line('a', 32767)]);
  });
});
