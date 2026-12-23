import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { Gender } from '../../../common/constants/enums';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';
import { LAB_RESULT_TYPES, LabResultType } from '../entities/lab-test.entity';

const LIMIT = 1_000_000_000;

export class LabTestRangeDto {
  @ApiPropertyOptional({ enum: Gender, nullable: true }) @IsOptional() @EmptyToNull() @IsEnum(Gender) gender?: Gender | null;
  @ApiPropertyOptional({ nullable: true, description: 'Inclusive, months' }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsInt() @Min(0) @Max(1800) ageFromMonths?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'Exclusive, months' }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsInt() @Min(1) @Max(1800) ageToMonths?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-LIMIT) @Max(LIMIT) low?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-LIMIT) @Max(LIMIT) high?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-LIMIT) @Max(LIMIT) criticalLow?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(-LIMIT) @Max(LIMIT) criticalHigh?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'TEXT / OPTION tests: the normal answer' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) normalText?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(100) label?: string | null;
}

export class CreateLabTestDto {
  @ApiProperty({ example: 'HGB' }) @Trim() @IsString() @Length(1, 30) @Matches(/^[\p{L}\p{N}._\-/ ]+$/u) code: string;
  @ApiProperty({ example: 'Gemoglobin' }) @Trim() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional({ nullable: true, example: 'g/l' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(30) unit?: string | null;
  @ApiPropertyOptional({ enum: LAB_RESULT_TYPES, default: 'NUMBER' }) @IsOptional() @IsIn(LAB_RESULT_TYPES) resultType?: LabResultType;
  @ApiPropertyOptional({ type: [String], description: 'OPTION tests: the answers to choose from' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  options?: string[];
  @ApiPropertyOptional({ type: [String], description: 'TEXT / OPTION tests: answers that count as a positive finding' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(20)
  @IsString({ each: true })
  @Length(1, 100, { each: true })
  positiveAnswers?: string[];
  @ApiPropertyOptional({ default: 1 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(4) decimals?: number;
  @ApiPropertyOptional({ nullable: true, description: 'NUMBER: warn when it differs from the previous result by more than this, %' }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0.01) @Max(99999) deltaPercent?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'NUMBER: the same in the unit of the test' }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 4 }) @Min(0.0001) @Max(LIMIT) deltaAbsolute?: number | null;
  @ApiPropertyOptional({ nullable: true, description: 'A previous result older than this many days gives no warning' }) @IsOptional() @EmptyToNull() @Type(() => Number) @IsInt() @Min(1) @Max(36500) deltaDays?: number | null;
  @ApiPropertyOptional({ default: false, description: 'TEXT / OPTION: warn when the answer differs from the previous one' }) @IsOptional() @IsBoolean() deltaAnswer?: boolean;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(200) method?: string | null;
  @ApiPropertyOptional({ default: 0 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(100000) sortOrder?: number;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiPropertyOptional({ type: [LabTestRangeDto], description: 'Replaces all ranges when given' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => LabTestRangeDto)
  ranges?: LabTestRangeDto[];
}

export class UpdateLabTestDto extends PartialType(CreateLabTestDto) {}

export class LabTestQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
  @ApiPropertyOptional({ description: 'Only the tests of this service' }) @IsOptional() @IsUUID() serviceId?: string;
}

export class SetServiceTestsDto {
  @ApiProperty({ type: [String], description: 'Tests of the service in print order (empty = none)' })
  @IsArray()
  @ArrayMaxSize(200)
  @IsUUID('all', { each: true })
  testIds: string[];
}
