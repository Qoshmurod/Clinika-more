import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppointmentsModule } from '../appointments/appointments.module';
import { LabResultsModule } from '../lab-results/lab-results.module';
import { LabSamplesModule } from '../lab-samples/lab-samples.module';
import { QueuesModule } from '../queues/queues.module';
import { BookingConversation } from './booking-conversation';
import { BookingNotices } from './booking-notices';
import { BotDataService } from './bot-data.service';
import { BotSessionStore } from './bot-session.store';
import { TelegramChat } from './entities/telegram-chat.entity';
import { TelegramBotController } from './telegram-bot.controller';
import { TelegramBotService } from './telegram-bot.service';

/** Telegram bot that gives patients their lab results, books appointments and shows their place in the queue (TELEGRAM_BOT_TOKEN; off without it). */
@Module({
  imports: [TypeOrmModule.forFeature([TelegramChat]), LabResultsModule, LabSamplesModule, AppointmentsModule, QueuesModule],
  controllers: [TelegramBotController],
  providers: [TelegramBotService, BotDataService, BotSessionStore, BookingConversation, BookingNotices],
  exports: [TelegramBotService],
})
export class TelegramBotModule {}
