import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';
import { ContractPaymentStatus, PatientContractStatus } from '../../../common/constants/enums';
import { DateRangeQueryDto } from '../../../common/dto/date-range-query.dto';
import { ToArray } from '../../../common/dto/transforms';

export class ContractQueryDto extends DateRangeQueryDto {
  @ApiPropertyOptional({ enum: PatientContractStatus, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsEnum(PatientContractStatus, { each: true })
  status?: PatientContractStatus[];

  @ApiPropertyOptional({ enum: ContractPaymentStatus, isArray: true, description: 'Comma separated' })
  @IsOptional()
  @ToArray()
  @IsEnum(ContractPaymentStatus, { each: true })
  paymentStatus?: ContractPaymentStatus[];

  @ApiPropertyOptional() @IsOptional() @IsUUID() patientId?: string;
}
