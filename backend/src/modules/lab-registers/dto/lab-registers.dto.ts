import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { CRITICAL_STATES, CriticalState } from '../domain/critical';
import { FINDING_STATES, FindingState } from '../domain/findings';
import { JOURNAL_COLUMN_KEYS, JOURNAL_SOURCES, JournalColumnKey, JournalSource } from '../domain/journal-columns';

export class FindingQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: FINDING_STATES }) @IsOptional() @IsIn(FINDING_STATES) state?: FindingState;
}

export class NotificationDto {
  @ApiProperty({ description: 'Who was told, as the laboratory writes it' }) @Trim() @IsString() @Length(2, 200) recipient: string;
  @ApiPropertyOptional({ nullable: true, description: 'How: phone, letter...' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) channel?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Number of the notice or of its registration' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) reference?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
  @ApiProperty({ example: '2026-12-22T09:30:00Z' }) @IsDateString({ strict: true }) notifiedAt: string;
}

export class CriticalQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: CRITICAL_STATES }) @IsOptional() @IsIn(CRITICAL_STATES) state?: CriticalState;
}

export class InformedDto {
  @ApiProperty({ description: 'Who was told, as the laboratory writes it' }) @Trim() @IsString() @Length(2, 200) recipient: string;
  @ApiPropertyOptional({ nullable: true, description: 'How: phone, in person...' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) channel?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
  @ApiProperty({ example: '2026-12-22T09:30:00Z' }) @IsDateString({ strict: true }) notifiedAt: string;
}

export class AcknowledgeDto {
  @ApiPropertyOptional({ nullable: true, description: 'What was done' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
}

export class JournalColumnDto {
  @ApiProperty({ enum: JOURNAL_COLUMN_KEYS }) @IsIn(JOURNAL_COLUMN_KEYS) key: JournalColumnKey;
  @ApiProperty() @Trim() @IsString() @Length(1, 200) title: string;
}

export class SaveJournalDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 200) name: string;
  @ApiProperty({ enum: JOURNAL_SOURCES }) @IsIn(JOURNAL_SOURCES) source: JournalSource;
  @ApiProperty({ type: [String], description: 'Only samples for these services; empty = all' }) @IsArray() @ArrayMaxSize(200) @ArrayUnique() @IsUUID('all', { each: true }) serviceIds: string[];
  @ApiProperty({ type: [JournalColumnDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(30) @ValidateNested({ each: true }) @Type(() => JournalColumnDto) columns: JournalColumnDto[];
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class StatisticsQueryDto {
  @ApiPropertyOptional({ description: 'Default: this year' }) @IsOptional() @Type(() => Number) @IsInt() @Min(2000) @Max(2100) year?: number;
}
