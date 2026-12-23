import { Injectable, Logger, OnApplicationBootstrap, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Subscription } from 'rxjs';
import { DataSource, IsNull, LessThan, MoreThan, Not } from 'typeorm';
import { runAsSystem, runInBranch } from '../../common/branch-scope/branch-scope';
import { AuditAction } from '../../common/constants/enums';
import { formatDate, timeInTz } from '../../common/utils/time.util';
import { AppConfig } from '../../config/configuration';
import { Appointment } from '../appointments/entities/appointment.entity';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { LabResultDelivery } from '../lab-results/entities/lab-result-delivery.entity';
import { LabResult } from '../lab-results/entities/lab-result.entity';
import { LabResultEvents } from '../lab-results/lab-result.events';
import { LabResultsService } from '../lab-results/lab-results.service';
import { DEFAULT_SETTINGS } from '../settings/settings.types';
import { SettingsService } from '../settings/settings.service';
import { deliveryOf, MAX_ATTEMPTS, mayText, reminderKey, retryAt, smsPhone, smsText } from './domain/sms-rules';
import { SmsMessage, SmsStatus } from './entities/sms-message.entity';
import { EskizClient } from './eskiz.client';

export interface SmsOverview {
  state: 'OFF' | 'TEST' | 'ON';
  /** Messages of the last 7 days. */
  sent: number;
  delivered: number;
  failed: number;
  queued: number;
  lastError: { at: Date; error: string } | null;
}

const TICK_MS = 15_000;
const PER_TICK = 20;
const HOUR_MS = 3_600_000;
/** A result notice that could not go out for this long is dropped: the patient has most likely come already. */
const RESULT_TTL_MS = 48 * HOUR_MS;
/** A visit is reminded once, a day before; ten minutes are left for the Telegram bot to do it first. */
const REMIND_BEFORE_MS = 24 * HOUR_MS - 10 * 60_000;
/** Too late to be useful after this. */
const REMIND_UNTIL_MS = 2 * HOUR_MS;
/** The worker died while sending. It is unknown whether the message went out, so it is not repeated. */
const STUCK_MS = 5 * 60_000;
const CHECK_EVERY_MS = 5 * 60_000;
const CHECK_FOR_MS = 24 * HOUR_MS;
const OVERVIEW_DAYS = 7;
/** The only kind of text a new Eskiz account may send before its contract. */
const TEST_TEXT = 'Bu Eskiz dan test';

type Ready = { phone: string; text: string } | { skip: string };

/**
 * SMS to patients through a queue in the database. Events only add a row; a timer sends it, so a request never waits
 * for the gateway. A message says that something is ready, never what it is.
 */
@Injectable()
export class SmsService implements OnApplicationBootstrap, OnModuleDestroy {
  private readonly logger = new Logger('Sms');
  private readonly config: AppConfig['sms'];
  private subscription: Subscription | null = null;
  private timer: NodeJS.Timeout | null = null;
  private running = false;

  constructor(
    config: ConfigService,
    private readonly dataSource: DataSource,
    private readonly gateway: EskizClient,
    private readonly settings: SettingsService,
    private readonly events: LabResultEvents,
    private readonly results: LabResultsService,
    private readonly audit: AuditService,
  ) {
    this.config = config.getOrThrow<AppConfig>('app').sms;
  }

  onApplicationBootstrap(): void {
    if (!this.gateway.configured) return;
    this.subscription = this.events.onCreated((id) => runAsSystem(() => this.resultReady(id)));
    if (process.env.NODE_ENV === 'test') return;
    this.timer = setInterval(() => void runAsSystem(() => this.tick()), Math.min(TICK_MS, Math.max(1, this.config.delaySeconds) * 1000)).unref();
  }

  onModuleDestroy(): void {
    this.subscription?.unsubscribe();
    if (this.timer) clearInterval(this.timer);
  }

  async overview(): Promise<SmsOverview> {
    const repo = this.dataSource.getRepository(SmsMessage);
    const since = new Date(Date.now() - OVERVIEW_DAYS * 24 * HOUR_MS);
    const rows = await repo.createQueryBuilder('m').select('m.status', 'status').addSelect('COUNT(*)::int', 'n').where('m.createdAt > :since', { since }).groupBy('m.status').getRawMany<{ status: SmsStatus; n: number }>();
    const count = (...statuses: SmsStatus[]) => rows.filter((r) => statuses.includes(r.status)).reduce((s, r) => s + r.n, 0);
    const last = await repo.findOne({ where: { status: 'FAILED', createdAt: MoreThan(since), error: Not(IsNull()) }, order: { updatedAt: 'DESC' } });
    return {
      state: !this.gateway.configured ? 'OFF' : this.config.testMode ? 'TEST' : 'ON',
      sent: count('SENT', 'DELIVERED'),
      delivered: count('DELIVERED'),
      failed: count('FAILED'),
      queued: count('QUEUED', 'SENDING'),
      lastError: last ? { at: last.updatedAt, error: last.error! } : null,
    };
  }

