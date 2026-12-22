import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsIn, IsOptional, IsString, IsUUID, Length, MaxLength, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToArray, Trim } from '../../../common/dto/transforms';
import { LAB_REPORT_STATUSES, LabReportStatus } from '../entities/lab-report.entity';

export class LabReportQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: LAB_REPORT_STATUSES, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsIn(LAB_REPORT_STATUSES, { each: true })
  status?: LabReportStatus[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
}

export class CreateLabReportDto {
  @ApiProperty() @IsUUID() patientId: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() queueTicketId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: "Default: the visit's service names" }) @IsOptional() @EmptyToNull() @Trim() @IsString() @Length(1, 200) title?: string | null;
  @ApiPropertyOptional({ type: [String], description: "Default: the tests of the visit's services" })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  testIds?: string[];
}

export class ReportValueDto {
  @ApiProperty() @IsUUID() testId: string;
  @ApiPropertyOptional({ nullable: true, description: 'As typed; empty = not measured' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(200) value?: string | null;
}

export class SaveLabReportDto {
  @ApiPropertyOptional() @IsOptional() @Trim() @IsString() @Length(1, 200) title?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(2000) conclusion?: string | null;
  @ApiPropertyOptional({ type: [ReportValueDto], description: 'Replaces the whole value list (catalog order is kept)' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => ReportValueDto)
  values?: ReportValueDto[];
}

export class ReasonDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) reason: string;
}
