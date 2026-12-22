import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsDateString, IsIn, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, ValidateNested } from 'class-validator';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { OBJECT_KINDS, ObjectKind } from '../domain/act-rules';

export const MAX_SAMPLES_PER_ACT = 50;

export class SamplingActQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
}

export class ActSampleDto {
  @ApiProperty({ enum: OBJECT_KINDS }) @IsIn(OBJECT_KINDS) kind: ObjectKind;
  @ApiProperty() @Trim() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(200) samplingPoint?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(200) manufacturer?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '2026-12-20' }) @IsOptional() @EmptyToNull() @Matches(/^\d{4}-\d{2}-\d{2}$/) @IsDateString() producedOn?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(30) productionShift?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(60) batchSize?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(60) batchNumber?: string | null;
  @ApiPropertyOptional({ nullable: true, example: '500 ml' }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(60) amount?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(100) documentNumber?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(100) packaging?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) normativeDocument?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) purpose?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class CreateSamplingActDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() contractId?: string | null;
  @ApiPropertyOptional({ nullable: true, description: "Required without a contract; default: the contract's organization" })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(255)
  organization?: string | null;
  @ApiProperty({ description: 'The site the samples were taken at' }) @Trim() @IsString() @Length(1, 255) objectName: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) address?: string | null;
  @ApiProperty({ example: '2026-12-22T05:30:00Z' }) @IsDateString() sampledAt: string;
  @ApiProperty({ example: '2026-12-22T07:00:00Z' }) @IsDateString() deliveredAt: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) conditions?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(300) reason?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(1000) note?: string | null;
  @ApiProperty() @Trim() @IsString() @Length(1, 150) samplerName: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(150) samplerPosition?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(150) representativeName?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(150) representativePosition?: string | null;

  @ApiProperty({ type: [ActSampleDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(MAX_SAMPLES_PER_ACT)
  @ValidateNested({ each: true })
  @Type(() => ActSampleDto)
  samples: ActSampleDto[];
}
