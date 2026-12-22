import { ApiProperty, ApiPropertyOptional, OmitType, PartialType } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Max,
  MaxLength,
  Min,
  ValidateNested,
} from 'class-validator';
import { CONTRACT_LIMITS } from '../../../common/constants/app.constants';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';

export class ContractItemInputDto {
  @ApiProperty() @IsUUID() serviceId: string;

  @ApiPropertyOptional({ nullable: true, description: 'Default doctor (optional)' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  doctorId?: string | null;

  @ApiProperty({ example: 10 }) @Type(() => Number) @IsInt() @Min(1) @Max(CONTRACT_LIMITS.MAX_QUANTITY) quantity: number;

  @ApiPropertyOptional({ description: 'Contract price of one unit; default = catalogue price, never above it' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  price?: number;
}

export class CreateContractDto {
  @ApiProperty() @IsUUID() patientId: string;

  @ApiProperty({ description: 'Primary medical conclusion / diagnosis' }) @Trim() @IsString() @Length(1, 5000) diagnosis: string;

  @ApiProperty({ type: [ContractItemInputDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CONTRACT_LIMITS.MAX_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ContractItemInputDto)
  items: ContractItemInputDto[];

  @ApiPropertyOptional({ default: false }) @IsOptional() @IsBoolean() allowCredit?: boolean;

  @ApiPropertyOptional({ nullable: true, example: '2026-12-31', description: 'Inclusive; null = no expiry' })
  @IsOptional()
  @EmptyToNull()
  @IsDateString()
  validUntil?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(2000) paymentTerms?: string | null;

  @ApiPropertyOptional({
    nullable: true,
    description: 'Paying organization contract (GET /organization-contracts/options?patientId=); a listed one must contain the patient',
  })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  payerContractId?: string | null;
}

/** The patient cannot be changed; `items`, when given, replace every line. */
export class UpdateContractDto extends PartialType(OmitType(CreateContractDto, ['patientId'] as const)) {}

export class CancelContractDto {
  @ApiProperty() @Trim() @IsString() @Length(1, 500) reason: string;
}
