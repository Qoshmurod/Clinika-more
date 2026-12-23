import type { PermissionCode } from '../../../common/permissions/permissions.catalog';
import { canReadVisit, recordScopeOf } from './record-access';

const user = (permissions: PermissionCode[], doctorId: string | null = null, paymentDepartments: string[] = []) => ({ isSuperAdmin: false, permissions, doctorId, paymentDepartments });
const visit = { doctorId: 'doc', departmentId: 'dep' };

describe('medical record access', () => {
  it('is closed without a code, whatever else the user may do with patients', () => {
    expect(recordScopeOf(user(['PATIENTS_VIEW', 'APPOINTMENTS_MANAGE'], null, ['dep']), [])).toBeNull();
  });

  it('the view code opens only the departments of the user', () => {
    expect(canReadVisit(recordScopeOf(user(['MEDICAL_RECORDS_VIEW'], null, ['dep']), [])!, visit)).toBe(true);
    expect(canReadVisit(recordScopeOf(user(['MEDICAL_RECORDS_VIEW'], null, ['other']), [])!, visit)).toBe(false);
    expect(canReadVisit(recordScopeOf(user(['MEDICAL_RECORDS_VIEW']), [])!, visit)).toBe(false);
  });

  it('a doctor reads their own visits and those of their department', () => {
    expect(canReadVisit(recordScopeOf(user([], 'doc'), [])!, visit)).toBe(true);
    expect(canReadVisit(recordScopeOf(user([], 'colleague'), ['dep'])!, visit)).toBe(true);
    expect(canReadVisit(recordScopeOf(user([], 'stranger'), ['other'])!, visit)).toBe(false);
  });

  it('payment departments mean nothing without the view code', () => {
    expect(canReadVisit(recordScopeOf(user([], 'stranger', ['dep']), [])!, visit)).toBe(false);
  });

  it('view-all and the super admin read every department', () => {
    expect(canReadVisit(recordScopeOf(user(['MEDICAL_RECORDS_VIEW_ALL']), [])!, visit)).toBe(true);
    expect(canReadVisit(recordScopeOf({ ...user([]), isSuperAdmin: true }, [])!, visit)).toBe(true);
  });
});
