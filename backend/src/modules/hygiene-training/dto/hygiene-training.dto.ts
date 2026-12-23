import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToArray, Trim } from '../../../common/dto/transforms';
import { LAB_REPORT_STATUSES, LabReportStatus } from '../../lab-reports/entities/lab-report.entity';

export const MAX_PARTICIPANTS = 200;
export const CERTIFICATE_STATES = ['VALID', 'EXPIRING', 'EXPIRED', 'REVOKED'] as const;
export type CertificateState = (typeof CERTIFICATE_STATES)[number];

export class SaveProgramDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 200) name: string;
  @ApiPropertyOptional({ nullable: true, description: 'Who it is for' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) audience?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsInt() @Min(1) @Max(1000) hours?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Empty = the trainer decides who passed' }) @IsOptional() @EmptyToNull() @IsInt() @Min(1) @Max(100) passPercent?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Empty = no end date' }) @IsOptional() @EmptyToNull() @IsInt() @Min(1) @Max(600) validityMonths?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Needed before certificates can be issued' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(200) certificateTitle?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(1000) certificateText?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class GroupQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: LAB_REPORT_STATUSES, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsIn(LAB_REPORT_STATUSES, { each: true })
  status?: LabReportStatus[];
}

export class ParticipantDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 200) fullName: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsDateString({ strict: true }) @Length(10, 10) birthDate?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(150) job?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() attended?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsInt() @Min(0) @Max(1000) correct?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsInt() @Min(1) @Max(1000) total?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Only used when the program has no pass mark' }) @IsOptional() @IsBoolean() passed?: boolean | null;
}

export class SaveGroupDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() contractId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: "Default: the contract's organization" }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(255) organization?: string | null;
  @ApiProperty() @Trim() @IsString() @Length(2, 150) trainerName: string;
  @ApiProperty() @IsDateString({ strict: true }) @Length(10, 10) startsOn: string;
  @ApiProperty() @IsDateString({ strict: true }) @Length(10, 10) endsOn: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(1000) note?: string | null;
  @ApiProperty({ type: [ParticipantDto], description: 'Replaces the whole list' })
  @IsArray()
  @ArrayMaxSize(MAX_PARTICIPANTS)
  @ValidateNested({ each: true })
  @Type(() => ParticipantDto)
  participants: ParticipantDto[];
}

export class CreateGroupDto extends SaveGroupDto {
  @ApiProperty() @IsUUID() programId: string;
}

export class CertificateQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: CERTIFICATE_STATES }) @IsOptional() @IsIn(CERTIFICATE_STATES) state?: CertificateState;
}
