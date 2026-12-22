import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToArray, Trim } from '../../../common/dto/transforms';
import { SAMPLE_STATUSES, SampleStatus } from '../domain/sample-rules';

export const SAMPLE_SOURCES = ['PATIENT', 'ACT'] as const;
export type SampleSource = (typeof SAMPLE_SOURCES)[number];
export const MAX_SAMPLES_PER_CREATE = 10;
export const MAX_LABELS_PER_PRINT = 50;

export class LabSampleQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: SAMPLE_STATUSES, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsIn(SAMPLE_STATUSES, { each: true })
  status?: SampleStatus[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() queueTicketId?: string;
  @ApiPropertyOptional({ enum: SAMPLE_SOURCES, description: 'PATIENT: from a person; ACT: from a site' }) @IsOptional() @IsIn(SAMPLE_SOURCES) source?: SampleSource;
}

export class LabSampleSummaryQueryDto {
  @ApiPropertyOptional({ example: '2026-12-01', description: 'Inclusive, clinic timezone (default: today)' })
  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @ApiPropertyOptional({ example: '2026-12-31', description: 'Inclusive, clinic timezone (default: dateFrom)' })
  @IsOptional()
  @IsDateString()
  dateTo?: string;
}

export class CreateLabSampleDto {
  @ApiProperty() @IsUUID() patientId: string;

  @ApiPropertyOptional({ nullable: true, description: 'The visit (queue ticket); required for a doctor without SAMPLES_MANAGE' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  queueTicketId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'A REJECTED sample of the same patient that this one replaces (rejection log)' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  replacesSampleId?: string | null;

  @ApiProperty({ example: 'Qon' }) @Trim() @IsString() @Length(1, 100) sampleType: string;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;

  @ApiPropertyOptional({ default: 1, maximum: MAX_SAMPLES_PER_CREATE, description: 'Several tubes of the same kind, each with its own barcode' })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(MAX_SAMPLES_PER_CREATE)
  count?: number;
}

export class ChangeSampleStatusDto {
  @ApiProperty({ enum: SAMPLE_STATUSES }) @IsIn(SAMPLE_STATUSES) status: SampleStatus;

  @ApiPropertyOptional({ description: 'Required for REJECTED' })
  @IsOptional()
  @EmptyToNull()
  @Trim()
  @IsString()
  @Length(2, 500)
  reason?: string | null;
}

export class SampleLabelsQueryDto {
  @ApiProperty({ description: 'Comma separated sample ids' })
  @ToArray()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_LABELS_PER_PRINT)
  @IsUUID('all', { each: true })
  ids: string[];

  @ApiPropertyOptional({ enum: ['58x40', '40x30'], default: '58x40', description: 'Label size in millimetres' })
  @IsOptional()
  @IsIn(['58x40', '40x30'])
  size?: '58x40' | '40x30';
}
