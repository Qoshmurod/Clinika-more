import { ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsNumber, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { IsBase64Image } from '../../../common/validators/base64-image.validator';

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export class WorkingHoursDto {
  @ApiPropertyOptional({ example: '08:00' })
  @Matches(TIME)
  start: string;

  @ApiPropertyOptional({ example: '18:00' })
  @Matches(TIME)
  end: string;
}

export class ContactPanelDto {
  @ApiPropertyOptional() @IsBoolean() enabled: boolean;
  @ApiPropertyOptional() @IsString() @MaxLength(120) telegram: string;
  @ApiPropertyOptional() @IsString() @MaxLength(120) instagram: string;
  @ApiPropertyOptional() @IsString() @MaxLength(120) phone: string;
  @ApiPropertyOptional() @IsString() @MaxLength(120) text: string;
}

/** Clinic requisites for organization contract documents (whole object is replaced). */
export class ClinicRequisitesDto {
  @ApiPropertyOptional() @IsString() @MaxLength(300) legalName: string;
  @ApiPropertyOptional() @IsString() @MaxLength(20) taxId: string;
  @ApiPropertyOptional() @IsString() @MaxLength(200) bankName: string;
  @ApiPropertyOptional() @IsString() @MaxLength(40) bankAccount: string;
  @ApiPropertyOptional() @IsString() @MaxLength(10) bankMfo: string;
  @ApiPropertyOptional() @IsString() @MaxLength(10) oked: string;
  @ApiPropertyOptional() @IsString() @MaxLength(150) directorName: string;
  @ApiPropertyOptional() @IsString() @MaxLength(150) accountantName: string;
  @ApiPropertyOptional() @IsInt() @Min(0) @Max(30) vatPercent: number;
}

const isValidTimezone = (tz: string): boolean => {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};
export const VALID_TZ = { isValidTimezone };

export class UpdateSettingsDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(2, 150) hospitalName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) address?: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsBase64Image() logo?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) receiptHeader?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) receiptFooter?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @Length(3, 3) currency?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(64) timezone?: string;
  @ApiPropertyOptional({ type: WorkingHoursDto }) @IsOptional() @ValidateNested() @Type(() => WorkingHoursDto) workingHours?: WorkingHoursDto;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() voiceAnnouncements?: boolean;
  @ApiPropertyOptional({ enum: ['uz', 'ru', 'en', 'tr'] }) @IsOptional() @IsIn(['uz', 'ru', 'en', 'tr']) announcementLanguage?: 'uz' | 'ru' | 'en' | 'tr';
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsBase64Image() stamp?: string | null;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(10000) contractTerms?: string;
  @ApiPropertyOptional({ type: ContactPanelDto }) @IsOptional() @ValidateNested() @Type(() => ContactPanelDto) contactPanel?: ContactPanelDto;
  @ApiPropertyOptional({ description: 'Sign staff out after this many idle minutes; 0 = never' })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(1440)
  idleTimeoutMinutes?: number;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(365)
  receiptValidityDays?: number;
  @ApiPropertyOptional({ description: 'Telegram bot: search by name + birth year (results still need the verified own number)' }) @IsOptional() @IsBoolean() telegramSearchEnabled?: boolean;
  @ApiPropertyOptional({ description: 'Uploaded result files wait for LAB_REPORTS_APPROVE before the patient sees them' })
  @IsOptional()
  @IsBoolean()
  labUploadsNeedApproval?: boolean;
  @ApiPropertyOptional({ description: 'Equipment alerts: days before the due date' }) @IsOptional() @IsInt() @Min(1) @Max(180) equipmentAlertDays?: number;
  @ApiPropertyOptional({ description: 'Patient bot asks for a rating after a result' }) @IsOptional() @IsBoolean() feedbackEnabled?: boolean;
  @ApiPropertyOptional({ description: 'Lab results only after the visit is paid' }) @IsOptional() @IsBoolean() resultsRequirePayment?: boolean;
  @ApiPropertyOptional({ description: 'Instant Telegram alerts on refunds, cancels, deletes, price cuts, result revokes' }) @IsOptional() @IsBoolean() suspiciousActionAlerts?: boolean;
  @ApiPropertyOptional({ description: 'Critical lab results also go to the staff Telegram chat (visit number and a link only)' }) @IsOptional() @IsBoolean() criticalResultTelegram?: boolean;
  @ApiPropertyOptional({ description: 'Disposal of samples needs a second person' }) @IsOptional() @IsBoolean() disposalNeedsConfirmation?: boolean;
  @ApiPropertyOptional({ description: 'Analyzer runs per day tolerated above registered tests' }) @IsOptional() @IsInt() @Min(0) @Max(1000) analyzerGapTolerance?: number;
  @ApiPropertyOptional({ description: 'Inventory shortage (percent of stock) that alerts' }) @IsOptional() @IsNumber() @Min(0) @Max(100) inventoryGapAlertPercent?: number;
  @ApiPropertyOptional({ description: 'Two-person reagent control (counts and write-offs)' }) @IsOptional() @IsBoolean() reagentTwoPersonControl?: boolean;
  @ApiPropertyOptional({ description: 'SMS when a result is ready' }) @IsOptional() @IsBoolean() smsResultReady?: boolean;
  @ApiPropertyOptional({ description: 'Text of that SMS: {clinic}, {phone}' }) @IsOptional() @IsString() @MaxLength(300) smsResultText?: string;
  @ApiPropertyOptional({ description: 'SMS a day before a booked visit' }) @IsOptional() @IsBoolean() smsAppointmentReminder?: boolean;
  @ApiPropertyOptional({ description: 'Text of that SMS: {clinic}, {phone}, {date}, {time}' }) @IsOptional() @IsString() @MaxLength(300) smsReminderText?: string;
  @ApiPropertyOptional({ description: 'Accreditation certificate of the laboratory, printed on test protocols' }) @IsOptional() @IsString() @MaxLength(200) labAccreditation?: string;
  @ApiPropertyOptional({ type: ClinicRequisitesDto }) @IsOptional() @ValidateNested() @Type(() => ClinicRequisitesDto) requisites?: ClinicRequisitesDto;
}
