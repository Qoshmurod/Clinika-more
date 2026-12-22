import { ApiProperty } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, ArrayMinSize, IsArray, IsString, IsUUID, Matches, ValidateNested } from 'class-validator';
import { CONTRACT_LIMITS } from '../../../common/constants/app.constants';

export class ContractUseItemDto {
  @ApiProperty() @IsUUID() contractItemId: string;
  @ApiProperty() @IsUUID() doctorId: string;
}

export class ContractUseDto {
  @ApiProperty({ description: 'Client generated UUID per attempt (double-click / retry protection)' })
  @IsString()
  @Matches(/^[A-Za-z0-9-]{8,64}$/)
  idempotencyKey: string;

  @ApiProperty({ type: [ContractUseItemDto], description: 'Each line consumes one unit' })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(CONTRACT_LIMITS.MAX_USE_ITEMS)
  @ValidateNested({ each: true })
  @Type(() => ContractUseItemDto)
  items: ContractUseItemDto[];
}
