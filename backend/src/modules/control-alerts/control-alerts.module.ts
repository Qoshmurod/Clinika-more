import { Global, Module } from '@nestjs/common';
import { ControlAlertsService } from './control-alerts.service';

/** Instant Telegram alerts about money / result / reagent actions, available to every module. */
@Global()
@Module({
  providers: [ControlAlertsService],
  exports: [ControlAlertsService],
})
export class ControlAlertsModule {}
