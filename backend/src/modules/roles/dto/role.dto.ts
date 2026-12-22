import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { PERMISSION_CODES, PermissionCode } from '../../../common/permissions/permissions.catalog';

export class CreateRoleDto {
  @ApiProperty({ example: 'Kassir' }) @Trim() @IsString() @Length(1, 80) name: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) description?: string | null;

  @ApiProperty({ enum: PERMISSION_CODES, isArray: true, description: 'Codes from GET /permissions/catalog' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PERMISSION_CODES.length)
  @IsIn(PERMISSION_CODES, { each: true })
  permissions: PermissionCode[];

  @ApiPropertyOptional({
    enum: PERMISSION_CODES,
    isArray: true,
    description: 'Codes of `permissions` every holder of the role may grant to others; omitted → kept (within `permissions`)',
  })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(PERMISSION_CODES.length)
  @IsIn(PERMISSION_CODES, { each: true })
  grantable?: PermissionCode[];

  @ApiPropertyOptional({ type: [String], description: 'Departments whose payments holders of the role see (without PAYMENTS_VIEW_ALL)' })
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(500)
  @IsUUID('all', { each: true })
  departmentIds?: string[];
}

/** `permissions` / `grantable`, when given, replace the whole set. */
export class UpdateRoleDto extends PartialType(CreateRoleDto) {}
