import { Global, Module } from '@nestjs/common';
import { TelegramNotifier } from './telegram-notifier';

/** The alert bot: one-way Telegram messages to the super admin's chat, available to every module. */
@Global()
@Module({
  providers: [TelegramNotifier],
  exports: [TelegramNotifier],
})
export class AlertBotModule {}
