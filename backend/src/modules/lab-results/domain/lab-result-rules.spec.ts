import { Role } from '../../../common/constants/enums';
import { PermissionCode } from '../../../common/permissions/permissions.catalog';
import { canDeleteResult, canUploadResult, resultTitle, ResultActor } from './lab-result-rules';

const actor = (over: Partial<ResultActor> = {}): ResultActor => ({
  id: 'u1',
  role: Role.STAFF,
  doctorId: null,
  isSuperAdmin: false,
  permissions: [] as PermissionCode[],
  ...over,
});
const laborant = actor({ id: 'u2', role: Role.DOCTOR, doctorId: 'd1' });

describe('canUploadResult', () => {
  it('LAB_RESULTS_MANAGE → any visit, or none', () => {
    const staff = actor({ permissions: ['LAB_RESULTS_MANAGE'] });
    expect(canUploadResult(staff, { doctorId: 'd9' })).toBe(true);
    expect(canUploadResult(staff, null)).toBe(true);
  });

  it('super admin → yes', () => {
    expect(canUploadResult(actor({ role: Role.SUPER_ADMIN, isSuperAdmin: true }), null)).toBe(true);
  });

  it('doctor → only a visit of their own queue', () => {
    expect(canUploadResult(laborant, { doctorId: 'd1' })).toBe(true);
    expect(canUploadResult(laborant, { doctorId: 'd2' })).toBe(false);
    expect(canUploadResult(laborant, { doctorId: null })).toBe(false);
    expect(canUploadResult(laborant, null)).toBe(false);
  });

  it('view-only staff → no', () => {
    expect(canUploadResult(actor({ permissions: ['LAB_RESULTS_VIEW'] }), { doctorId: 'd1' })).toBe(false);
  });

  it('a doctor account without a doctor profile → no', () => {
    expect(canUploadResult(actor({ role: Role.DOCTOR, doctorId: null }), { doctorId: null })).toBe(false);
  });
});

describe('canDeleteResult', () => {
  it('the uploader → yes; another doctor → no', () => {
    expect(canDeleteResult(laborant, { createdById: 'u2' })).toBe(true);
    expect(canDeleteResult(laborant, { createdById: 'u3' })).toBe(false);
  });

  it('LAB_RESULTS_MANAGE → any result, also one whose uploader was deleted', () => {
    expect(canDeleteResult(actor({ permissions: ['LAB_RESULTS_MANAGE'] }), { createdById: null })).toBe(true);
  });

  it('no uploader recorded and no permission → no', () => {
    expect(canDeleteResult(laborant, { createdById: null })).toBe(false);
  });
});

describe('resultTitle', () => {
  it('a given title wins (trimmed)', () => {
    expect(resultTitle('  Qon tahlili  ', ['Siydik tahlili'], 'scan.pdf')).toBe('Qon tahlili');
  });

  it("else the visit's service names", () => {
    expect(resultTitle(null, ['Umumiy qon tahlili', ' Siydik tahlili '], 'scan.pdf')).toBe('Umumiy qon tahlili, Siydik tahlili');
  });

  it('else the file name without its extension', () => {
    expect(resultTitle(undefined, [], 'IMG_2031.jpg')).toBe('IMG_2031');
    expect(resultTitle('', [], '.pdf')).toBe('.pdf');
  });

  it('is cut to 200 characters', () => {
    expect(resultTitle(null, ['x'.repeat(150), 'y'.repeat(150)], 'a.pdf')).toHaveLength(200);
  });
});
