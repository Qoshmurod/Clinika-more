import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { MaxDecimals } from '../../../common/validators/decimal-places.validator';
import { MAX_REAGENT_QTY } from '../../reagents/dto/reagent.dto';

/** At most this many stages per analysis. */
export const MAX_STAGES = 10;
import { INVENTORY_STATUSES, InventoryStatus, WRITEOFF_REASONS, WRITEOFF_STATUSES, WriteoffReason, WriteoffStatus } from '../entities/reagent-control.entities';

const toNumber = ({ value }: { value: unknown }) => (value === undefined || value === null || value === '' ? value : Number(value));
const MAX_COUNTER = 9_000_000_000_000;

// ---------- analyzers ----------

export class ServiceAnalyzerItemDto {
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiPropertyOptional({ default: 1, description: 'Analyzer runs per test of this service' }) @IsOptional() @IsInt() @Min(1) @Max(100) runs?: number;
}

export class ServiceAnalyzersDto {
  @ApiProperty({ type: [ServiceAnalyzerItemDto] }) @IsArray() @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => ServiceAnalyzerItemDto) items: ServiceAnalyzerItemDto[];
}

export class AnalyzerCountDto {
  @ApiProperty({ example: '2026-12-19' }) @IsDateString() day: string;
  @ApiPropertyOptional({ description: 'Counter at the start of the day; default: the previous entry’s end' })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(0)
  @Max(MAX_COUNTER)
  readingStart?: number;
  @ApiProperty({ description: 'Counter at the end of the day' }) @Transform(toNumber) @IsInt() @Min(0) @Max(MAX_COUNTER) readingEnd: number;
  @ApiPropertyOptional({ default: 0, description: 'Control samples and calibrations' }) @IsOptional() @IsInt() @Min(0) @Max(100000) qcRuns?: number;
  @ApiPropertyOptional({ default: 0, description: 'Repeated measurements' }) @IsOptional() @IsInt() @Min(0) @Max(100000) repeatRuns?: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class CorrectAnalyzerCountDto {
  @ApiProperty() @Transform(toNumber) @IsInt() @Min(0) @Max(MAX_COUNTER) readingStart: number;
  @ApiProperty() @Transform(toNumber) @IsInt() @Min(0) @Max(MAX_COUNTER) readingEnd: number;
  @ApiProperty() @IsInt() @Min(0) @Max(100000) qcRuns: number;
  @ApiProperty() @IsInt() @Min(0) @Max(100000) repeatRuns: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
  @ApiProperty({ description: 'Why the entry is corrected (goes to the alert and the audit log)' }) @Trim() @IsString() @Length(3, 500) reason: string;
}

export class ReconciliationQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-19' }) @IsOptional() @IsDateString() dateTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() equipmentId?: string;
}

// ---------- norms ----------

