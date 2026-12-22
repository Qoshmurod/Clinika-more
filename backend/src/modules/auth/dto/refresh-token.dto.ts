import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsJWT, IsOptional } from 'class-validator';

/**
 * Browsers send the refresh token in the httpOnly cookie. The body field is kept only for sessions started before
 * the cookie existed (the token the old frontend kept in localStorage) and for non-browser clients.
 */
export class RefreshTokenDto {
  @ApiPropertyOptional({ description: 'Legacy: only when no refresh cookie is sent' })
  @IsOptional()
  @IsJWT()
  refreshToken?: string;
}

export class LogoutDto extends RefreshTokenDto {}
