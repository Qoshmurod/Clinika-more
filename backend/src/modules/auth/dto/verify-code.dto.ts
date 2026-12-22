import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength } from 'class-validator';

export class VerifyCodeDto {
  @ApiProperty({ description: 'challengeId returned by /auth/login' })
  @IsUUID()
  challengeId: string;

  @ApiProperty({ example: '123456', description: 'Code sent to Telegram (6 digits)' })
  @IsString()
  @MaxLength(20)
  code: string;
}
