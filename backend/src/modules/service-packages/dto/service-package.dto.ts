import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsBoolean, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';

export class ServicePackageQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
}

export class CreateServicePackageDto {
  @ApiProperty({ example: 'PROF-1' }) @Trim() @IsString() @Length(1, 30) code: string;
  @ApiProperty({ example: 'Profilaktik tekshiruv' }) @Trim() @IsString() @Length(1, 200) name: string;
  @ApiProperty({ example: 250000 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(10_000_000_000) price: number;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(1000) description?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;
  @ApiProperty({ type: [String], description: 'Per-piece services, at least two, in display order' })
  @IsArray()
  @ArrayMinSize(2)
  @ArrayMaxSize(50)
  @IsUUID('all', { each: true })
  serviceIds: string[];
}

export class UpdateServicePackageDto extends PartialType(CreateServicePackageDto) {}
