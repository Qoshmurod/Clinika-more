import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, Min, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';

export const MAX_CONTRACT_AMOUNT = 999_999_999_999;

/** Text fields of `POST /organization-contracts` (multipart: every value arrives as a string). */
export class CreateOrgContractDto {
  @ApiProperty({ example: 'SH-2026/045' }) @Trim() @IsString() @Length(1, 100) contractNumber: string;
  @ApiProperty({ example: '"Artel Electronics" MChJ' }) @Trim() @IsString() @Length(1, 255) organization: string;

  @ApiPropertyOptional({ nullable: true, example: '2026-01-01', description: 'Inclusive; empty = no lower bound' })
  @IsOptional()
  @EmptyToNull()
  @IsDateString()
  startDate?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-31', description: 'Inclusive; empty = no expiry' })
  @IsOptional()
  @EmptyToNull()
  @IsDateString()
  endDate?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(2000) note?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @ToBoolean() @IsBoolean() isActive?: boolean;

  @ApiPropertyOptional({ nullable: true, example: 50000000, description: 'Contract amount (UZS); empty = no limit' })
  @IsOptional()
  @Transform(({ value }) => (value === undefined ? undefined : value === '' || value === null ? null : Number(value)))
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_CONTRACT_AMOUNT)
  amountLimit?: number | null;

  @ApiPropertyOptional({ default: 80, description: 'Alert when this percent of the amount is used' })
  @IsOptional()
  @Transform(({ value }) => (value === '' || value === null || value === undefined ? undefined : Number(value)))
  @IsInt()
  @Min(1)
  @Max(99)
  alertPercent?: number;
}

/** `PATCH /organization-contracts/:id` (JSON). */
export class UpdateOrgContractDto extends PartialType(CreateOrgContractDto) {}

export class OrgContractQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ description: 'Filter by the active flag' }) @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
}

export class OrgContractOptionsQueryDto {
  @ApiPropertyOptional({ description: 'Adds `isMember` for this patient' }) @IsOptional() @IsUUID() patientId?: string;
}

export class AddContractClientDto {
  @ApiProperty() @IsUUID() patientId: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(150) position?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) note?: string | null;
}
