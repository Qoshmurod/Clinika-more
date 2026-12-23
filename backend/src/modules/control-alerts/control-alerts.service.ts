import { Injectable, Logger } from '@nestjs/common';
import { TelegramNotifier } from '../../common/notifications/telegram-notifier';
import { AuthUser } from '../../common/types/auth.types';
import { formatDateTime } from '../../common/utils/time.util';
import { SettingsService } from '../settings/settings.service';

/** What happened; each kind has its own headline in the message. */
export type ControlAlertKind =
  | 'PAYMENT_REFUND'
  | 'PAYMENT_CANCEL'
  | 'PAYMENT_DELETE'
  | 'PAYMENT_PRICE_CUT'
  | 'RESULT_DELETE'
  | 'RESULT_REVOKE'
  | 'ANALYZER_GAP'
  | 'INVENTORY_GAP'
  | 'REAGENT_WRITEOFF'
  | 'COUNT_CORRECTED'
  | 'NORM_CHANGED'
  | 'CONTROL_RUNS_LATE'
  | 'CONTROL_RUNS_CANCELLED'
  | 'STAGE_STOP_CHANGED'
  | 'REFERRAL_RECOUNTED'
  | 'SITE_TESTS_CHANGED'
  | 'CRITICAL_RESULT'
  | 'TEMPERATURE_OUT';

const HEADLINES: Record<ControlAlertKind, string> = {
  PAYMENT_REFUND: '💸 Pul qaytarildi',
  PAYMENT_CANCEL: '🚫 To‘lov bekor qilindi',
  PAYMENT_DELETE: '🗑 To‘lov o‘chirildi',
  PAYMENT_PRICE_CUT: '✂️ To‘lov summasi kamaytirildi',
  RESULT_DELETE: '🗑 Tahlil natijasi o‘chirildi',
  RESULT_REVOKE: '↩️ Tasdiqlangan natija qaytarib olindi',
  ANALYZER_GAP: '🔬 Analizator: ro‘yxatdan o‘tmagan tahlillar',
  INVENTORY_GAP: '📦 Inventarizatsiya: kamomad',
  REAGENT_WRITEOFF: '🧪 Reagent hisobdan chiqarildi',
  COUNT_CORRECTED: '✏️ Analizator hisoblagichi tuzatildi',
  NORM_CHANGED: '📐 Reagent sarfi me’yori o‘zgartirildi',
  CONTROL_RUNS_LATE: '🧫 O‘tgan kun uchun nazorat o‘lchovlari kiritildi',
  CONTROL_RUNS_CANCELLED: '↩️ Nazorat o‘lchovlari bekor qilindi',
  REFERRAL_RECOUNTED: '🚚 Boshqa laboratoriyaga yuborilgan tahlil: sarf qayta hisoblandi',
  STAGE_STOP_CHANGED: '🧫 Tahlil bosqichi belgisi o‘zgardi (sarf qayta hisoblandi)',
  SITE_TESTS_CHANGED: '🧫 Tashkilot namunasi tahlillari keyin o‘zgardi (sarf qayta hisoblandi)',
  CRITICAL_RESULT: '🚨 Kritik natija',
  TEMPERATURE_OUT: '🌡 Harorat ruxsat etilgan chegaradan chiqdi',
};

export interface ControlAlertFact {
  label: string;
  value: string | number | null | undefined;
}

/** "Husanov Qo‘shmurod (admin01)" */
export const actorText = (user: Pick<AuthUser, 'firstName' | 'lastName' | 'login'>): string =>
  `${[user.lastName, user.firstName].filter(Boolean).join(' ')} (${user.login})`;

/** The message body: headline, facts (empty ones skipped), who and when. Pure, for tests. */
export const controlAlertText = (kind: ControlAlertKind, facts: ControlAlertFact[], actor: string | null, at: string): string => {
  const lines = [HEADLINES[kind]];
  for (const f of facts) if (f.value !== null && f.value !== undefined && f.value !== '') lines.push(`${f.label}: ${f.value}`);
  if (actor) lines.push(`Kim: ${actor}`);
  lines.push(`Vaqt: ${at}`);
  return lines.join('\n');
};

/**
 * Instant messages to the security Telegram chat about actions that can hide money or reagent theft. Sent after the
 * change is committed and never blocks or fails it; off with the `suspiciousActionAlerts` setting or when the chat is
 * not configured.
 */
@Injectable()
export class ControlAlertsService {
  private readonly logger = new Logger(ControlAlertsService.name);

  constructor(
    private readonly telegram: TelegramNotifier,
    private readonly settings: SettingsService,
  ) {}

  /** Fire and forget. `force` sends even when suspicious-action alerts are off (reconciliation gaps have their own switches). */
  notify(kind: ControlAlertKind, facts: ControlAlertFact[], user: Pick<AuthUser, 'firstName' | 'lastName' | 'login'> | null, force = false): void {
    void this.send(kind, facts, user, force);
  }

  async send(kind: ControlAlertKind, facts: ControlAlertFact[], user: Pick<AuthUser, 'firstName' | 'lastName' | 'login'> | null, force = false): Promise<boolean> {
    try {
      const s = await this.settings.getAll();
      if (!force && !s.suspiciousActionAlerts) return false;
      const text = controlAlertText(kind, facts, user ? actorText(user) : null, formatDateTime(new Date(), s.timezone));
      const sent = await this.telegram.send(text);
      if (!sent) this.logger.warn(`Control alert ${kind} not sent (Telegram off or failed)`);
      return sent;
    } catch (err) {
      this.logger.warn(`Control alert ${kind} failed: ${(err as Error).message}`);
      return false;
    }
  }
}
