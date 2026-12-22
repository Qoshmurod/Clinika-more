import { Role } from '../../../common/constants/enums';
import { approverAllowed, canApproveReports, canEnterReport, commandAllowed } from './report-rules';

const staff = { id: 'u1', role: Role.STAFF, doctorId: null, isSuperAdmin: false, permissions: [] as never[] };

describe('report rules', () => {
  it('lets a doctor enter only for their own visit', () => {
    const doctor = { ...staff, role: Role.DOCTOR, doctorId: 'd1' };
    expect(canEnterReport(doctor, { doctorId: 'd1' })).toBe(true);
    expect(canEnterReport(doctor, { doctorId: 'd2' })).toBe(false);
    expect(canEnterReport(doctor, null)).toBe(false);
    expect(canEnterReport({ ...staff, permissions: ['LAB_REPORTS_ENTER'] as never[] }, null)).toBe(true);
  });

  it('needs LAB_REPORTS_APPROVE and a second person', () => {
    expect(canApproveReports(staff)).toBe(false);
    expect(canApproveReports({ ...staff, permissions: ['LAB_REPORTS_APPROVE'] as never[] })).toBe(true);
    expect(approverAllowed(staff, 'u1')).toBe(false);
    expect(approverAllowed(staff, 'u2')).toBe(true);
    expect(approverAllowed({ ...staff, isSuperAdmin: true }, 'u1')).toBe(true);
  });

  it('allows commands only from the right status', () => {
    expect(commandAllowed('DRAFT', 'save')).toBe(true);
    expect(commandAllowed('SUBMITTED', 'save')).toBe(false);
    expect(commandAllowed('SUBMITTED', 'approve')).toBe(true);
    expect(commandAllowed('DRAFT', 'approve')).toBe(false);
    expect(commandAllowed('APPROVED', 'revoke')).toBe(true);
    expect(commandAllowed('APPROVED', 'delete')).toBe(false);
  });
});
