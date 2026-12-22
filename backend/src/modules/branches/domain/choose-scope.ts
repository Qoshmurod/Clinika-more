import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { BranchScope } from '../../../common/branch-scope/branch-scope';
import { ERROR_CODES } from '../../../common/constants/app.constants';

export const ALL_BRANCHES = 'all';

/**
 * The scope of a user's request.
 * A branch employee always gets their own branch; asking for another one is refused, never silently ignored.
 * The head office (`userBranchId` null) gets the requested branch, or all of them. With a single branch in the network
 * it is chosen by itself, so a clinic without branches works as before.
 */
export const chooseScope = (userBranchId: string | null, requested: string | undefined, active: readonly { id: string }[]): BranchScope => {
  const exists = (id: string): boolean => active.some((b) => b.id === id);
  if (userBranchId) {
    if (!exists(userBranchId)) throw new ForbiddenException({ code: ERROR_CODES.BRANCH_INACTIVE, message: 'Your branch is closed. Contact the head office.' });
    if (requested && requested !== userBranchId) {
      throw new ForbiddenException({ code: ERROR_CODES.BRANCH_FORBIDDEN, message: 'You have no access to this branch' });
    }
    return { mode: 'branch', branchId: userBranchId, headOffice: false };
  }
  if (requested && requested !== ALL_BRANCHES) {
    if (!exists(requested)) throw new BadRequestException({ code: ERROR_CODES.BRANCH_UNKNOWN, message: 'Unknown or closed branch' });
    return { mode: 'branch', branchId: requested, headOffice: true };
  }
  if (active.length === 1) return { mode: 'branch', branchId: active[0].id, headOffice: true };
  return { mode: 'all', branchId: null, headOffice: true };
};
