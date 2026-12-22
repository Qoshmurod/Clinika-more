import { SetMetadata } from '@nestjs/common';

export const SYSTEM_SCOPE_KEY = 'systemScope';
export const HEAD_OFFICE_ONLY_KEY = 'headOfficeOnly';
export const BRANCH_REQUIRED_KEY = 'branchRequired';
export const ANY_BRANCH_KEY = 'anyBranch';

/** A `@Public()` route that must look in every branch: sign-in, or a check by an unguessable code. */
export const SystemScope = () => SetMetadata(SYSTEM_SCOPE_KEY, true);

/** Changes data shared by all branches (services, prices, lab tests, website …): refused to branch employees. */
export const HeadOfficeOnly = () => SetMetadata(HEAD_OFFICE_ONLY_KEY, true);

/** Makes sense for one branch only (day close, stock): the head office must choose a branch first. */
export const BranchRequired = () => SetMetadata(BRANCH_REQUIRED_KEY, true);

/**
 * Allows changes while the head office looks at all branches at once. Without it (and without `@HeadOfficeOnly()`) only
 * reading is allowed there: a new patient, payment or movement must land in a branch chosen on purpose.
 */
export const AnyBranch = () => SetMetadata(ANY_BRANCH_KEY, true);
