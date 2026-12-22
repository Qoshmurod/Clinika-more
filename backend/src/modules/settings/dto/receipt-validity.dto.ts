import { ApiProperty } from '@nestjs/swagger';
import { IsInt, Max, Min } from 'class-validator';

export class ReceiptValidityDto {
  @ApiProperty({ example: 7, description: 'Days a paid receipt stays valid (0-365)' })
  @IsInt()
  @Min(0)
  @Max(365)
  days!: number;
}
