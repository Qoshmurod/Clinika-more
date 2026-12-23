import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { PHONE_PATTERN } from '../../users/dto/user.dto';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToArray, Trim } from '../../../common/dto/transforms';
import { APPOINTMENT_STATUSES, AppointmentStatus } from '../entities/appointment.entity';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class AppointmentQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional({ enum: APPOINTMENT_STATUSES, isArray: true }) @IsOptional() @ToArray() @IsIn(APPOINTMENT_STATUSES, { each: true }) status?: AppointmentStatus[];
}

export class SlotQueryDto {
  @ApiProperty() @IsUUID() doctorId: string;
  @ApiProperty({ example: '2026-12-25' }) @Matches(DAY) @IsDateString() date: string;
  @ApiPropertyOptional({ description: 'The service sets the visit length' }) @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional({ description: 'Appointment being moved: its own time counts as free' }) @IsOptional() @IsUUID() exceptId?: string;
}

export class CreateAppointmentDto {
  @ApiProperty() @IsUUID() doctorId: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() serviceId?: string | null;
  @ApiProperty({ description: 'Start of a free slot (GET /appointments/slots)' }) @IsDateString() startsAt: string;

  @ApiPropertyOptional({ nullable: true, description: 'Registered patient, or give contactName and contactPhone' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  patientId?: string | null;

  @ApiPropertyOptional() @ValidateIf((o: CreateAppointmentDto) => !o.patientId) @Trim() @IsString() @Length(2, 200) contactName?: string;
  /** Always needed when the patient has no number in the card. */
  @ApiPropertyOptional() @ValidateIf((o: CreateAppointmentDto) => !o.patientId || !!o.contactPhone) @Trim() @Matches(PHONE_PATTERN, { message: 'contactPhone must be a valid phone number' }) contactPhone?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class MoveAppointmentDto {
  @ApiProperty() @IsUUID() doctorId: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() serviceId?: string | null;
  @ApiProperty() @IsDateString() startsAt: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class CancelAppointmentDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) reason?: string | null;
}

export class BookingSettingsDto {
  @ApiProperty() @IsBoolean() enabled: boolean;
  @ApiProperty() @IsBoolean() online: boolean;
  @ApiProperty({ minimum: 5, maximum: 240 }) @Type(() => Number) @IsInt() @Min(5) @Max(240) slotMinutes: number;
  @ApiPropertyOptional({ nullable: true, example: '13:00' }) @IsOptional() @EmptyToNull() @Matches(TIME) breakStart?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '14:00' }) @IsOptional() @EmptyToNull() @Matches(TIME) breakEnd?: string | null;
  @ApiProperty({ minimum: 1, maximum: 180 }) @Type(() => Number) @IsInt() @Min(1) @Max(180) horizonDays: number;
}

/** A day off (no hours) or a day with other hours. */
export class ScheduleExceptionDto {
  @ApiProperty({ example: '2026-12-31' }) @Matches(DAY) @IsDateString() day: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Matches(TIME) startTime?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Matches(TIME) endTime?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(200) note?: string | null;
}

export class SpecialDayParam {
  @ApiProperty() @IsUUID() doctorId: string;
  @ApiProperty({ example: '2026-12-31' }) @Matches(DAY) @IsDateString() day: string;
}
