import { staffSettings } from './settings-view';
import { DEFAULT_SETTINGS, SETTING_KEYS } from './settings.types';

describe('staffSettings', () => {
  it('gives staff only what their pages show', () => {
    expect(Object.keys(staffSettings(DEFAULT_SETTINGS)).sort()).toEqual([
      'address', 'announcementLanguage', 'contactPanel', 'currency', 'hospitalName', 'idleTimeoutMinutes', 'logo', 'phone',
      'receiptValidityDays', 'timezone', 'voiceAnnouncements', 'workingHours',
    ]);
  });

  it.each(['requisites', 'stamp', 'suspiciousActionAlerts', 'analyzerGapTolerance', 'inventoryGapAlertPercent', 'reagentTwoPersonControl'])(
    'keeps %s for super admins',
    (key) => {
      expect(SETTING_KEYS).toContain(key);
      expect(staffSettings(DEFAULT_SETTINGS)).not.toHaveProperty(key);
    },
  );
});
