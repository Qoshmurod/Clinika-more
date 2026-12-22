import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { PERMISSION_CODES, PermissionCode } from '../../../common/permissions/permissions.catalog';

export class GrantDto {
  @ApiProperty({ enum: PERMISSION_CODES }) @IsIn(PERMISSION_CODES) permission: PermissionCode;
  @ApiProperty({ description: 'true → grant, false → revoke the direct grant (a role permission stays)' }) @IsBoolean() enabled: boolean;
  @ApiPropertyOptional({ description: 'May pass this code on — super admin only; omitted → unchanged' }) @IsOptional() @IsBoolean() canGrant?: boolean;
}

export class SetRoleDto {
  @ApiProperty({ nullable: true, format: 'uuid', description: 'Role to assign; null → no role' })
  @ValidateIf((o: SetRoleDto) => o.roleId !== null)
  @IsUUID()
  roleId: string | null;
}

export class PermissionUsersQueryDto extends PaginationQueryDto {}
