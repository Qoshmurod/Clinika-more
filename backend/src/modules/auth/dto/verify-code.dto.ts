import { ApiProperty } from '@nestjs/swagger';
import { IsString, IsUUID, MaxLength } from 'class-validator';

export class VerifyCodeDto {
  @ApiProperty({ description: 'challengeId returned by /auth/login' })
  @IsUUID()
  challengeId: string;

  @ApiProperty({ example: '123456', description: 'Code of the authenticator app or from Telegram (6 digits), or a recovery code' })
  @IsString()
  @MaxLength(30)
  code: string;
}

export class TelegramCodeDto {
  @ApiProperty({ description: 'challengeId returned by /auth/login' })
  @IsUUID()
  challengeId: string;
}
