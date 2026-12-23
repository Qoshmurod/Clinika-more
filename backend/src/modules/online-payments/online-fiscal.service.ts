import { Injectable } from '@nestjs/common';
import { EntityManager } from 'typeorm';
import { PaymentItem } from '../payments/entities/payment-item.entity';
import { SettingsService } from '../settings/settings.service';
import { FiscalLine, missingFiscalCodes, paymeDetail } from './domain/fiscal';

/** What a fiscal receipt of a payment is made of. The provider issues it; the clinic only describes the services. */
@Injectable()
export class OnlineFiscalService {
  constructor(private readonly settings: SettingsService) {}

  /** `detail` for Payme, or the services that still have no codes. */
  async paymeDetail(manager: EntityManager, paymentId: string, amount: number): Promise<{ detail: object } | { missing: string[] }> {
    const lines = await this.lines(manager, paymentId);
    const missing = missingFiscalCodes(lines);
    if (missing.length) return { missing };
    const { requisites } = await this.settings.getAll();
    return { detail: paymeDetail(lines, amount, requisites.vatPercent) };
  }

  async missing(manager: EntityManager, paymentId: string): Promise<string[]> {
    return missingFiscalCodes(await this.lines(manager, paymentId));
  }

  private async lines(manager: EntityManager, paymentId: string): Promise<FiscalLine[]> {
    const items = await manager.getRepository(PaymentItem).find({ where: { paymentId }, relations: { service: true }, order: { id: 'ASC' } });
    return items.map((i) => ({ name: i.serviceName, price: i.price, quantity: i.quantity, amount: i.amount, code: i.service?.fiscalCode ?? null, packageCode: i.service?.fiscalPackageCode ?? null }));
  }
}
