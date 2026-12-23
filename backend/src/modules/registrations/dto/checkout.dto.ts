import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { CHECKOUT_LIMITS } from '../../../common/constants/app.constants';
import { PaymentMethod } from '../../../common/constants/enums';
import { EmptyToNull } from '../../../common/dto/transforms';
import { CreatePatientDto } from '../../patients/dto/patient.dto';

export class CheckoutItemDto {
  @ApiProperty() @IsUUID() serviceId: string;
  @ApiProperty() @IsUUID() doctorId: string;

  @ApiPropertyOptional({ nullable: true, description: 'Service package of this line: the lines of a package must be exactly its services; they share the package price' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  packageId?: string | null;

  @ApiPropertyOptional({ description: 'Measured amount (m2 / ochko); required for services not priced per piece' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0.001)
  @Max(1_000_000)
  measure?: number;

  @ApiPropertyOptional({ description: 'Received money; the server derives measure = receivedAmount / price (measured services only)' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.01)
  @Max(10_000_000_000)
  receivedAmount?: number;
}

export class CheckoutDto {
  @ApiProperty({ description: 'Client generated UUID per checkout attempt (duplicate payment protection)' })
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  idempotencyKey: string;

  @ApiPropertyOptional() @IsOptional() @IsUUID() kioskRequestId?: string;

  @ApiPropertyOptional({ description: "Today's appointment the patient came for" }) @IsOptional() @IsUUID() appointmentId?: string;

  @ApiPropertyOptional({ description: 'Existing patient (or provide `patient`)' })
  @ValidateIf((o: CheckoutDto) => !o.patient)
  @IsUUID()
  patientId?: string;

  @ApiPropertyOptional({ type: CreatePatientDto })
  @ValidateIf((o: CheckoutDto) => !o.patientId)
  @ValidateNested()
  @Type(() => CreatePatientDto)
  patient?: CreatePatientDto;

  @ApiProperty({ type: [CheckoutItemDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CHECKOUT_LIMITS.MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => CheckoutItemDto)
  items: CheckoutItemDto[];

  @ApiProperty({ enum: PaymentMethod }) @IsEnum(PaymentMethod) method: PaymentMethod;

  @ApiProperty({ example: 230000 }) @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) paidAmount: number;

  @ApiPropertyOptional({ description: 'Organization contract (GET /organization-contracts/options); required when method = CONTRACT' })
  @ValidateIf((o: CheckoutDto) => o.method === PaymentMethod.CONTRACT || o.contractId !== undefined)
  @IsUUID()
  contractId?: string;

  @ApiPropertyOptional() @IsOptional() @EmptyToNull() @IsString() @MaxLength(1000) note?: string | null;

  @ApiPropertyOptional({
    description: 'Earlier clinic day (YYYY-MM-DD) for a forgotten payment; super admin or PAYMENTS_BACKDATE only, the day must be open',
  })
  @IsOptional()
  @EmptyToNull()
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  paymentDate?: string | null;
}
