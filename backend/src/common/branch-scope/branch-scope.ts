import { AsyncLocalStorage } from 'async_hooks';

/**
 * Which branch the running code may see. Enforced by PostgreSQL row-level security: the scope is copied to every
 * connection taken from the pool (see branch-scope.driver.ts), so raw SQL is covered too.
 *
 * - `none`   — nothing decided yet (an anonymous request): branch tables look empty. Also what code outside any scope gets;
 * - `branch` — one branch;
 * - `all`    — every branch: head office without a chosen branch, background jobs, sign-in.
 */
export interface BranchScope {
  mode: 'none' | 'branch' | 'all';
  branchId: string | null;
  /** The user belongs to the head office (may also change head office accounts). */
  headOffice: boolean;
}

export const NO_SCOPE: Readonly<BranchScope> = { mode: 'none', branchId: null, headOffice: false };
const SYSTEM_SCOPE: Readonly<BranchScope> = { mode: 'all', branchId: null, headOffice: true };

const storage = new AsyncLocalStorage<BranchScope>();

export const currentScope = (): Readonly<BranchScope> => storage.getStore() ?? NO_SCOPE;

/** The chosen branch, or null in the `all` / `none` scopes. */
export const currentBranchId = (): string | null => currentScope().branchId;

export const runInScope = <T>(scope: Readonly<BranchScope>, fn: () => T): T => storage.run({ ...scope }, fn);

/** All branches — for sign-in, background jobs and public checks by an unguessable code. Never for a user's own request. */
export const runAsSystem = <T>(fn: () => T): T => runInScope(SYSTEM_SCOPE, fn);

export const runInBranch = <T>(branchId: string, fn: () => T): T => runInScope({ mode: 'branch', branchId, headOffice: true }, fn);

/** Sets the scope of the current request once its user is known (the store is per request, see `requestScope`). */
export const setRequestScope = (scope: Readonly<BranchScope>): void => {
  const store = storage.getStore();
  // Without the middleware's store there is nothing to widen: the request stays without access.
  if (store) Object.assign(store, scope);
};

/** Express middleware: every request starts without access to any branch. */
export const requestScope = (_req: unknown, _res: unknown, next: () => void): void => runInScope(NO_SCOPE, next);
