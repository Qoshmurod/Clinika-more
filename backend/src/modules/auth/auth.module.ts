import { Module } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppConfig } from '../../config/configuration';
import { durationToSeconds } from '../../common/utils/duration.util';
import { LoginHistoryModule } from '../login-history/login-history.module';
import { User } from '../users/entities/user.entity';
import { TwoFactorModule } from '../two-factor/two-factor.module';
import { UsersModule } from '../users/users.module';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { LoginChallenge } from './entities/login-challenge.entity';
import { RefreshToken } from './entities/refresh-token.entity';
import { TwoFactorController } from './two-factor.controller';
import { JwtStrategy } from './strategies/jwt.strategy';

@Module({
  imports: [
    PassportModule,
    JwtModule.registerAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => {
        const app = config.getOrThrow<AppConfig>('app');
        return { secret: app.jwt.secret, signOptions: { expiresIn: durationToSeconds(app.jwt.expiresIn) } };
      },
    }),
    TypeOrmModule.forFeature([User, RefreshToken, LoginChallenge]),
    LoginHistoryModule,
    UsersModule,
    TwoFactorModule,
  ],
  controllers: [AuthController, TwoFactorController],
  providers: [AuthService, JwtStrategy],
  exports: [AuthService, JwtModule],
})
export class AuthModule {}
