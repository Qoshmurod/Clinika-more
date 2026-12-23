import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToArray, Trim } from '../../../common/dto/transforms';
import { PLATE_WELLS, RUN_METHODS, RunMethod, WELL_POSITION } from '../domain/run-rules';
import { RUN_STATUSES, RunStatus } from '../entities/lab-run.entities';

/** Optical densities may be slightly below zero after the blank is subtracted. */
const MIN_VALUE = -100;
const MAX_VALUE = 100_000;

export class ControlRuleDto {
  @ApiProperty({ example: 'K-' }) @Trim() @IsString() @Length(1, 20) code: string;
  @ApiProperty() @Trim() @IsString() @Length(1, 100) name: string;
  @ApiProperty({ description: 'Wells needed at least' }) @IsInt() @Min(1) @Max(12) wells: number;
  @ApiPropertyOptional({ nullable: true, description: 'PCR: has the target to be detected' }) @IsOptional() @IsBoolean() detected?: boolean | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(MIN_VALUE) @Max(MAX_VALUE) min?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(MIN_VALUE) @Max(MAX_VALUE) max?: number | null;
}

export class SaveAssayDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 200) name: string;
  @ApiProperty({ description: 'An indicator answered in words' }) @IsUUID() testId: string;
  @ApiPropertyOptional({ nullable: true, description: 'The kit in the warehouse' }) @IsOptional() @EmptyToNull() @IsUUID() reagentId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'The kit instruction the numbers come from' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) instruction?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;

  @ApiProperty({ enum: RUN_METHODS }) @IsIn(RUN_METHODS) method: RunMethod;
  @ApiProperty({ type: [ControlRuleDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(10) @ValidateNested({ each: true }) @Type(() => ControlRuleDto) controls: ControlRuleDto[];
  @ApiPropertyOptional({ nullable: true, description: 'ELISA: cut-off = factor × mean of this control + constant' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(20) cutoffControl?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(MIN_VALUE) @Max(MAX_VALUE) cutoffFactor?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(MIN_VALUE) @Max(MAX_VALUE) cutoffConstant?: number | null;
  @ApiPropertyOptional({ enum: ['ABOVE', 'BELOW'], default: 'ABOVE' }) @IsOptional() @IsIn(['ABOVE', 'BELOW']) positiveWhen?: 'ABOVE' | 'BELOW';
  @ApiPropertyOptional({ nullable: true, description: 'Grey zone, density / cut-off' }) @IsOptional() @IsNumber() @Min(0) @Max(100) greyFrom?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsNumber() @Min(0) @Max(100) greyTo?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'PCR: positive up to this Ct' }) @IsOptional() @IsNumber() @Min(0) @Max(100) ctPositive?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'PCR: grey zone up to this Ct' }) @IsOptional() @IsNumber() @Min(0) @Max(100) ctGrey?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'PCR: a negative needs an internal control Ct up to this one' }) @IsOptional() @IsNumber() @Min(0) @Max(100) internalControlMax?: number | null;
  @ApiProperty() @Trim() @IsString() @Length(1, 100) positiveAnswer: string;
  @ApiProperty() @Trim() @IsString() @Length(1, 100) negativeAnswer: string;
  @ApiPropertyOptional({ nullable: true, description: 'Empty: a grey result is repeated and never goes to a report' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(100) greyAnswer?: string | null;
}

export class RunWellDto {
  @ApiProperty({ example: 'A1' }) @Matches(WELL_POSITION) position: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsString() @MaxLength(20) controlCode?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsUUID() sampleId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Optical density or Ct' }) @IsOptional() @IsNumber() @Min(MIN_VALUE) @Max(MAX_VALUE) value?: number | null;
  @ApiPropertyOptional({ default: false, description: 'PCR: read, no signal' }) @IsOptional() @IsBoolean() noSignal?: boolean;
  @ApiPropertyOptional({ nullable: true, description: 'PCR: Ct of the internal control' }) @IsOptional() @IsNumber() @Min(0) @Max(MAX_VALUE) internalControl?: number | null;
}

export class SaveRunDto {
  @ApiProperty() @IsDateString({ strict: true }) @Length(10, 10) day: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(60) kitLot?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString({ strict: true }) @Length(10, 10) kitExpiresOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() equipmentId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
  @ApiProperty({ type: [RunWellDto], description: 'Replaces the whole plate' }) @IsArray() @ArrayMaxSize(PLATE_WELLS) @ValidateNested({ each: true }) @Type(() => RunWellDto) wells: RunWellDto[];
}

export class CreateRunDto extends SaveRunDto {
  @ApiProperty() @IsUUID() assayId: string;
}

export class RunQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: RUN_STATUSES, isArray: true, description: 'Comma separated' }) @IsOptional() @ToArray() @IsIn(RUN_STATUSES, { each: true }) status?: RunStatus[];
  @ApiPropertyOptional() @IsOptional() @IsUUID() assayId?: string;
}

export class RunSamplesQueryDto {
  @ApiProperty() @IsUUID() assayId: string;
  @ApiPropertyOptional({ description: 'Find this one sample, whatever it was ordered for' }) @IsOptional() @Trim() @IsString() @Length(1, 20) barcode?: string;
}
