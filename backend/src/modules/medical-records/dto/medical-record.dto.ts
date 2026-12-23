import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import { IsBoolean, IsInt, IsOptional, IsString, IsUUID, Length, Matches, MaxLength, Min } from 'class-validator';
import { EmptyToNull, ToBoolean, Trim } from '../../../common/dto/transforms';

const MAX_TEXT = 10_000;
const upper = ({ value }: { value: unknown }): unknown => (typeof value === 'string' ? value.trim().toUpperCase() || null : value);

class NoteTextsDto {
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(MAX_TEXT) complaint?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(MAX_TEXT) anamnesis?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(MAX_TEXT) findings?: string | null;
  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(MAX_TEXT) diagnosis?: string | null;

  @ApiPropertyOptional({ nullable: true, example: 'I10', description: 'ICD-10 code; only its shape is checked' })
  @IsOptional()
  @Transform(upper)
  @Matches(/^[A-Z]\d{2}(\.\d{1,2})?$/, { message: 'diagnosisCode must look like I10 or J45.0' })
  diagnosisCode?: string | null;

  @ApiPropertyOptional({ nullable: true }) @IsOptional() @EmptyToNull() @IsString() @MaxLength(MAX_TEXT) recommendations?: string | null;
}

export class SaveNoteDto extends NoteTextsDto {
  @ApiProperty({ description: 'Version the editor was opened with; 0 for a new note' }) @Type(() => Number) @IsInt() @Min(0) version: number;
}

export class SaveTemplateDto extends NoteTextsDto {
  @ApiProperty() @Trim() @IsString() @Length(2, 150) name: string;
  @ApiPropertyOptional({ nullable: true, description: 'null = every department' }) @IsOptional() @EmptyToNull() @IsUUID() departmentId?: string | null;
}

export class AddendumDto {
  @ApiProperty() @Trim() @IsString() @Length(2, MAX_TEXT) text: string;
}

export class TemplateQueryDto {
  @ApiPropertyOptional({ description: 'Only those offered in the note editor' }) @IsOptional() @ToBoolean() @IsBoolean() forNote?: boolean;
}
