import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsOptional, IsUUID, Matches } from 'class-validator';
import { QueueStatus, ReportPeriod } from '../../../common/constants/enums';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { ToArray } from '../../../common/dto/transforms';

export class RevenueQueryDto {
  @ApiPropertyOptional({ enum: ReportPeriod, default: ReportPeriod.DAILY })
  @IsOptional()
  @IsEnum(ReportPeriod)
  period: ReportPeriod = ReportPeriod.DAILY;

  @ApiPropertyOptional() @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dateTo?: string;
}

export class StatsQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsDateString() dateFrom?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() dateTo?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
}

export class QueueReportQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;

  @ApiPropertyOptional({ enum: QueueStatus, isArray: true })
  @IsOptional()
  @ToArray()
  @IsEnum(QueueStatus, { each: true })
  status?: QueueStatus[];
}

export class MonthCompareQueryDto {
  @ApiPropertyOptional({ example: '2026-11', description: 'YYYY-MM; the current month when omitted' })
  @IsOptional()
  @Matches(/^\d{4}-(0[1-9]|1[0-2])$/, { message: 'month must be YYYY-MM' })
  month?: string;
}
