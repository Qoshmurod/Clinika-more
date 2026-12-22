import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { LabResultsModule } from '../lab-results/lab-results.module';
import { LabSamplesModule } from '../lab-samples/lab-samples.module';
import { BotDataService } from './bot-data.service';
import { TelegramChat } from './entities/telegram-chat.entity';
import { TelegramBotController } from './telegram-bot.controller';
import { TelegramBotService } from './telegram-bot.service';

/** Telegram bot that gives patients their lab results (TELEGRAM_BOT_TOKEN; off without it). */
@Module({
  imports: [TypeOrmModule.forFeature([TelegramChat]), LabResultsModule, LabSamplesModule],
  controllers: [TelegramBotController],
  providers: [TelegramBotService, BotDataService],
  exports: [TelegramBotService],
})
export class TelegramBotModule {}
