import { PublicSettings, SystemSettings } from './settings.types';

export type StaffSettings = PublicSettings & Pick<SystemSettings, 'contactPanel' | 'workingHours' | 'receiptValidityDays'>;

/** Subset shown on the login page, kiosk and queue screen. */
export const publicSettings = (s: SystemSettings): PublicSettings => ({
  hospitalName: s.hospitalName,
  logo: s.logo,
  phone: s.phone,
  address: s.address,
  currency: s.currency,
  timezone: s.timezone,
  voiceAnnouncements: s.voiceAnnouncements,
  announcementLanguage: s.announcementLanguage,
  idleTimeoutMinutes: s.idleTimeoutMinutes,
});

/** What a logged-in account that is not a super admin gets. An allow-list: a new setting stays internal by default. */
export const staffSettings = (s: SystemSettings): StaffSettings => ({
  ...publicSettings(s),
  contactPanel: s.contactPanel,
  workingHours: s.workingHours,
  receiptValidityDays: s.receiptValidityDays,
});
