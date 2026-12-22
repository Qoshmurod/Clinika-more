import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToArray, ToBoolean, Trim } from '../../../common/dto/transforms';
import { MaxDecimals } from '../../../common/validators/decimal-places.validator';
import { LAB_REPORT_STATUSES, LabReportStatus } from '../../lab-reports/entities/lab-report.entity';
import { OBJECT_KINDS, ObjectKind } from '../../sampling-acts/domain/act-rules';

const LIMIT = 1_000_000_000;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class RequirementSetQueryDto {
  @ApiPropertyOptional({ enum: OBJECT_KINDS }) @IsOptional() @IsIn(OBJECT_KINDS) kind?: ObjectKind;
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
}

export class RequirementItemDto {
  @ApiProperty() @IsUUID() testId: string;
  @ApiPropertyOptional({ nullable: true, description: 'Not less than' }) @IsOptional() @EmptyToNull() @MaxDecimals(6) @Min(-LIMIT) @Max(LIMIT) low?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Not more than' }) @IsOptional() @EmptyToNull() @MaxDecimals(6) @Min(-LIMIT) @Max(LIMIT) high?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'TEXT / OPTION tests: the expected answer' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) text?: string | null;
}

export class RequirementServiceDto {
  @ApiProperty({ description: 'A lab service; its reagent norms are written off' }) @IsUUID() serviceId: string;
  @ApiProperty({ minimum: 1, maximum: 100 }) @IsInt() @Min(1) @Max(100) quantity: number;
}

export class SaveRequirementSetDto {
  @ApiProperty({ enum: OBJECT_KINDS }) @IsIn(OBJECT_KINDS) kind: ObjectKind;
  @ApiProperty() @Trim() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) objectDocument?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) methodDocument?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiProperty({ type: [RequirementItemDto], description: 'In print order' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(100)
  @ArrayUnique((i: RequirementItemDto) => i.testId)
  @ValidateNested({ each: true })
  @Type(() => RequirementItemDto)
  items: RequirementItemDto[];
  @ApiPropertyOptional({ type: [RequirementServiceDto], description: 'Lab services done per sample; left out = unchanged' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique((s: RequirementServiceDto) => s.serviceId)
  @ValidateNested({ each: true })
  @Type(() => RequirementServiceDto)
  services?: RequirementServiceDto[];
}

export class TestProtocolQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: LAB_REPORT_STATUSES, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsIn(LAB_REPORT_STATUSES, { each: true })
  status?: LabReportStatus[];
}

export class CreateTestProtocolDto {
  @ApiProperty() @IsUUID() sampleId: string;
  @ApiProperty() @IsUUID() requirementSetId: string;
}

export class ProtocolValueDto {
  @ApiProperty() @IsUUID() testId: string;
  @ApiPropertyOptional({ nullable: true, description: 'As typed: "12,5", "<0.01"; empty = not measured' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) value?: string | null;
}

export class SaveTestProtocolDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) objectDocument?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) methodDocument?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) marking?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) conditions?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '2026-12-20' }) @IsOptional() @EmptyToNull() @Matches(DAY) @IsDateString() testedFrom?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '2026-12-22' }) @IsOptional() @EmptyToNull() @Matches(DAY) @IsDateString() testedTo?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(2000) note?: string | null;
  @ApiPropertyOptional({ type: [ProtocolValueDto], description: 'Only the indicators to change' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(100)
  @ArrayUnique((v: ProtocolValueDto) => v.testId)
  @ValidateNested({ each: true })
  @Type(() => ProtocolValueDto)
  values?: ProtocolValueDto[];
}

export class ProtocolServiceDto extends RequirementServiceDto {
  @ApiPropertyOptional({ nullable: true, description: 'Last analysis stage done; empty = all stages' }) @IsOptional() @IsInt() @Min(1) @Max(10) stage?: number | null;
}

export class SaveProtocolServicesDto {
  @ApiProperty({ type: [ProtocolServiceDto], description: 'The whole list' })
  @IsArray()
  @ArrayMaxSize(50)
  @ArrayUnique((s: ProtocolServiceDto) => s.serviceId)
  @ValidateNested({ each: true })
  @Type(() => ProtocolServiceDto)
  services: ProtocolServiceDto[];
  @ApiPropertyOptional({ nullable: true, description: 'Required when a changed line was already written off' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @Length(3, 300) reason?: string | null;
}
