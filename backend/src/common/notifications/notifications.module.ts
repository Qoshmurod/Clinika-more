import { Global, Module } from '@nestjs/common';
import { TelegramNotifier } from './telegram-notifier';

/** Admin notifications (Telegram), available to every module. */
@Global()
@Module({
  providers: [TelegramNotifier],
  exports: [TelegramNotifier],
})
export class NotificationsModule {}