export class ReagentNormItemDto {
  @ApiProperty() @IsUUID() reagentId: string;
  @ApiPropertyOptional({ description: 'Used per test, in the reagent’s unit (up to 6 decimals). Leave out for a culture medium.' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @MaxDecimals(6)
  @Min(0.000001)
  @Max(1_000_000)
  amount?: number;
  @ApiPropertyOptional({ description: 'Culture medium: liters of prepared medium per test (stock unit must be g or kg)' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @MaxDecimals(4)
  @Min(0.0001)
  @Max(1000)
  mediumLiters?: number;
  @ApiPropertyOptional({ description: 'Analysis stage this reagent is used in (1 = first). Leave out to keep the current one (new lines: 1).' })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(1)
  @Max(MAX_STAGES)
  stage?: number;
  @ApiPropertyOptional({ description: 'Culture medium: grams of dry powder per liter of prepared medium' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ allowNaN: false, allowInfinity: false })
  @MaxDecimals(3)
  @Min(0.001)
  @Max(10000)
  powderGramsPerLiter?: number;
}

export class ReagentNormsDto {
  @ApiProperty({ type: [ReagentNormItemDto] }) @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReagentNormItemDto) items: ReagentNormItemDto[];
  @ApiPropertyOptional({ type: [String], description: 'Stage names in order (bacteriology: enrichment, plating, confirmation). Leave out to keep the current stages; [] = no stages.' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(MAX_STAGES)
  @Transform(({ value }: { value: unknown }) => (Array.isArray(value) ? value.map((v) => (typeof v === 'string' ? v.trim() : v)) : value))
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  stages?: string[];
}

export class StageStopDto {
  @ApiProperty({ description: 'Last stage done: the result came out at this stage (1 = first)' }) @Transform(toNumber) @IsInt() @Min(1) @Max(MAX_STAGES) stage: number;
  @ApiPropertyOptional({ nullable: true, description: 'Required when changing an existing mark' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) reason?: string | null;
}

export class StageStopClearDto {
  @ApiProperty({ description: 'Why the mark is removed (the test then counts all stages)' }) @Trim() @IsString() @Length(3, 300) reason: string;
}

export class StageStopQueryDto {
  @ApiProperty({ example: '2026-12-22' }) @IsDateString({ strict: true }) day: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
}

export class NormImportServiceDto {
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiProperty({ enum: ['replace', 'merge'], description: 'replace: the service gets exactly these norms; merge: only adds / updates' })
  @IsIn(['replace', 'merge'])
  mode: 'replace' | 'merge';
  @ApiProperty({ type: [ReagentNormItemDto] }) @IsArray() @ArrayMaxSize(50) @ValidateNested({ each: true }) @Type(() => ReagentNormItemDto) items: ReagentNormItemDto[];
}

export class NormImportApplyDto {
  @ApiProperty({ description: 'File name from the preview (kept in the audit log)' }) @Trim() @IsString() @Length(1, 200) fileName: string;
  @ApiProperty({ description: 'sha256 of the file from the preview (kept in the audit log)' }) @IsString() @Matches(/^[0-9a-f]{64}$/) sha256: string;
  @ApiProperty({ type: [NormImportServiceDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(100) @ValidateNested({ each: true }) @Type(() => NormImportServiceDto) services: NormImportServiceDto[];
}

export class ReagentNormQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() reagentId?: string;
}

export class UsageQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Default: first day of this month' }) @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-19', description: 'Default: today' }) @IsOptional() @IsDateString() dateTo?: string;
}

// ---------- control runs (nazorat) ----------

export class ControlRunDto {
  @ApiProperty({ example: '2026-12-19' }) @IsDateString() day: string;
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiProperty({ description: 'Control / calibrator / QC runs that used this service’s reagents' }) @Transform(toNumber) @IsInt() @Min(1) @Max(10000) runs: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class CancelControlRunDto {
  @ApiProperty({ description: 'Why the entry is cancelled (audit log and security chat)' }) @Trim() @IsString() @Length(3, 500) reason: string;
}

export class ControlRunQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
}

// ---------- yearly balance ----------

export class StaffUsageQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Default: first day of this month' }) @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-22', description: 'Default: today; at most one year' }) @IsOptional() @IsDateString() dateTo?: string;
  @ApiPropertyOptional({ description: 'Only services of this department (lab)' }) @IsOptional() @IsUUID() departmentId?: string;
}

export class BalanceQueryDto {
  @ApiPropertyOptional({ example: 2026, description: 'Default: this year' }) @IsOptional() @Transform(toNumber) @IsInt() @Min(2020) @Max(2100) year?: number;
  @ApiPropertyOptional({ description: 'Only reagents of this department (lab)' }) @IsOptional() @IsUUID() departmentId?: string;
}

export class MonthlyBalanceQueryDto {
  @ApiPropertyOptional({ example: 2026, description: 'Default: this year' }) @IsOptional() @Transform(toNumber) @IsInt() @Min(2020) @Max(2100) year?: number;
  @ApiPropertyOptional({ example: 12, description: 'Default: this month' }) @IsOptional() @Transform(toNumber) @IsInt() @Min(1) @Max(12) month?: number;
  @ApiPropertyOptional({ description: 'Only reagents (and analyses) of this department (lab)' }) @IsOptional() @IsUUID() departmentId?: string;
}

// ---------- inventory ----------

export class InventoryLineDto {
  @ApiProperty() @IsUUID() reagentId: string;
  @ApiProperty({ description: 'Counted on the shelf' })
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_REAGENT_QTY)
  counted: number;
}

export class InventoryDto {
  @ApiProperty({ type: [InventoryLineDto] }) @IsArray() @ArrayMaxSize(500) @ValidateNested({ each: true }) @Type(() => InventoryLineDto) lines: InventoryLineDto[];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class InventoryQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: INVENTORY_STATUSES }) @IsOptional() @IsIn(INVENTORY_STATUSES) status?: InventoryStatus;
}

// ---------- write-offs ----------

export class WriteoffDto {
  @ApiProperty() @IsUUID() reagentId: string;
  @ApiProperty()
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0.001)
  @Max(MAX_REAGENT_QTY)
  quantity: number;
  @ApiProperty({ enum: WRITEOFF_REASONS }) @IsIn(WRITEOFF_REASONS) reason: WriteoffReason;
  @ApiPropertyOptional({ nullable: true, description: 'Required for OTHER' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'The batch written off (e.g. expired); consumed first on approval' }) @IsOptional() @EmptyToNull() @IsUUID() lotId?: string | null;
}

export class WriteoffDecisionDto {
  @ApiPropertyOptional({ nullable: true, description: 'Required to reject' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class WriteoffQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: WRITEOFF_STATUSES }) @IsOptional() @IsIn(WRITEOFF_STATUSES) status?: WriteoffStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() reagentId?: string;
}
