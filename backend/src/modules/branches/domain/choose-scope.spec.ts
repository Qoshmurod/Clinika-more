import { chooseScope } from './choose-scope';

const A = { id: 'a' };
const B = { id: 'b' };
const codeOf = (fn: () => unknown): string | undefined => {
  try {
    fn();
  } catch (e) {
    return (e as { getResponse(): { code?: string } }).getResponse().code;
  }
  return undefined;
};

describe('chooseScope', () => {
  it('keeps a branch employee in their own branch', () => {
    expect(chooseScope('a', undefined, [A, B])).toEqual({ mode: 'branch', branchId: 'a', headOffice: false });
    expect(chooseScope('a', 'a', [A, B])).toMatchObject({ branchId: 'a', headOffice: false });
  });

  it('refuses a branch employee any other branch, "all" included', () => {
    expect(codeOf(() => chooseScope('a', 'b', [A, B]))).toBe('BRANCH_FORBIDDEN');
    expect(codeOf(() => chooseScope('a', 'all', [A, B]))).toBe('BRANCH_FORBIDDEN');
  });

  it('refuses employees of a closed branch', () => {
    expect(codeOf(() => chooseScope('a', undefined, [B]))).toBe('BRANCH_INACTIVE');
  });

  it('gives the head office the requested branch, or all', () => {
    expect(chooseScope(null, 'b', [A, B])).toEqual({ mode: 'branch', branchId: 'b', headOffice: true });
    expect(chooseScope(null, undefined, [A, B])).toEqual({ mode: 'all', branchId: null, headOffice: true });
    expect(chooseScope(null, 'all', [A, B])).toMatchObject({ mode: 'all' });
    expect(codeOf(() => chooseScope(null, 'nope', [A, B]))).toBe('BRANCH_UNKNOWN');
  });

  it('chooses the only branch by itself', () => {
    expect(chooseScope(null, undefined, [A])).toEqual({ mode: 'branch', branchId: 'a', headOffice: true });
  });
});
