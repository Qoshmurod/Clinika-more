import { SettingsService } from '../settings/settings.service';
import { Injectable } from '@nestjs/common';
import { DataSource, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { LabResultDelivery } from '../lab-results/entities/lab-result-delivery.entity';
import { LabResult } from '../lab-results/entities/lab-result.entity';
import { Patient } from '../patients/entities/patient.entity';
import { LabResultsService } from '../lab-results/lab-results.service';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { canonicalPhone, phoneTail, samePhone } from '../../common/utils/phone.util';
import { matchByName } from './domain/search-query';
import { BotLang, TelegramChat } from './entities/telegram-chat.entity';

export interface BotPatient {
  id: string;
  patientCode: string;
  firstName: string;
  lastName: string;
  middleName: string | null;
}

export interface BotResultRow {
  id: string;
  patientId: string;
  title: string;
  createdAt: Date;
  patient: BotPatient;
}

export interface BotResultFile extends BotResultRow {
  note: string | null;
  fileName: string;
  fileMime: string;
  data: Buffer;
}

/** How a chat reached a patient's results — written to the audit log. A search only opens a patient whose phone is the chat's verified number. */
export type AccessMethod = 'name-search';

/** Patient → its 9-digit phone tail in SQL (same rule as the registrar's phone search). */
const PHONE_TAIL_SQL = "right(regexp_replace(p.phone, '\\D', '', 'g'), 9)";
const PATIENT_FIELDS = ['p.id', 'p.patientCode', 'p.firstName', 'p.lastName', 'p.middleName'];

/** Database side of the Telegram bot: chats, patient lookups, results, deliveries, audit. */
@Injectable()
export class BotDataService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly labResults: LabResultsService,
    private readonly notifier: TelegramNotifier,
    private readonly settings: SettingsService,
  ) {}

  /** WHERE part for `r` (lab_results): paid visits only when results require payment (same rule as `UNPAID_RESULT_SQL`). */
  private async paidOnly(): Promise<string> {
    if (!(await this.settings.getAll()).resultsRequirePayment) return 'TRUE';
    return `(NOT r.requires_payment OR EXISTS (
      SELECT 1 FROM queue_tickets pt LEFT JOIN payments pp ON pp.id = pt.payment_id AND pp.deleted_at IS NULL
       WHERE pt.id = r.queue_ticket_id
         AND (pt.contract_usage_id IS NOT NULL OR pp.status = 'PAID'
              OR (pp.status IN ('PARTIALLY_PAID', 'UNPAID') AND (pp.contract_id IS NOT NULL OR pp.patient_contract_id IS NOT NULL)))))`;
  }

  // ---- patient feedback (1-5 stars after a delivered result) ----

  /** At most one rating request a day per chat. */
  async feedbackAskedRecently(chatDbId: string): Promise<boolean> {
    const [row] = await this.dataSource.query<{ asked: boolean }[]>(
      `SELECT EXISTS (SELECT 1 FROM patient_feedback WHERE telegram_chat_id = $1 AND asked_at > now() - interval '24 hours') AS asked`,
      [chatDbId],
    );
    return row.asked;
  }

  /** Remembers that this chat was asked about this result; false when it already was. */
  async recordFeedbackAsk(resultId: string, chatDbId: string, patientId: string, title: string): Promise<boolean> {
    const rows = await this.dataSource.query<{ id: string }[]>(
      `INSERT INTO patient_feedback (lab_result_id, telegram_chat_id, patient_id, result_title, asked_at)
       VALUES ($1, $2, $3, $4, now()) ON CONFLICT (lab_result_id, telegram_chat_id) DO NOTHING RETURNING id`,
      [resultId, chatDbId, patientId, title.slice(0, 200)],
    );
    return rows.length > 0;
  }

  /** Stores (or changes) the stars; null when this chat was never asked about the result. Low ratings alert the admin chat. */
  async rateFeedback(resultId: string, chatDbId: string, rating: number): Promise<string | null> {
    const res = await this.dataSource.query(
      `UPDATE patient_feedback f SET rating = $3, rated_at = now()
         FROM patient_feedback old LEFT JOIN patients p ON p.id = old.patient_id
        WHERE f.id = old.id AND f.lab_result_id = $1 AND f.telegram_chat_id = $2
        RETURNING f.id, old.rating AS before, f.result_title AS title, p.patient_code AS code`,
      [resultId, chatDbId, rating],
    );
    const rows = (Array.isArray(res[0]) ? res[0] : res) as { id: string; before: number | null; title: string | null; code: string | null }[];
    const row = rows[0];
    if (!row) return null;
    if (rating <= 2 && row.before !== rating) {
      await this.notifier.send(`⚠️ Bemor past baho qo‘ydi: ${'⭐'.repeat(rating)} (${rating}/5)
Bemor: ${row.code ?? '—'}
Natija: ${row.title ?? '—'}`);
    }
    return row.id;
  }

  /** The comment after the stars (only on this chat's own feedback row). */
  async commentFeedback(feedbackId: string, chatDbId: string, text: string): Promise<boolean> {
    const res = await this.dataSource.query(
      `UPDATE patient_feedback f SET comment = $3, commented_at = now()
         FROM patient_feedback old LEFT JOIN patients p ON p.id = old.patient_id
        WHERE f.id = old.id AND f.id = $1 AND f.telegram_chat_id = $2
        RETURNING f.rating, f.result_title AS title, p.patient_code AS code`,
      [feedbackId, chatDbId, text.slice(0, 1000)],
    );
    const rows = (Array.isArray(res[0]) ? res[0] : res) as { rating: number | null; title: string | null; code: string | null }[];
    const row = rows[0];
    if (!row) return false;
    if (row.rating != null && row.rating <= 2) {
      await this.notifier.send(`💬 Past baho izohi (${row.rating}/5), bemor ${row.code ?? '—'}, «${row.title ?? '—'}»:
${text.slice(0, 1000)}`);
    }
    return true;
  }

  /** The chat row of a Telegram user (created on first contact); refreshes username, chat id and activity. */
  async touchChat(from: { id: number; username?: string }, chatId: number): Promise<TelegramChat> {
    const repo = this.dataSource.getRepository(TelegramChat);
    const existing = await repo.findOne({ where: { telegramUserId: from.id } });
    if (!existing) {
      await repo.createQueryBuilder().insert().values({ telegramUserId: from.id, chatId, username: from.username ?? null }).orIgnore().execute();
      return repo.findOneOrFail({ where: { telegramUserId: from.id } });
    }
    existing.chatId = chatId;
    existing.username = from.username ?? null;
    existing.isActive = true;
    existing.lastSeenAt = new Date();
    return repo.save(existing);
  }

  async setLanguage(chat: TelegramChat, language: BotLang): Promise<void> {
    chat.language = language;
    await this.dataSource.getRepository(TelegramChat).update(chat.id, { language });
  }

  /** Stores the verified own number and returns the patients registered with it. */
  async verifyPhone(chat: TelegramChat, phone: string): Promise<BotPatient[]> {
    chat.phone = `+${canonicalPhone(phone)}`;
    chat.phoneTail = phoneTail(phone);
    chat.verifiedAt = new Date();
    await this.dataSource.getRepository(TelegramChat).update(chat.id, { phone: chat.phone, phoneTail: chat.phoneTail, verifiedAt: chat.verifiedAt });
    return this.patientsByPhone(chat.phone);
  }

  async unlink(chat: TelegramChat): Promise<void> {
    chat.phone = null;
    chat.phoneTail = null;
    chat.verifiedAt = null;
    await this.dataSource.getRepository(TelegramChat).update(chat.id, { phone: null, phoneTail: null, verifiedAt: null });
  }

  async markInactive(chatId: string): Promise<void> {
    await this.dataSource.getRepository(TelegramChat).update(chatId, { isActive: false });
  }

  /**
   * Patients whose CURRENT phone is this number (a family can share one). The 9-digit tail narrows in SQL; the full
   * number (with its country code) decides, so a foreign number sharing the last 9 digits never matches.
   */
  async patientsByPhone(phone: string | null): Promise<BotPatient[]> {
    const tail = phoneTail(phone);
    if (!phone || tail.length !== 9) return [];
    const rows = await this.dataSource
      .getRepository(Patient)
      .createQueryBuilder('p')
      .select([...PATIENT_FIELDS, 'p.phone'])
      // the ORM cannot express the digits-only normalisation; parameterised
      .where(`${PHONE_TAIL_SQL} = :tail`, { tail })
      .orderBy('p.lastName')
      .addOrderBy('p.firstName')
      .getMany();
    return rows.filter((p) => samePhone(p.phone, phone)).map(({ id, patientCode, firstName, lastName, middleName }) => ({ id, patientCode, firstName, lastName, middleName }));
  }

  /**
   * Patients born in `year` whose names match `words` AND whose current phone is this chat's verified number.
   * Someone who only knows a name and a birth year gets nothing: the number must be their own (shared via Telegram).
   */
  async patientsByNameAndPhone(words: string[], year: number, phone: string | null): Promise<BotPatient[]> {
    const tail = phoneTail(phone);
    if (!phone || tail.length !== 9) return [];
    // Start from the phone (a handful of rows), not from the birth year (thousands).
    const rows = await this.dataSource
      .getRepository(Patient)
      .createQueryBuilder('p')
      .select([...PATIENT_FIELDS, 'p.phone'])
      .where(`${PHONE_TAIL_SQL} = :tail`, { tail })
      .andWhere('p.birthDate >= :from AND p.birthDate < :to', { from: `${year}-01-01`, to: `${year + 1}-01-01` })
      .getMany();
    const own = rows
      .filter((p) => samePhone(p.phone, phone))
      .map(({ id, patientCode, firstName, lastName, middleName }) => ({ id, patientCode, firstName, lastName, middleName }));
    return matchByName(own, words);
  }

  /** Of `ids`, those whose current phone is `phone` (rechecked on every file request). */
  async patientsWithPhone(ids: string[], phone: string | null): Promise<string[]> {
    if (!ids.length || !phone) return [];
    const rows = await this.dataSource.getRepository(Patient).createQueryBuilder('p').select(['p.id', 'p.phone']).where({ id: In(ids) }).getMany();
    return rows.filter((p) => samePhone(p.phone, phone)).map((p) => p.id);
  }

  /** Newest first, `limit` rows from `offset`, plus the total. */
  async results(patientIds: string[], offset: number, limit: number): Promise<{ rows: BotResultRow[]; total: number }> {
    if (!patientIds.length) return { rows: [], total: 0 };
    const [rows, total] = await this.dataSource
      .getRepository(LabResult)
      .createQueryBuilder('r')
      .innerJoin('r.patient', 'p')
      .addSelect(PATIENT_FIELDS)
      .where({ patientId: In(patientIds) })
      .andWhere('r.releasedAt IS NOT NULL')
      .andWhere(await this.paidOnly())
      .orderBy('r.createdAt', 'DESC')
      .addOrderBy('r.id', 'DESC')
      .skip(offset)
      .take(limit)
      .getManyAndCount();
    return { rows: rows.map((r) => ({ id: r.id, patientId: r.patientId, title: r.title, createdAt: r.createdAt, patient: r.patient! })), total };
  }

  async resultFile(resultId: string): Promise<BotResultFile | null> {
    const r = await this.dataSource
      .getRepository(LabResult)
      .createQueryBuilder('r')
      .addSelect('r.fileData')
      .innerJoin('r.patient', 'p')
      .addSelect(PATIENT_FIELDS)
      .where('r.id = :resultId', { resultId })
      .andWhere('r.releasedAt IS NOT NULL')
      .andWhere(await this.paidOnly())
      .getOne();
    if (!r?.fileData) return null;
    const file = await this.labResults.handOut(r, { name: r.fileName, mime: r.fileMime, data: r.fileData });
    return {
      id: r.id,
      patientId: r.patientId,
      title: r.title,
      createdAt: r.createdAt,
      patient: r.patient!,
      note: r.note,
      fileName: file.name,
      fileMime: file.mime,
      data: file.data,
    };
  }

  /** Active chats whose verified number is this one. */
  async chatsForPhone(phone: string): Promise<TelegramChat[]> {
    const tail = phoneTail(phone);
    if (tail.length !== 9) return [];
    const chats = await this.dataSource.getRepository(TelegramChat).find({ where: { phoneTail: tail, isActive: true } });
    return chats.filter((c) => samePhone(c.phone, phone));
  }

  /** Active chats verified with the patient's current phone, and the patient's name for the message. */
  async chatsForPatient(patientId: string): Promise<{ chats: TelegramChat[]; patientName: string }> {
    const patient = await this.dataSource.getRepository(Patient).findOne({ where: { id: patientId }, select: { id: true, phone: true, firstName: true, lastName: true } });
    const tail = phoneTail(patient?.phone ?? null);
    if (!patient || tail.length !== 9) return { chats: [], patientName: '' };
    const chats = await this.dataSource.getRepository(TelegramChat).find({ where: { phoneTail: tail, isActive: true } });
    return { chats: chats.filter((c) => samePhone(c.phone, patient.phone)), patientName: `${patient.firstName} ${patient.lastName}`.trim() };
  }

  /** Active chats verified with the result's patient's current phone. */
  async chatsForResult(resultId: string): Promise<TelegramChat[]> {
    const result = await this.dataSource.getRepository(LabResult).findOne({ where: { id: resultId }, relations: { patient: true } });
    const phone = result?.patient?.phone ?? null;
    const tail = phoneTail(phone);
    if (tail.length !== 9) return [];
    const chats = await this.dataSource.getRepository(TelegramChat).find({ where: { phoneTail: tail, isActive: true } });
    return chats.filter((c) => samePhone(c.phone, phone));
  }

  /** Reserves the (result, chat) pair; false when it was already sent / attempted there. */
  async claimDelivery(resultId: string, chatId: string): Promise<boolean> {
    const res = await this.dataSource
      .getRepository(LabResultDelivery)
      .createQueryBuilder()
      .insert()
      .values({ labResultId: resultId, telegramChatId: chatId })
      .orIgnore()
      .returning(['id'])
      .execute();
    return res.raw.length > 0;
  }

  async finishDelivery(resultId: string, chatId: string, outcome: { messageIds: number[] } | { error: string }): Promise<void> {
    const values = 'error' in outcome ? { error: outcome.error.slice(0, 500) } : { messageIds: outcome.messageIds, sentAt: new Date(), error: null };
    await this.dataSource.getRepository(LabResultDelivery).update({ labResultId: resultId, telegramChatId: chatId }, values);
  }

  /** One audit row per patient opened by a name search (the phone was verified). */
  async auditSearch(chat: TelegramChat, method: AccessMethod, patients: BotPatient[]): Promise<void> {
    for (const p of patients) {
      await this.audit.log({
        userId: null,
        action: AuditAction.BOT_ACCESS,
        module: AUDIT_MODULES.TELEGRAM_BOT,
        entity: 'Patient',
        entityId: p.id,
        newValue: { patientCode: p.patientCode, method, telegramUserId: chat.telegramUserId, telegramUsername: chat.username },
        description: `Telegram bot ${method}: ${p.patientCode} found by Telegram user ${chat.telegramUserId}${chat.username ? ` (@${chat.username})` : ''}`,
      });
    }
  }

  async auditFileSent(chat: TelegramChat, method: AccessMethod, file: BotResultFile): Promise<void> {
    await this.audit.log({
      userId: null,
      action: AuditAction.BOT_ACCESS,
      module: AUDIT_MODULES.TELEGRAM_BOT,
      entity: 'LabResult',
      entityId: file.id,
      newValue: { patientCode: file.patient.patientCode, title: file.title, method, telegramUserId: chat.telegramUserId, telegramUsername: chat.username },
      description: `Telegram bot ${method}: result "${file.title}" of ${file.patient.patientCode} sent to Telegram user ${chat.telegramUserId}`,
    });
  }
}
