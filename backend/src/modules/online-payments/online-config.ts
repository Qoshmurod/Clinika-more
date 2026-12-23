import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { AppConfig } from '../../config/configuration';
import { OnlineProvider } from './entities/online-payment.entity';

/** Provider settings from the environment. A provider with a missing value is off; it never stops the app. */
@Injectable()
export class OnlineConfig {
  private readonly logger = new Logger('OnlinePayments');
  readonly payme: (AppConfig['payme'] & { activeKey: string }) | null;
  readonly click: AppConfig['click'] | null;

  constructor(config: ConfigService) {
    const app = config.getOrThrow<AppConfig>('app');
    const activeKey = app.payme.testMode ? app.payme.testKey : app.payme.key;
    this.payme = this.complete('Payme', [app.payme.merchantId, activeKey]) ? { ...app.payme, activeKey } : null;
    this.click = this.complete('Click', [app.click.merchantId, app.click.serviceId, app.click.secretKey]) ? app.click : null;
    if (this.payme?.testMode) this.logger.warn('Payme runs in TEST mode: payments made through it are not real money');
  }

  get providers(): OnlineProvider[] {
    return [...(this.payme ? [OnlineProvider.PAYME] : []), ...(this.click ? [OnlineProvider.CLICK] : [])];
  }

  private complete(name: string, values: string[]): boolean {
    const set = values.filter(Boolean).length;
    if (set && set < values.length) this.logger.error(`${name} settings are incomplete — ${name} payments are off`);
    return set === values.length;
  }
}
