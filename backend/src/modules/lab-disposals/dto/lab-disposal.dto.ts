import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { DISPOSAL_ITEM_KINDS, DISPOSAL_STATES } from '../domain/disposal';
import type { DisposalItemKind, DisposalState } from '../domain/disposal';

export class DisposalQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: DISPOSAL_STATES }) @IsOptional() @IsIn(DISPOSAL_STATES) state?: DisposalState;
}

export class DisposalCandidatesQueryDto {
  @ApiPropertyOptional({ default: 0, description: 'Finished at least this many days ago' }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(3650) olderThanDays?: number;
  @ApiPropertyOptional({ description: 'Barcode or sample type' }) @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
}

export class DisposalItemDto {
  @ApiProperty({ enum: DISPOSAL_ITEM_KINDS }) @IsIn(DISPOSAL_ITEM_KINDS) kind: DisposalItemKind;
  @ApiPropertyOptional({ nullable: true, description: 'Required for SAMPLE; for CULTURE the sample it was grown from' }) @IsOptional() @IsUUID() sampleId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Required unless SAMPLE' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) name?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) quantity?: string | null;
}

export class CreateDisposalDto {
  @ApiProperty({ example: '2026-12-22T09:30:00Z' }) @IsDateString({ strict: true }) disposedAt: string;
  @ApiProperty({ description: "The laboratory's own words" }) @Trim() @IsString() @Length(2, 200) method: string;
  @ApiPropertyOptional({ nullable: true, description: 'Temperature, pressure, time, concentration' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) conditions?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() equipmentId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'Who did it, when not the person writing it down' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) performedBy?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
  @ApiProperty({ type: [DisposalItemDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(300) @ValidateNested({ each: true }) @Type(() => DisposalItemDto) items: DisposalItemDto[];
}

export class CancelDisposalDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) reason: string;
}
