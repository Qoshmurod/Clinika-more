import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsEnum, IsIn, IsInt, IsNumber, IsOptional, IsString, IsUUID, Length, Max, MaxLength, Min } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';
import { ReagentMovementType } from '../entities/reagent-movement.entity';

export const MAX_REAGENT_QTY = 99_999_999_999;
const toNumber = ({ value }: { value: unknown }) => (value === undefined || value === null || value === '' ? value : Number(value));

export class ReagentQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional({ enum: ['ok', 'low', 'out'], description: 'low = at or below the minimum (not out); out = nothing left' })
  @IsOptional()
  @IsIn(['ok', 'low', 'out'])
  status?: 'ok' | 'low' | 'out';
  @ApiPropertyOptional() @IsOptional() @ToBoolean() @IsBoolean() active?: boolean;
}

export class CreateReagentDto {
  @ApiProperty({ example: 'Glyukoza reagenti' }) @Trim() @IsString() @Length(1, 200) name: string;
  @ApiProperty({ example: 'ml' }) @Trim() @IsString() @Length(1, 30) unit: string;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() departmentId?: string | null;

  @ApiPropertyOptional({ default: 0, description: 'Alert when the stock falls to this amount or below' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_REAGENT_QTY)
  minQuantity?: number;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
  @ApiPropertyOptional({ default: true }) @IsOptional() @IsBoolean() isActive?: boolean;

  @ApiPropertyOptional({ description: 'Opening stock, recorded as the first IN movement' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_REAGENT_QTY)
  initialQuantity?: number;
}

/** `PATCH /reagents/:id`. The stock itself changes only through movements. */
export class UpdateReagentDto extends PartialType(CreateReagentDto) {}

/** Upper bound for a unit price (so‘m); numeric(16,2) holds far more. */
export const MAX_UNIT_PRICE = 1_000_000_000;

export class ReagentMovementDto {
  @ApiProperty({ enum: ReagentMovementType }) @IsEnum(ReagentMovementType) type: ReagentMovementType;

  @ApiProperty({ description: 'IN / OUT: the amount received or used (> 0). ADJUST: the counted stock (≥ 0)' })
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 3, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_REAGENT_QTY)
  quantity: number;

  @ApiPropertyOptional({ nullable: true, description: 'Required for ADJUST (why the count differs)' })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(500)
  note?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '2027-06-30', description: 'IN only: the batch is usable through this day (records a lot)' })
  @IsOptional()
  @EmptyToNull()
  @IsDateString({ strict: true })
  expiresOn?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'IN only: batch / lot number from the package (needs expiresOn)' })
  @IsOptional()
  @EmptyToNull()
  @Trim()
  @IsString()
  @MaxLength(60)
  lotNumber?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'IN only: price of one unit on this receipt (so‘m)' })
  @IsOptional()
  @Transform(toNumber)
  @IsNumber({ maxDecimalPlaces: 2, allowNaN: false, allowInfinity: false })
  @Min(0)
  @Max(MAX_UNIT_PRICE)
  unitPrice?: number | null;
}

export class ExpiringQueryDto {
  @ApiPropertyOptional({ default: 30, description: 'Lots expiring within this many days (expired ones included)' })
  @IsOptional()
  @Transform(toNumber)
  @IsInt()
  @Min(0)
  @Max(365)
  days?: number;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
}

export class ReagentMovementQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: ReagentMovementType }) @IsOptional() @IsEnum(ReagentMovementType) type?: ReagentMovementType;
}
