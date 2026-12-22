import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, Length, MaxLength } from 'class-validator';
import { EmptyToNull } from '../../../common/dto/transforms';

export class LabResultQueryDto {
  @ApiProperty() @IsUUID() patientId: string;
}

/** Text fields of `POST /lab-results` (multipart, with `file`). */
export class UploadLabResultDto {
  @ApiProperty() @IsUUID() patientId: string;

  @ApiPropertyOptional({ nullable: true, description: 'The visit (queue ticket) the sample was taken at' })
  @IsOptional()
  @EmptyToNull()
  @IsUUID()
  queueTicketId?: string | null;

  @ApiPropertyOptional({ nullable: true, description: "Default: the visit's service names, else the file name" })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @Length(1, 200)
  title?: string | null;

  @ApiPropertyOptional({ nullable: true, description: 'Shown to the patient with the file' })
  @IsOptional()
  @EmptyToNull()
  @IsString()
  @MaxLength(500)
  note?: string | null;
}