  /** A result was released, or its visit was paid. The short delay lets the Telegram bot deliver it first. */
  private async resultReady(resultId: string): Promise<void> {
    if (!(await this.settings.getAll()).smsResultReady) return;
    if ((await this.results.unpaid([resultId])).has(resultId)) return;
    const result = await this.dataSource.getRepository(LabResult).findOne({ where: { id: resultId, releasedAt: Not(IsNull()) }, select: { id: true, patientId: true } });
    if (!result) return;
    const now = Date.now();
    await this.dataSource
      .getRepository(SmsMessage)
      .createQueryBuilder()
      .insert()
      .values({ kind: 'RESULT_READY', dedupeKey: `result:${resultId}`, patientId: result.patientId, labResultId: resultId, sendAfter: new Date(now + this.config.delaySeconds * 1000), expiresAt: new Date(now + RESULT_TTL_MS) })
      .orIgnore()
      .execute();
  }

  /** Bookings whose reminder time has come. One made later than that needs none: the patient has just been told. */
  private async queueReminders(): Promise<void> {
    if (!(await this.settings.getAll()).smsAppointmentReminder) return;
    const now = Date.now();
    const visits = await this.dataSource
      .getRepository(Appointment)
      .createQueryBuilder('a')
      .select(['a.id', 'a.startsAt', 'a.patientId'])
      .where("a.status = 'BOOKED' AND a.startsAt BETWEEN :from AND :to", { from: new Date(now + REMIND_UNTIL_MS), to: new Date(now + REMIND_BEFORE_MS) })
      .andWhere("a.createdAt < a.startsAt - interval '24 hours'")
      .andWhere('NOT EXISTS (SELECT 1 FROM sms_messages m WHERE m.appointment_id = a.id AND m.dedupe_key LIKE \'%:\' || ROUND(EXTRACT(EPOCH FROM a.starts_at) * 1000)::bigint)')
      .getMany();
    if (!visits.length) return;
    await this.dataSource
      .getRepository(SmsMessage)
      .createQueryBuilder()
      .insert()
      .values(
        visits.map((a) => ({
          kind: 'APPOINTMENT_REMINDER' as const,
          dedupeKey: reminderKey(a.id, a.startsAt),
          patientId: a.patientId,
          appointmentId: a.id,
          sendAfter: new Date(now),
          expiresAt: new Date(a.startsAt.getTime() - REMIND_UNTIL_MS),
        })),
      )
      .orIgnore()
      .execute();
  }

