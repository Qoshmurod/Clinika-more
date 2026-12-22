import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { GuaranteeLetter } from './entities/guarantee-letter.entity';
import { GuaranteeLettersController } from './guarantee-letters.controller';
import { GuaranteeLettersService } from './guarantee-letters.service';

/** Guarantee letters and templates (spec §7). */
@Module({
  imports: [TypeOrmModule.forFeature([GuaranteeLetter])],
  controllers: [GuaranteeLettersController],
  providers: [GuaranteeLettersService],
})
export class GuaranteeLettersModule {}
