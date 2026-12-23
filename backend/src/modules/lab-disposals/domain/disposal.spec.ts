import { canDispose, disposalState, itemProblem } from './disposal';

describe('disposal log', () => {
  const at = new Date();

  it('waits for the second person only when the laboratory asks for one', () => {
    expect(disposalState({ needsConfirmation: false, confirmedAt: null, cancelledAt: null })).toBe('DONE');
    expect(disposalState({ needsConfirmation: true, confirmedAt: null, cancelledAt: null })).toBe('WAITING');
    expect(disposalState({ needsConfirmation: true, confirmedAt: at, cancelledAt: null })).toBe('DONE');
    expect(disposalState({ needsConfirmation: true, confirmedAt: at, cancelledAt: at })).toBe('CANCELLED');
  });

  it('takes only samples whose analysis is over', () => {
    expect((['RECEIVED', 'IN_ANALYSIS', 'READY', 'REJECTED'] as const).map(canDispose)).toEqual([false, false, true, true]);
  });

  it('checks the items', () => {
    expect(itemProblem([{ kind: 'SAMPLE' }])).toBe('sample-missing');
    expect(itemProblem([{ kind: 'CULTURE', sampleId: 'a' }])).toBe('name-missing');
    expect(itemProblem([{ kind: 'SAMPLE', sampleId: 'a' }, { kind: 'SAMPLE', sampleId: 'a' }])).toBe('repeated');
    // several cultures of one sample, next to the sample itself
    expect(itemProblem([{ kind: 'SAMPLE', sampleId: 'a' }, { kind: 'CULTURE', sampleId: 'a', name: '1' }, { kind: 'CULTURE', sampleId: 'a', name: '2' }])).toBeNull();
  });
});
