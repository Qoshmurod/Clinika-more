import { answerFor, checkRules, readRun, RunRules, WellReading, wellIndex } from './run-rules';

// Made-up numbers: they check the arithmetic, they are not limits of any kit.
const elisa: RunRules = {
  method: 'ELISA',
  controls: [
    { code: 'K-', name: 'Manfiy nazorat', wells: 2, detected: null, min: null, max: 0.2 },
    { code: 'K+', name: 'Musbat nazorat', wells: 1, detected: null, min: 0.8, max: null },
  ],
  cutoffControl: 'K-', cutoffFactor: 1, cutoffConstant: 0.3, positiveWhen: 'ABOVE', greyFrom: null, greyTo: null,
  ctPositive: null, ctGrey: null, internalControlMax: null, positiveAnswer: 'Musbat', negativeAnswer: 'Manfiy', greyAnswer: null,
};
const pcr: RunRules = {
  ...elisa, method: 'PCR', cutoffControl: null, cutoffFactor: null, cutoffConstant: null, ctPositive: 35, ctGrey: 38, internalControlMax: 33,
  controls: [
    { code: 'NTC', name: 'Manfiy', wells: 1, detected: false, min: null, max: null },
    { code: 'PC', name: 'Musbat', wells: 1, detected: true, min: null, max: 30 },
  ],
};
const well = (position: string, value: number | null, extra: Partial<WellReading> = {}): WellReading => ({ position, kind: 'SAMPLE', controlCode: null, value, noSignal: value === null, internalControl: null, ...extra });
const control = (position: string, controlCode: string, value: number | null) => well(position, value, { kind: 'CONTROL', controlCode });
const plate = [control('A1', 'K-', 0.08), control('B1', 'K-', 0.12), control('C1', 'K+', 1.5)];
const outcomes = (rules: RunRules, wells: WellReading[]) => [...readRun(rules, wells).wells.values()].map((w) => w.outcome).filter(Boolean);

describe('run rules', () => {
  it('orders wells column by column', () => {
    expect(['A1', 'H1', 'A2', 'H12'].map(wellIndex)).toEqual([0, 7, 8, 95]);
  });

  it('works out the ELISA cut-off from the control mean', () => {
    const r = readRun(elisa, [...plate, well('D1', 0.4), well('E1', 0.39), well('F1', 1.2)]);
    expect(r).toMatchObject({ cutoff: 0.4, problems: [], unread: [] });
    expect(r.wells.get('F1')).toEqual({ ratio: 3, outcome: 'POSITIVE' });
    expect(r.wells.get('D1')!.outcome).toBe('POSITIVE');
    expect(r.wells.get('E1')!.outcome).toBe('NEGATIVE');
  });

  it('knows the grey zone and competitive kits', () => {
    const samples = [well('D1', 0.5), well('E1', 0.4), well('F1', 0.3)];
    const grey = { ...elisa, greyFrom: 0.9, greyTo: 1.1 };
    expect(outcomes(grey, [...plate, ...samples])).toEqual(['POSITIVE', 'GREY', 'NEGATIVE']);
    expect(outcomes({ ...grey, positiveWhen: 'BELOW' }, [...plate, ...samples])).toEqual(['NEGATIVE', 'GREY', 'POSITIVE']);
  });

  it('gives no outcome when a control fails, is missing or is not read', () => {
    const failed = readRun(elisa, [plate[0], control('B1', 'K-', 0.25), plate[2], well('D1', 1)]);
    expect(failed.problems).toEqual([{ code: 'CONTROL_OUT', control: 'K-', position: 'B1' }]);
    expect(failed.wells.get('D1')!.outcome).toBeNull();
    expect(readRun(elisa, [plate[0], plate[2]]).problems[0].code).toBe('CONTROL_MISSING');
    const open = readRun(elisa, [plate[0], plate[1], control('C1', 'K+', null), well('D1', 1)]);
    expect(open).toMatchObject({ unread: ['C1'], problems: [] });
    expect(open.wells.get('D1')!.outcome).toBeNull();
  });

  it('refuses a cut-off that is not above zero', () => {
    expect(readRun({ ...elisa, cutoffConstant: -1 }, plate).problems[0].code).toBe('CUTOFF');
  });

  it('reads Ct values with the internal control', () => {
    const controls = [control('A1', 'NTC', null), control('B1', 'PC', 25)];
    expect(outcomes(pcr, [...controls, well('C1', 35), well('D1', 36), well('E1', null, { internalControl: 30 }), well('F1', null), well('G1', 39, { internalControl: 34 })])).toEqual(['POSITIVE', 'GREY', 'NEGATIVE', 'INVALID', 'INVALID']);
    expect(readRun(pcr, [control('A1', 'NTC', 31), controls[1]]).problems).toHaveLength(1);
    expect(readRun(pcr, [controls[0], control('B1', 'PC', null)]).problems).toHaveLength(1);
  });

  it('picks the answer', () => {
    expect([answerFor(elisa, 'POSITIVE'), answerFor(elisa, 'NEGATIVE'), answerFor(elisa, 'GREY'), answerFor(elisa, 'INVALID')]).toEqual(['Musbat', 'Manfiy', null, null]);
  });

  it('checks the setup', () => {
    expect(checkRules(elisa)).toBeNull();
    expect(checkRules(pcr)).toBeNull();
    const wrong: RunRules[] = [
      { ...elisa, cutoffControl: 'X' },
      { ...elisa, cutoffControl: null, cutoffConstant: null },
      { ...elisa, greyFrom: 0.9 },
      { ...elisa, controls: [elisa.controls[0], { ...elisa.controls[1], code: 'k-' }] },
      { ...pcr, ctPositive: null },
      { ...pcr, ctGrey: 30 },
      { ...pcr, controls: elisa.controls },
    ];
    for (const r of wrong) expect(checkRules(r)).not.toBeNull();
  });
});
