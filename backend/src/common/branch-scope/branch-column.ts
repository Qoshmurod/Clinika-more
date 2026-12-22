import { applyDecorators } from '@nestjs/common';
import { Column } from 'typeorm';

/**
 * `branch_id` of a branch table. Never set it from a request: the database fills it from the scope or from the parent
 * row, and refuses a value outside the scope.
 */
export const BranchColumn = () => applyDecorators(Column({ type: 'uuid', update: false, default: () => 'app_default_branch()' }));
