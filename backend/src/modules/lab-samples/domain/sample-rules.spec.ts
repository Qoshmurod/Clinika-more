import { Role } from '../../../common/constants/enums';
import { canWorkOnSample, checkTransition, formatSampleBarcode, SAMPLE_BARCODE, SampleTimes, timesAfter, turnaroundMinutes } from './sample-rules';

const blank: SampleTimes = { status: 'RECEIVED', analysisStartedAt: null, analysisStartedById: null, readyAt: null, readyById: null, rejectedAt: null, rejectReason: null };

describe('sample rules', () => {
  it('allows forward moves and undo only with SAMPLES_MANAGE', () => {
    expect(checkTransition('RECEIVED', 'IN_ANALYSIS', false)).toBe('ok');
    expect(checkTransition('IN_ANALYSIS', 'READY', false)).toBe('ok');
    expect(checkTransition('RECEIVED', 'READY', false)).toBe('ok');
    expect(checkTransition('READY', 'IN_ANALYSIS', false)).toBe('needs-manage');
    expect(checkTransition('READY', 'IN_ANALYSIS', true)).toBe('ok');
    expect(checkTransition('READY', 'RECEIVED', true)).toBe('not-allowed');
    expect(checkTransition('REJECTED', 'READY', true)).toBe('not-allowed');
    expect(checkTransition('READY', 'READY', true)).toBe('same');
  });

  it('stamps and clears times', () => {
    const t1 = new Date('2026-12-19T05:00:00Z');
    const t2 = new Date('2026-12-19T07:30:00Z');
    const analysis = timesAfter(blank, 'IN_ANALYSIS', t1, 'u1', null);
    expect(analysis.analysisStartedAt).toBe(t1);
    const ready = timesAfter(analysis, 'READY', t2, 'u2', null);
    expect(ready).toMatchObject({ status: 'READY', analysisStartedAt: t1, readyAt: t2, readyById: 'u2' });
    const back = timesAfter(ready, 'IN_ANALYSIS', t2, 'u3', null);
    expect(back).toMatchObject({ readyAt: null, analysisStartedAt: t1, analysisStartedById: 'u1' });
    const rejected = timesAfter(blank, 'REJECTED', t1, 'u1', 'Gemoliz');
    expect(rejected).toMatchObject({ rejectedAt: t1, rejectReason: 'Gemoliz' });
    expect(timesAfter(rejected, 'RECEIVED', t2, 'u1', null)).toMatchObject({ rejectedAt: null, rejectReason: null });
  });

  it('formats barcodes', () => {
    expect(formatSampleBarcode('2026-12-19', 7)).toBe('N2612190007');
    expect(formatSampleBarcode('2026-12-19', 12345)).toBe('N26121912345');
    expect(SAMPLE_BARCODE.test('N2612190007')).toBe(true);
    expect(SAMPLE_BARCODE.test('X2612190007')).toBe(false);
  });

  it('computes turnaround', () => {
    expect(turnaroundMinutes(new Date('2026-12-19T05:00:00Z'), new Date('2026-12-19T07:30:59Z'))).toBe(150);
    expect(turnaroundMinutes(new Date(), null)).toBeNull();
  });

  it('lets a doctor work only on their own visit', () => {
    const doctor = { role: Role.DOCTOR, doctorId: 'd1', isSuperAdmin: false, permissions: [] };
    expect(canWorkOnSample(doctor, { doctorId: 'd1' })).toBe(true);
    expect(canWorkOnSample(doctor, { doctorId: 'd2' })).toBe(false);
    expect(canWorkOnSample(doctor, null)).toBe(false);
    expect(canWorkOnSample({ ...doctor, role: Role.STAFF, permissions: ['SAMPLES_MANAGE'] }, null)).toBe(true);
  });
});
