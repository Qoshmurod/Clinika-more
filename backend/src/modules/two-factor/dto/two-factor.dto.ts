import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayUnique, IsArray, IsIn, IsOptional, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Role } from '../../../common/constants/enums';

export const POLICY_ACCOUNT_TYPES = [Role.SUPER_ADMIN, Role.STAFF, Role.DOCTOR] as const;
export type PolicyAccountType = (typeof POLICY_ACCOUNT_TYPES)[number];

export class TwoFactorStartDto {
  @ApiProperty({ description: 'Current password of the account' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  @ApiPropertyOptional({ description: 'Code of the connected app or a recovery code; needed when an app is already connected' })
  @IsOptional()
  @IsString()
  @MaxLength(30)
  code?: string;
}

export class TwoFactorConfirmDto {
  @ApiProperty({ description: 'Current password of the account' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password: string;

  @ApiProperty({ description: 'Code of the app or a recovery code' })
  @IsString()
  @MaxLength(30)
  code: string;
}

export class TwoFactorEnableDto {
  @ApiProperty({ example: '123456', description: 'First code of the newly added app' })
  @IsString()
  @MaxLength(30)
  code: string;
}

export class TwoFactorPolicyDto {
  @ApiProperty({ enum: POLICY_ACCOUNT_TYPES, isArray: true, description: 'Account types that must use an authenticator app' })
  @IsArray()
  @ArrayUnique()
  @IsIn(POLICY_ACCOUNT_TYPES, { each: true })
  accountTypes: PolicyAccountType[];

  @ApiProperty({ type: [String], description: 'Permission roles that must use an authenticator app' })
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(200)
  @IsUUID(undefined, { each: true })
  roleIds: string[];
}
