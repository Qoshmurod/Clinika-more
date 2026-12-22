import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';
import { EQUIPMENT_EVENT_TYPES, EquipmentEventType } from '../entities/equipment-event.entity';
import { EQUIPMENT_STATUSES, EquipmentStatus } from '../entities/equipment.entity';

const optText = (max: number) => [IsOptional(), EmptyToNull(), Trim(), IsString(), MaxLength(max)];
const apply = (...decorators: PropertyDecorator[]): PropertyDecorator => (target, key) => decorators.forEach((d) => d(target, key));

export class EquipmentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: EQUIPMENT_STATUSES }) @IsOptional() @IsIn(EQUIPMENT_STATUSES) status?: EquipmentStatus;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ enum: ['soon', 'overdue', 'any'], description: 'Verification or service due soon / overdue' })
  @IsOptional()
  @IsIn(['soon', 'overdue', 'any'])
  due?: 'soon' | 'overdue' | 'any';
}

export class CreateEquipmentDto {
  @ApiProperty({ example: 'Biokimyoviy analizator' }) @Trim() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(200)) model?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(200)) manufacturer?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(100)) serialNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(100)) inventoryNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() departmentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(200)) location?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString() commissionedOn?: string | null;
  @ApiPropertyOptional({ enum: EQUIPMENT_STATUSES }) @IsOptional() @IsIn(EQUIPMENT_STATUSES) status?: EquipmentStatus;
  @ApiPropertyOptional({ nullable: true, description: 'Months; empty = not subject to verification' })
  @IsOptional()
  @EmptyToNull()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(120)
  verificationIntervalMonths?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Last verification day (sets the next due date)' }) @IsOptional() @EmptyToNull() @IsDateString() lastVerifiedOn?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Overrides last verification + interval' }) @IsOptional() @EmptyToNull() @IsDateString() nextVerificationOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsInt() @Min(1) @Max(120) serviceIntervalMonths?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString() lastServicedOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString() nextServiceOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(1000)) note?: string | null;
}

export class UpdateEquipmentDto extends PartialType(CreateEquipmentDto) {}

export class CreateEquipmentEventDto {
  @ApiProperty({ enum: EQUIPMENT_EVENT_TYPES }) @IsIn(EQUIPMENT_EVENT_TYPES) type: EquipmentEventType;
  @ApiProperty({ example: '2026-12-10' }) @IsDateString() doneOn: string;
  @ApiPropertyOptional({ nullable: true, description: 'Verification: certificate valid until' }) @IsOptional() @EmptyToNull() @IsDateString() validUntil?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(100)) documentNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(200)) performedBy?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(999_999_999_999) cost?: number | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(1000)) note?: string | null;
}

export class QcMaterialQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() equipmentId?: string;
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
}

export class CreateQcMaterialDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() equipmentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() testId?: string | null;
  @ApiProperty({ example: 'Glyukoza' }) @Trim() @IsString() @Length(1, 200) analyte: string;
  @ApiProperty({ example: '1-daraja' }) @Trim() @IsString() @Length(1, 50) level: string;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(100)) lotNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString() expiresOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(30)) unit?: string | null;
  @ApiProperty({ example: 5.5 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-1_000_000_000) @Max(1_000_000_000) targetMean: number;
  @ApiProperty({ example: 0.2 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(1_000_000_000) targetSd: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class UpdateQcMaterialDto extends PartialType(CreateQcMaterialDto) {}

export class CreateQcResultDto {
  @ApiProperty({ example: 5.62 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-1_000_000_000) @Max(1_000_000_000) value: number;
  @ApiPropertyOptional({ description: 'Default: now' }) @IsOptional() @IsDateString() measuredAt?: string;
  @ApiPropertyOptional({ nullable: true }) @apply(...optText(500)) note?: string | null;
}

export class QcCorrectiveActionDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) correctiveAction: string;
}

export class QcResultsQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01' }) @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional({ example: '2026-12-31' }) @IsOptional() @IsDateString() dateTo?: string;
}
