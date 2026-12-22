import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsNotEmpty, IsOptional, IsString, Matches, MaxLength } from 'class-validator';
import { EmptyToNull, Trim } from '../../../common/dto/transforms';
import { PHONE_PATTERN } from '../../users/dto/user.dto';

export class CreateBranchDto {
  @ApiProperty({ example: 'SAM-1', description: 'Capital Latin letters, digits and dashes' })
  @Trim()
  @Matches(/^[A-Z0-9][A-Z0-9-]{0,19}$/, { message: 'code must be 1-20 capital Latin letters, digits or dashes' })
  code: string;

  @ApiProperty({ example: 'Samarqand filiali' })
  @Trim()
  @IsString()
  @IsNotEmpty()
  @MaxLength(150)
  name: string;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() regionId?: number | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @IsInt() districtId?: number | null;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(500)
  address?: string | null;

  @ApiPropertyOptional({ nullable: true, example: '+998901234567' })
  @IsOptional()
  @EmptyToNull()
  @IsOptional()
  @Matches(PHONE_PATTERN, { message: 'phone must be a valid phone number' })
  phone?: string | null;
}

export class UpdateBranchDto extends PartialType(CreateBranchDto) {
  @ApiPropertyOptional() @IsOptional() @IsBoolean() isActive?: boolean;
}
