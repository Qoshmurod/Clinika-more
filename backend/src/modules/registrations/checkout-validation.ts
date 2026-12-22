import { EntityManager } from 'typeorm';
import { ResolvedServiceDoctor, resolveServiceDoctorPairs, ServiceDoctorPair } from '../doctors/doctor-assignment';
import { PaymentItem } from '../payments/entities/payment-item.entity';
import type { TicketGroup } from '../queues/queues.service';
import { BadRequestException } from '@nestjs/common';
import { roundMoney } from '../../common/utils/money.util';

/** A validated checkout line: the service (with its department loaded) and the doctor who provides it. */
export type ResolvedItem = ResolvedServiceDoctor & {
  /** Set by service package pricing: this line's share of the package price. */
  packageAmount?: number;
  packageName?: string;
};

/**
 * Checkout rules for (service, doctor) lines, shared by checkout and payment edit: the service and its department are
 * active, the doctor is active, accepting patients and provides the service; no duplicate pair. Keeps input order.
 */
/** True for services priced per m2 / ochko (everything except the default per-piece DONA). */
export const isMeasured = (service: { unit?: string | null }): boolean => !!service.unit && service.unit !== 'DONA';

/** Line total: price x measure for measured services, the plain price otherwise (per-piece lines are unchanged). */
export const lineAmount = (i: ResolvedItem): number => {
  if (i.packageAmount != null) return i.packageAmount;
  if (!isMeasured(i.service)) return i.service.price;
  if (i.receivedAmount) return roundMoney(i.receivedAmount);
  return i.measure ? roundMoney(i.service.price * i.measure) : i.service.price;
};

const round3 = (v: number): number => Math.round((v + Number.EPSILON) * 1000) / 1000;

export const validateCheckoutItems = async (manager: EntityManager, items: ServiceDoctorPair[]): Promise<ResolvedItem[]> => {
  const resolved = await resolveServiceDoctorPairs(manager, items, { requireActiveService: true });
  return resolved.map((r) => {
    if (!isMeasured(r.service)) return { ...r, measure: undefined, receivedAmount: undefined };
    const price = Number(r.service.price);
    if (r.receivedAmount != null) {
      if (!(price > 0)) throw new BadRequestException(`Service "${r.service.name}" has no price to divide the received amount by`);
      const received = roundMoney(Number(r.receivedAmount));
      const raw = received / price;
      if (r.service.unit === 'OCHKO') {
        const n = Math.round(raw);
        if (n < 1 || Math.abs(raw - n) > 1e-9) {
          const lo = Math.floor(raw);
          const hi = Math.ceil(raw);
          throw new BadRequestException(`Service "${r.service.name}": ${received} is not a whole number of ochko (nearest: ${lo} = ${roundMoney(lo * price)}, ${hi} = ${roundMoney(hi * price)})`);
        }
        return { ...r, measure: n, receivedAmount: received };
      }
      const m = round3(raw);
      if (!(m > 0)) throw new BadRequestException(`Service "${r.service.name}": received amount is too small`);
      return { ...r, measure: m, receivedAmount: received };
    }
    if (!(Number(r.measure) > 0)) throw new BadRequestException(`Service "${r.service.name}" needs a measured amount (${r.service.unit})`);
    if (r.service.unit === 'OCHKO' && !Number.isInteger(Number(r.measure))) throw new BadRequestException(`Service "${r.service.name}" is counted in whole ochko`);
    return { ...r, measure: round3(Number(r.measure)), receivedAmount: undefined };
  });
};

/** Saves the payment items with name / code / price snapshots (one unit each); returned in input order. */
export const saveItemSnapshots = (manager: EntityManager, paymentId: string, items: ResolvedItem[]): Promise<PaymentItem[]> => {
  const repo = manager.getRepository(PaymentItem);
  return repo.save(
    items.map((i) =>
      repo.create({
        paymentId,
        serviceId: i.service.id,
        serviceName: i.service.name,
        serviceCode: i.service.code,
        departmentId: i.service.departmentId,
        doctorId: i.doctor.id,
        price: i.service.price,
        quantity: 1,
        amount: lineAmount(i),
        unit: isMeasured(i.service) ? i.service.unit : null,
        measure: isMeasured(i.service) ? (i.measure ?? null) : null,
        packageId: i.packageAmount != null ? (i.packageId ?? null) : null,
        packageName: i.packageAmount != null ? (i.packageName ?? null) : null,
      }),
    ),
  );
};

/** One ticket group per doctor (first-seen order); every line is linked to its saved payment item. */
export const ticketGroupsByDoctor = (items: ResolvedItem[], savedItems: PaymentItem[]): TicketGroup[] => {
  const byDoctor = new Map<string, TicketGroup>();
  items.forEach((it, idx) => {
    const group = byDoctor.get(it.doctor.id) ?? { doctor: it.doctor, lines: [] };
    group.lines.push({ service: it.service, serviceName: savedItems[idx].serviceName, paymentItemId: savedItems[idx].id });
    byDoctor.set(it.doctor.id, group);
  });
  return [...byDoctor.values()];
};
