import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsEnum, IsNumber, IsOptional, IsString, IsUUID, Matches, MaxLength, ValidateNested } from 'class-validator';
import { PaymentMethod } from '../../../common/constants/enums';
import { EmptyToNull } from '../../../common/dto/transforms';

export const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
/** A day has at most a few hundred payments; lines are per payment × method or per service. */
const MAX_LINES = 5000;

export class DayCloseQueryDto {
  @ApiPropertyOptional({ description: 'YYYY-MM-DD (clinic day), default today' }) @IsOptional() @Matches(DAY_RE) date?: string;
  @ApiPropertyOptional({ enum: PaymentMethod, description: 'Payments with money of this method on the day' })
  @IsOptional()
  @IsEnum(PaymentMethod)
  method?: PaymentMethod;

  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
}

export class ClosureLineDto {
  @ApiProperty() @IsUUID() paymentId: string;
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method: PaymentMethod;
  @ApiPropertyOptional({ nullable: true, description: 'A service line; only for a payment paid by a single method' })
  @IsOptional()
  @IsUUID()
  paymentItemId?: string | null;

  @ApiProperty({
    description:
      'Money actually in the cash desk for this line. Signed like the day net of (payment, method): 0…net when it is positive, ' +
      'net…0 when it is negative (a refund paid out today for an earlier payment), only 0 when it is 0',
  })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  amount: number;
}

export class DayCloseExportDto {
  @ApiProperty({ example: '2026-10-25' }) @Matches(DAY_RE) date: string;

  @ApiProperty({ type: [ClosureLineDto] })
  @IsArray()
  @ArrayMaxSize(MAX_LINES)
  @ValidateNested({ each: true })
  @Type(() => ClosureLineDto)
  items: ClosureLineDto[];
}

export class CloseDayDto extends DayCloseExportDto {
  @ApiPropertyOptional() @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}
