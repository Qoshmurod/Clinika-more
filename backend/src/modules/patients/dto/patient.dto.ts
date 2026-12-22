import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, Matches, Max, MaxLength, Min, ValidateIf } from 'class-validator';
import { Gender } from '../../../common/constants/enums';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';
import { PersonFieldsDto, PHONE_PATTERN } from '../../users/dto/user.dto';

const MAX_AGE = 150;

export class CreatePatientDto extends PersonFieldsDto {
  @ApiProperty({ example: '+998901234567' })
  @Trim()
  @Matches(PHONE_PATTERN, { message: 'phone must be a valid phone number' })
  declare phone: string;

  // Required for patients. ValidateIf(() => true) drops the "optional" rule inherited from PersonFieldsDto.
  @ApiProperty({ example: 'Aliyevich' })
  @ValidateIf(() => true)
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  declare middleName: string;

  @ApiProperty({ example: '1990-05-21' })
  @ValidateIf(() => true)
  @IsNotEmpty()
  @IsDateString()
  declare birthDate: string;

  @ApiPropertyOptional({ nullable: true, example: 'AA1234567' })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(50)
  passport?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Region id from GET /geo/regions' }) @IsOptional() @IsInt() regionId?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'District or city id of that region' }) @IsOptional() @IsInt() districtId?: number | null;
}

export class UpdatePatientDto extends PartialType(CreatePatientDto) {}

export class PatientQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: Gender }) @IsOptional() @IsEnum(Gender) gender?: Gender;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_AGE) ageFrom?: number;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(MAX_AGE) ageTo?: number;
}

export class DuplicateCheckQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(32) phone?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) firstName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(100) lastName?: string;
  @ApiPropertyOptional() @IsOptional() @IsDateString() birthDate?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(50) passport?: string;
}

export class PatientImportQueryDto {
  @ApiPropertyOptional({ default: true, description: 'true = preview only, nothing is written' })
  @IsOptional()
  @ToBoolean()
  @IsBoolean()
  dryRun?: boolean;
}
