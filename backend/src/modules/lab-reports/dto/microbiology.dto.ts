import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayUnique, IsArray, IsBoolean, IsIn, IsOptional, IsString, IsUUID, Length, Matches, Max, MaxLength, Min, ValidateNested } from 'class-validator';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { MaxDecimals } from '../../../common/validators/decimal-places.validator';
import { SENSITIVITY_CATEGORIES, SensitivityCategory } from '../entities/microbiology.entity';

export class SaveAntibioticDto {
  @ApiProperty() @Trim() @IsString() @Length(1, 200) name: string;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
}

export class SaveOrganismDto extends SaveAntibioticDto {
  @ApiPropertyOptional({ type: [String], description: 'Antibiotics offered for it, in print order; left out = unchanged' })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(60)
  @ArrayUnique()
  @IsUUID('all', { each: true })
  antibioticIds?: string[];
  @ApiPropertyOptional({ default: false, description: 'Isolating it makes a positive finding' }) @IsOptional() @IsBoolean() isReportable?: boolean;
}

export class SensitivityDto {
  @ApiProperty() @IsUUID() antibioticId: string;
  @ApiPropertyOptional({ nullable: true, description: 'Inhibition zone, mm' }) @IsOptional() @EmptyToNull() @MaxDecimals(1) @Min(0) @Max(100) zoneMm?: number | null;
  @ApiPropertyOptional({ nullable: true, example: '<=0.5' })
  @IsOptional()
  @EmptyToNull()
  @Trim()
  @IsString()
  @MaxLength(20)
  @Matches(/^(<=|>=|<|>|≤|≥)?\s*\d+([.,]\d+)?(\s*\/\s*\d+([.,]\d+)?)?$/, { message: 'MIC: a number, e.g. 0.5, <=0.25 or 8/4' })
  mic?: string | null;
  @ApiPropertyOptional({ enum: SENSITIVITY_CATEGORIES, nullable: true }) @IsOptional() @EmptyToNull() @IsIn(SENSITIVITY_CATEGORIES) category?: SensitivityCategory | null;
}

export class IsolateDto {
  @ApiProperty() @IsUUID() organismId: string;
  @ApiPropertyOptional({ nullable: true, description: 'As the laboratory writes it' }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(60) quantity?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @Trim() @IsString() @MaxLength(300) note?: string | null;
  @ApiProperty({ type: [SensitivityDto] })
  @IsArray()
  @ArrayMaxSize(60)
  @ArrayUnique((s: SensitivityDto) => s.antibioticId)
  @ValidateNested({ each: true })
  @Type(() => SensitivityDto)
  sensitivities: SensitivityDto[];
}
