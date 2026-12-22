import { BadRequestException, CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request } from 'express';
import { BranchDirectory } from '../../modules/branches/branch-directory.service';
import { chooseScope } from '../../modules/branches/domain/choose-scope';
import { ERROR_CODES } from '../constants/app.constants';
import { IS_PUBLIC_KEY } from '../decorators/public.decorator';
import { AuthUser } from '../types/auth.types';
import { ANY_BRANCH_KEY, BRANCH_REQUIRED_KEY, HEAD_OFFICE_ONLY_KEY, SYSTEM_SCOPE_KEY } from './branch.decorators';
import { setRequestScope } from './branch-scope';

export const BRANCH_HEADER = 'x-branch-id';

/** Runs after JwtAuthGuard: decides which branch this request may see. Until then it sees none. */
@Injectable()
export class BranchScopeGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly branches: BranchDirectory,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const targets = [context.getHandler(), context.getClass()];
    const flag = (key: string): boolean => this.reflector.getAllAndOverride<boolean>(key, targets) === true;
    if (flag(IS_PUBLIC_KEY)) {
      if (flag(SYSTEM_SCOPE_KEY)) setRequestScope({ mode: 'all', branchId: null, headOffice: true });
      return true;
    }
    const request = context.switchToHttp().getRequest<Request & { user?: AuthUser }>();
    const user = request.user;
    if (!user) return false;

    const scope = chooseScope(user.branchId, request.header(BRANCH_HEADER), await this.branches.active());
    if (flag(HEAD_OFFICE_ONLY_KEY) && !scope.headOffice) {
      throw new ForbiddenException({ code: ERROR_CODES.HEAD_OFFICE_ONLY, message: 'Shared by all branches: only the head office can change it' });
    }
    const changes = request.method !== 'GET' && request.method !== 'HEAD';
    const needsBranch = flag(BRANCH_REQUIRED_KEY) || (changes && !flag(ANY_BRANCH_KEY) && !flag(HEAD_OFFICE_ONLY_KEY));
    if (needsBranch && scope.mode !== 'branch') {
      throw new BadRequestException({ code: ERROR_CODES.BRANCH_REQUIRED, message: 'Choose a branch first' });
    }
    setRequestScope(scope);
    return true;
  }
}
