import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsEnum, IsNumber, IsOptional, IsPositive, IsString, Length, MaxLength, ValidateNested } from 'class-validator';
import { PaymentMethod } from '../../../common/constants/enums';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';

export class ContractPaymentDto {
  @ApiProperty({ example: 500000 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @IsPositive() amount: number;
  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method: PaymentMethod;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}

export class ActivateContractDto {
  @ApiPropertyOptional({ type: ContractPaymentDto, description: 'Optional first payment taken at signing' })
  @IsOptional()
  @ValidateNested()
  @Type(() => ContractPaymentDto)
  initialPayment?: ContractPaymentDto;
}

export class RefundContractDto {
  @ApiPropertyOptional({ description: 'Default: everything refundable' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount?: number;

  @ApiProperty({ enum: PaymentMethod, description: 'How the money is returned' }) @IsEnum(PaymentMethod) method: PaymentMethod;
  @ApiProperty() @Trim() @IsString() @Length(2, 500) reason: string;
}
