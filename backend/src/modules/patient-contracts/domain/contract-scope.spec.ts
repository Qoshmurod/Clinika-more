import { PatientContract } from '../entities/patient-contract.entity';
import { scopeAccess, scopeContract } from './contract-scope';

const contract = (): PatientContract =>
  ({
    totalAmount: 400,
    paidAmount: 200,
    items: [
      { id: 'i1', priceAtMoment: 50, quantity: 2 },
      { id: 'i2', priceAtMoment: 100, quantity: 3 },
    ],
  }) as unknown as PatientContract;
const departments = new Map([['i1', 'a'], ['i2', 'b']]);

describe('scopeAccess', () => {
  it.each([
    ['all', ['a', 'b'], ['a', 'b']],
    ['all', ['a', 'a'], ['a']],
    ['some', ['a', 'b'], ['a']],
    ['none', ['b'], ['a']],
    ['none', ['a'], []],
    ['none', [], ['a']],
  ])('%s: services of %j seen from %j', (expected, serviceDepartments, scope) => {
    expect(scopeAccess(serviceDepartments, scope)).toBe(expected);
  });

  it('no scope sees everything', () => {
    expect(scopeAccess(['a'], null)).toBe('all');
    expect(scopeAccess([], null)).toBe('all');
  });
});

describe('scopeContract', () => {
  it('keeps the lines of the scope and their share of the money', () => {
    const c = scopeContract(contract(), departments, ['a']);
    expect(c.items!.map((i) => i.id)).toEqual(['i1']);
    expect(c).toMatchObject({ totalAmount: 100, paidAmount: 50 });
  });

  it('leaves a fully visible contract unchanged', () => {
    expect(scopeContract(contract(), departments, ['a', 'b'])).toEqual(contract());
    expect(scopeContract(contract(), departments, null)).toEqual(contract());
  });

  it('hides a line whose department is unknown', () => {
    expect(scopeContract(contract(), new Map([['i1', 'a']]), ['a', 'b']).items!.map((i) => i.id)).toEqual(['i1']);
  });
});