  private async tick(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      await this.closeStuck();
      await this.queueReminders();
      if (mayText(new Date(), await this.settings.getTimezone())) {
        for (let i = 0; i < PER_TICK; i += 1) {
          const message = await this.claim();
          if (!message) break;
          // The text carries the name and phone of the patient's own branch
          await runInBranch(message.branchId, () => this.process(message));
        }
      }
      await this.checkDeliveries();
    } catch (err) {
      this.logger.warn(`SMS queue: ${(err as Error).message}`);
    } finally {
      this.running = false;
    }
  }

  private async closeStuck(): Promise<void> {
    const repo = this.dataSource.getRepository(SmsMessage);
    await repo.update({ status: 'SENDING', updatedAt: LessThan(new Date(Date.now() - STUCK_MS)) }, { status: 'FAILED', error: 'Interrupted: it is unknown whether the message was sent' });
    await repo.update({ status: 'QUEUED', expiresAt: LessThan(new Date()) }, { status: 'CANCELLED', error: 'EXPIRED' });
  }

  /** Takes the next due message. Two running copies of the app never take the same one. */
  private async claim(): Promise<SmsMessage | null> {
    const [rows] = await this.dataSource.query<[{ id: string }[], number]>(
      `UPDATE sms_messages SET status = 'SENDING', attempts = attempts + 1, updated_at = now()
        WHERE id = (SELECT id FROM sms_messages WHERE status = 'QUEUED' AND send_after <= now() ORDER BY send_after, id LIMIT 1 FOR UPDATE SKIP LOCKED)
        RETURNING id`,
    );
    return rows.length ? this.dataSource.getRepository(SmsMessage).findOneByOrFail({ id: rows[0].id }) : null;
  }

  private async process(message: SmsMessage): Promise<void> {
    const repo = this.dataSource.getRepository(SmsMessage);
    const ready = await this.prepare(message);
    if ('skip' in ready) {
      await repo.update(message.id, { status: 'CANCELLED', error: ready.skip });
      return;
    }
    const isTest = this.config.testMode;
    const phone = isTest ? smsPhone(this.config.testPhone) : ready.phone;
    const text = isTest ? TEST_TEXT : ready.text;
    if (!phone) {
      await repo.update(message.id, { status: 'CANCELLED', isTest, error: 'TEST_MODE' });
      return;
    }
    // Several results at once are one message
    if (message.kind === 'RESULT_READY' && message.patientId) await repo.update({ status: 'QUEUED', kind: message.kind, patientId: message.patientId }, { status: 'CANCELLED', error: 'MERGED' });
    await repo.update(message.id, { phone, text, isTest });
    const outcome = await this.gateway.send(phone, text);
    if (outcome.kind === 'retry' && message.attempts < MAX_ATTEMPTS) {
      await repo.update(message.id, { status: 'QUEUED', error: outcome.error, sendAfter: retryAt(new Date(), message.attempts) });
      return;
    }
    const sent = outcome.kind === 'sent';
    await repo.update(message.id, sent ? { status: 'SENT', providerId: outcome.id, sentAt: new Date(), error: null } : { status: 'FAILED', error: outcome.error });
    if (!sent) this.logger.warn(`SMS ${message.id} not sent: ${outcome.error}`);
    await this.audit.log({
      userId: null,
      action: AuditAction.CREATE,
      module: AUDIT_MODULES.PATIENTS,
      entity: 'SmsMessage',
      entityId: message.id,
      newValue: { kind: message.kind, patientId: message.patientId, sent, test: isTest, ...(sent ? {} : { error: outcome.error }) },
      description: `SMS ${message.kind} ${sent ? 'sent' : 'not sent'}${isTest ? ' (TEST)' : ''}`,
      meta: undefined,
    });
  }

  /** Checks again at the moment of sending: minutes or a night may have passed since the event. */
  private prepare(message: SmsMessage): Promise<Ready> {
    return message.kind === 'RESULT_READY' ? this.prepareResult(message) : this.prepareReminder(message);
  }

  private async prepareResult(message: SmsMessage): Promise<Ready> {
    const s = await this.settings.getAll();
    if (!s.smsResultReady) return { skip: 'SWITCHED_OFF' };
    const result = message.labResultId ? await this.dataSource.getRepository(LabResult).findOne({ where: { id: message.labResultId }, relations: { patient: true } }) : null;
    if (!result?.releasedAt || !result.patient) return { skip: 'RESULT_GONE' };
    if ((await this.results.unpaid([result.id])).has(result.id)) return { skip: 'UNPAID' };
    if (await this.dataSource.getRepository(LabResultDelivery).exists({ where: { labResultId: result.id, sentAt: Not(IsNull()) } })) return { skip: 'TELEGRAM' };
    const phone = smsPhone(result.patient.phone);
    if (!phone) return { skip: 'NO_PHONE' };
    return { phone, text: smsText(s.smsResultText.trim() || DEFAULT_SETTINGS.smsResultText, { clinic: s.hospitalName, phone: s.phone }) };
  }

  private async prepareReminder(message: SmsMessage): Promise<Ready> {
    const s = await this.settings.getAll();
    if (!s.smsAppointmentReminder) return { skip: 'SWITCHED_OFF' };
    const visit = message.appointmentId ? await this.dataSource.getRepository(Appointment).findOneBy({ id: message.appointmentId }) : null;
    if (visit?.status !== 'BOOKED' || reminderKey(visit.id, visit.startsAt) !== message.dedupeKey) return { skip: 'APPOINTMENT_CHANGED' };
    const told = await this.dataSource.query<unknown[]>("SELECT 1 FROM appointment_reminders WHERE appointment_id = $1 AND kind = 'DAY' AND starts_at = $2 AND sent_at IS NOT NULL", [visit.id, visit.startsAt]);
    if (told.length) return { skip: 'TELEGRAM' };
    const phone = smsPhone(visit.contactPhone);
    if (!phone) return { skip: 'NO_PHONE' };
    const values = { clinic: s.hospitalName, phone: s.phone, date: formatDate(visit.startsAt, s.timezone), time: timeInTz(s.timezone, visit.startsAt) };
    return { phone, text: smsText(s.smsReminderText.trim() || DEFAULT_SETTINGS.smsReminderText, values) };
  }

  private async checkDeliveries(): Promise<void> {
    const repo = this.dataSource.getRepository(SmsMessage);
    const now = Date.now();
    const due = await repo
      .createQueryBuilder('m')
      .where("m.status = 'SENT' AND m.providerId IS NOT NULL AND m.sentAt > :since", { since: new Date(now - CHECK_FOR_MS) })
      .andWhere('COALESCE(m.checkedAt, m.sentAt) < :before', { before: new Date(now - Math.min(CHECK_EVERY_MS, this.config.delaySeconds * 1000)) })
      .orderBy('m.checkedAt', 'ASC', 'NULLS FIRST')
      .limit(PER_TICK)
      .getMany();
    for (const m of due) {
      const providerStatus = await this.gateway.status(m.providerId!);
      const delivery = providerStatus ? deliveryOf(providerStatus) : null;
      await repo.update(m.id, { checkedAt: new Date(), ...(providerStatus ? { providerStatus } : {}), ...(delivery ? { status: delivery } : {}), ...(delivery === 'FAILED' ? { error: providerStatus } : {}) });
    }
  }
}
