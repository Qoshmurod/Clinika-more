import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { REFERRAL_FILTERS } from '../domain/referral';
import type { ReferralFilter } from '../domain/referral';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;

export class ReferralQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: REFERRAL_FILTERS, description: 'OVERDUE: sent, no answer, past the due day' }) @IsOptional() @IsIn(REFERRAL_FILTERS) state?: ReferralFilter;
}

export class ReferralSamplesQueryDto {
  @ApiPropertyOptional({ description: 'Barcode, sample type, patient or object' }) @IsOptional() @Trim() @IsString() @MaxLength(100) search?: string;
}

export class CreateReferralDto {
  @ApiProperty({ type: [String], description: 'One entry is made per sample' }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(50) @ArrayUnique() @IsUUID(undefined, { each: true }) sampleIds: string[];
  @ApiProperty() @Trim() @IsString() @Length(2, 200) destination: string;
  @ApiProperty({ type: [String], description: 'Indicators of the catalog; may be empty when `request` is given' }) @IsArray() @ArrayMaxSize(100) @ArrayUnique() @IsUUID(undefined, { each: true }) testIds: string[];
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) request?: string | null;
  @ApiProperty({ example: '2026-12-22T09:30:00Z' }) @IsDateString({ strict: true }) sentAt: string;
  @ApiProperty({ example: '2026-12-29' }) @Matches(DAY) dueOn: string;
  @ApiPropertyOptional({ nullable: true, description: 'Who took it, or the number of the letter' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) carriedBy?: string | null;
  @ApiPropertyOptional({ default: false, description: 'The test was also done here: reagents are deducted as usual' }) @IsOptional() @IsBoolean() doneHere?: boolean;
}

export class ReceiveReferralDto {
  @ApiProperty({ example: '2026-12-28T09:30:00Z' }) @IsDateString({ strict: true }) receivedAt: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) documentNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Matches(DAY) documentDate?: string | null;
  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() sampleReturned?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
}

export class CancelReferralDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) reason: string;
}

export class PostponeReferralDto {
  @ApiProperty({ example: '2026-12-31' }) @Matches(DAY) dueOn: string;
}
