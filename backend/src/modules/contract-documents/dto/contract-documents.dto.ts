import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsDateString, IsIn, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min } from 'class-validator';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';

export const DOCUMENT_KINDS = ['act', 'invoice', 'reconciliation', 'register'] as const;
export type DocumentKind = (typeof DOCUMENT_KINDS)[number];

export class MonthQueryDto {
  @ApiProperty({ example: '2026-12' }) @Matches(/^\d{4}-(0[1-9]|1[0-2])$/) month: string;
}

export class DocumentQueryDto {
  @ApiPropertyOptional({ example: '2026-12', description: 'Act, invoice, register: the month (default: last month)' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/)
  month?: string;

  @ApiPropertyOptional({ example: '2026-01-01', description: 'Reconciliation: period start (default: the month)' })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Reconciliation: period end (default: the month)' })
  @IsOptional()
  @IsDateString()
  dateTo?: string;
}

export class DocumentKindParam {
  @IsIn(DOCUMENT_KINDS) kind: DocumentKind;
  /** The contract id of `:id/documents/:kind` (validated by its own pipe). */
  @IsOptional() @IsString() id?: string;
}

export class SaveRequisitesDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(20) taxId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) address?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) bankName?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(40) bankAccount?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(10) bankMfo?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(150) directorName?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(150) accountantName?: string | null;
}

export class CreateSettlementDto {
  @ApiProperty({ example: '2026-12-15' }) @IsDateString() paidOn: string;
  @ApiProperty({ example: 5000000 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(999_999_999_999) amount: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(50) documentNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
}
