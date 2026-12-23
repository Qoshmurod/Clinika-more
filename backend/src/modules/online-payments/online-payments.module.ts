import { Module } from '@nestjs/common';
import { ControlAlertsModule } from '../control-alerts/control-alerts.module';
import { PaymentsModule } from '../payments/payments.module';
import { QueuesModule } from '../queues/queues.module';
import { TelegramBotModule } from '../telegram-bot/telegram-bot.module';
import { ClickService } from './click.service';
import { OnlineConfig } from './online-config';
import { OnlineFiscalService } from './online-fiscal.service';
import { OnlineLedgerService } from './online-ledger.service';
import { OnlinePaymentsController } from './online-payments.controller';
import { OnlinePaymentsService } from './online-payments.service';
import { PaymeService } from './payme.service';
import { ProviderCallbacksController } from './provider-callbacks.controller';

/** Payme and Click. Off until their settings are in the server environment (docs/online-payments.md). */
@Module({
  imports: [PaymentsModule, QueuesModule, TelegramBotModule, ControlAlertsModule],
  controllers: [OnlinePaymentsController, ProviderCallbacksController],
  providers: [OnlineConfig, OnlineLedgerService, OnlineFiscalService, PaymeService, ClickService, OnlinePaymentsService],
})
export class OnlinePaymentsModule {}
