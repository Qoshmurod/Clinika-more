import { Role } from '../../common/constants/enums';
import { roomsFor } from './realtime-rooms';

describe('roomsFor (M9)', () => {
  it('a DOCTOR account joins its user, permission and doctor rooms', () => {
    expect(roomsFor({ id: 'u1', role: Role.DOCTOR, branchId: 'b1', doctor: { id: 'd1' } }, ['APPOINTMENTS_VIEW'])).toEqual([
      'user:u1',
      'perm:APPOINTMENTS_VIEW:b1',
      'doctor:d1',
    ]);
  });

  it('a non-doctor account never joins doctor:<id>, even with a leftover doctor profile row', () => {
    expect(roomsFor({ id: 'u2', role: Role.STAFF, branchId: 'b1', doctor: { id: 'd2' } }, ['PAYMENTS_VIEW'])).toEqual(['user:u2', 'perm:PAYMENTS_VIEW:b1']);
    expect(roomsFor({ id: 'u3', role: Role.SUPER_ADMIN, branchId: null, doctor: { id: 'd3' } }, [])).toEqual(['user:u3']);
  });

  it('a doctor account without a profile joins no doctor room', () => {
    expect(roomsFor({ id: 'u4', role: Role.DOCTOR, branchId: 'b1', doctor: null }, [])).toEqual(['user:u4']);
  });

  it('the head office hears every branch', () => {
    expect(roomsFor({ id: 'u5', role: Role.STAFF, branchId: null, doctor: null }, ['PAYMENTS_VIEW'])).toEqual(['user:u5', 'perm:PAYMENTS_VIEW:all']);
  });
});
