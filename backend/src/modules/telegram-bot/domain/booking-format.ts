import { formatInTimeZone } from 'date-fns-tz';
import type { AppointmentView } from '../../appointments/appointments.service';
import { botText } from '../bot.texts';
import type { BotLang } from '../entities/telegram-chat.entity';

const WEEKDAYS: Record<BotLang, readonly string[]> = {
  uz: ['dushanba', 'seshanba', 'chorshanba', 'payshanba', 'juma', 'shanba', 'yakshanba'],
  ru: ['понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота', 'воскресенье'],
};

/** "23.12.2026, chorshanba" for a calendar day (YYYY-MM-DD). */
export const dayLabel = (lang: BotLang | null, day: string): string => {
  const [y, m, d] = day.split('-');
  const weekday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
  return `${d}.${m}.${y}, ${WEEKDAYS[lang ?? 'uz'][weekday]}`;
};

export const whenLabel = (lang: BotLang | null, at: Date, tz: string): string =>
  `${dayLabel(lang, formatInTimeZone(at, tz, 'yyyy-MM-dd'))}, ${formatInTimeZone(at, tz, 'HH:mm')}`;

/** `place` is the branch, given only when the clinic has several (`BranchDirectory.placeOf`). */
export const bookingCard = (lang: BotLang | null, a: Pick<AppointmentView, 'doctor' | 'startsAt' | 'contactName'>, tz: string, place: string | null = null): string =>
  (place ? `📍 ${place}\n` : '') +
  botText(lang, 'bookingCard', { doctor: a.doctor.name, specialty: a.doctor.specialty, when: whenLabel(lang, a.startsAt, tz), room: a.doctor.roomNumber, name: a.contactName });

/** "Karimov Aziz" → tidy name; null when it is not a last name and a first name. */
export const parsePersonName = (text: string): string | null => {
  const name = text.trim().replace(/\s+/g, ' ');
  return name.length <= 100 && /^[\p{L}'’‘ʻʼ`-]{2,}( [\p{L}'’‘ʻʼ`-]{2,}){1,3}$/u.test(name) ? name : null;
};
