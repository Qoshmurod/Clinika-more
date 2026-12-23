import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, ArrayUnique, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { MaxDecimals } from '../../../common/validators/decimal-places.validator';

const DAY = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
const MIN_C = -273;
const MAX_C = 999;

export class TemperatureShiftDto {
  @ApiProperty({ example: 'Ertalab' }) @Trim() @IsString() @Length(1, 30) name: string;
  @ApiProperty({ example: '10:00', description: 'After this time a missing reading is missed' }) @Matches(/^([01]\d|2[0-3]):[0-5]\d$/) until: string;
}

export class SaveTemperaturePointDto {
  @ApiProperty() @IsUUID() equipmentId: string;
  @ApiPropertyOptional({ nullable: true, description: 'Chamber or shelf' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) name?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @MaxDecimals(1) @Min(MIN_C) @Max(MAX_C) low?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @MaxDecimals(1) @Min(MIN_C) @Max(MAX_C) high?: number | null;
  @ApiProperty({ type: [TemperatureShiftDto] }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(6) @ValidateNested({ each: true }) @Type(() => TemperatureShiftDto) shifts: TemperatureShiftDto[];
  @ApiProperty({ type: [Number], description: 'ISO weekdays, 1 = Monday' }) @IsArray() @ArrayMinSize(1) @ArrayMaxSize(7) @ArrayUnique() @IsInt({ each: true }) @Min(1, { each: true }) @Max(7, { each: true }) weekdays: number[];
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class TemperatureValueDto {
  @ApiPropertyOptional({ nullable: true, description: '°C; null = not measured, then `note` is required' }) @IsOptional() @EmptyToNull() @MaxDecimals(1) @Min(MIN_C) @Max(MAX_C) value?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) note?: string | null;
  @ApiPropertyOptional({ nullable: true, description: 'What was done about a reading out of the range' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(500) action?: string | null;
}

export class AddReadingDto extends TemperatureValueDto {
  @ApiProperty({ example: '2026-12-22' }) @Matches(DAY) day: string;
  @ApiProperty({ description: 'Position in the shifts of the day, from 0' }) @IsInt() @Min(0) @Max(5) shift: number;
}

export class CorrectReadingDto extends TemperatureValueDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) reason: string;
}

export class ReadingActionDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 500) action: string;
}

export class TemperatureDayQueryDto {
  @ApiPropertyOptional({ description: 'Default: today' }) @IsOptional() @Matches(DAY) day?: string;
}

export class TemperatureMonthQueryDto {
  @ApiProperty({ example: '2026-12' }) @Matches(/^20\d\d-(0[1-9]|1[0-2])$/) month: string;
}
