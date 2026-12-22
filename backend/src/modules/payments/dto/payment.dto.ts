import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CHECKOUT_LIMITS } from '../../../common/constants/app.constants';
import { PaymentMethod, PaymentStatus } from '../../../common/constants/enums';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { ToArray, Trim } from '../../../common/dto/transforms';
import { CheckoutItemDto } from '../../registrations/dto/checkout.dto';

export class PaymentQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: PaymentStatus, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsEnum(PaymentStatus, { each: true })
  status?: PaymentStatus[];

  @ApiPropertyOptional({ enum: PaymentMethod, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsEnum(PaymentMethod, { each: true })
  method?: PaymentMethod[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() doctorId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() serviceId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() departmentId?: string;
  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
  @ApiPropertyOptional({ description: 'Organization contract' }) @IsOptional() @IsUUID() contractId?: string;
}

export class AddPaymentDto {
  @ApiProperty({ example: 50000 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount: number;
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method: PaymentMethod;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(500) note?: string;
}

export class RefundDto {
  @ApiPropertyOptional({ description: 'Default: everything still refundable' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number;

  @ApiProperty() @IsString() @Length(2, 500) reason: string;
}

export class CancelPaymentDto {
  @ApiProperty() @IsString() @Length(2, 500) reason: string;
}

export class DeletePaymentDto {
  @ApiProperty({ description: 'Why the payment is deleted (kept in the audit log)' }) @Trim() @IsString() @Length(3, 500) reason: string;
}

/** PATCH /payments/:id (spec §5.3) — every field but `reason` is optional; omitted = unchanged. */
export class EditPaymentDto {
  @ApiProperty({ description: 'Why the payment is corrected (kept on the payment and in the audit log)' })
  @Trim()
  @IsString()
  @Length(3, 500)
  reason: string;

  @ApiPropertyOptional({ enum: PaymentMethod }) @IsOptional() @IsEnum(PaymentMethod) method?: PaymentMethod;

  @ApiPropertyOptional({ description: 'Organization contract; required when the method is CONTRACT (defaults to the current one)' })
  @IsOptional()
  @IsUUID()
  contractId?: string;

  @ApiPropertyOptional({ description: '0..new total; default min(current paid, new total)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  paidAmount?: number;

  @ApiPropertyOptional({ type: [CheckoutItemDto], description: 'New services; tickets are re-issued' })
  @IsOptional()
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CHECKOUT_LIMITS.MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items?: CheckoutItemDto[];
}
