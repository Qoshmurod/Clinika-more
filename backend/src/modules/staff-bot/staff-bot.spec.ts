import { Role } from '../../common/constants/enums';
import { PermissionCode } from '../../common/permissions/permissions.catalog';
import { AuthUser } from '../../common/types/auth.types';
import { joinWithin } from '../patient-bot/bot-conversation';
import { hearsCritical, sectionsOf } from './domain/staff-sections';
import { STAFF_BUTTONS, StaffButton, staffButtonOf, staffText } from './staff-bot.texts';

const user = (permissions: PermissionCode[], over: Partial<AuthUser> = {}): AuthUser => ({
  id: 'u', login: 'u', role: Role.STAFF, firstName: 'A', lastName: 'B', mustChangePassword: false, branchId: 'b1',
  doctorId: null, isSuperAdmin: false, permissions, grantable: [], roleId: null, roleName: null, ...over,
});

describe('staff bot', () => {
  it('recognises every button in both languages and leaves no placeholder', () => {
    for (const button of Object.keys(STAFF_BUTTONS) as StaffButton[]) {
      for (const lang of ['uz', 'ru'] as const) expect(staffButtonOf(staffText(lang, STAFF_BUTTONS[button]))).toBe(button);
    }
    expect(staffButtonOf('Salom')).toBeNull();
    expect(staffText('uz', 'critical', { reference: 'L-7' })).toContain('L-7');
  });

  it('shows only what the employee may open', () => {
    expect(sectionsOf(user([]))).toEqual([]);
    expect(sectionsOf(user([], { doctorId: 'd1', role: Role.DOCTOR }))).toEqual(['queue', 'bookings']);
    expect(sectionsOf(user(['REPORTS_DAILY', 'REAGENTS_VIEW']))).toEqual(['report', 'reagents']);
  });

  it('tells about a critical result only inside the branch, to those who acknowledge it or treat the patient', () => {
    const alert = { branchId: 'b1', doctorId: 'd1' };
    expect(hearsCritical(user(['LAB_CRITICAL_ACKNOWLEDGE']), alert)).toBe(true);
    expect(hearsCritical(user(['LAB_CRITICAL_ACKNOWLEDGE'], { branchId: 'b2' }), alert)).toBe(false);
    expect(hearsCritical(user(['LAB_CRITICAL_ACKNOWLEDGE'], { branchId: null }), alert)).toBe(true);
    expect(hearsCritical(user([], { doctorId: 'd1' }), alert)).toBe(true);
    expect(hearsCritical(user([], { doctorId: 'd2' }), alert)).toBe(false);
    expect(hearsCritical(user([]), { branchId: 'b1', doctorId: null })).toBe(false);
  });

  it('joins cards within the length limit', () => {
    expect(joinWithin(['aa', 'bb', 'cc'], 6)).toEqual(['aa\n\nbb', 'cc']);
    expect(joinWithin([], 6)).toEqual([]);
  });
});
