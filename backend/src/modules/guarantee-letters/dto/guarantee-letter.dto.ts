import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEnum, IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { PaginationQueryDto } from '../../../common/dto/pagination-query.dto';
import { EmptyToNull } from '../../../common/dto/transforms';
import { GuaranteeLetterKind } from '../entities/guarantee-letter.entity';

export class GuaranteeLetterQueryDto extends PaginationQueryDto {
  @ApiPropertyOptional({ enum: GuaranteeLetterKind }) @IsOptional() @IsEnum(GuaranteeLetterKind) kind?: GuaranteeLetterKind;
  @ApiPropertyOptional() @IsOptional() @IsUUID() contractId?: string;
}

/** Text fields of `POST /guarantee-letters` (multipart, with `file`). */
export class UploadGuaranteeLetterDto {
  @ApiProperty({ enum: GuaranteeLetterKind }) @IsEnum(GuaranteeLetterKind) kind: GuaranteeLetterKind;
  @ApiPropertyOptional({ description: 'Default: the file name without its extension' })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @Length(1, 200)
  title?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsUUID() contractId?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(500) note?: string | null;
}
