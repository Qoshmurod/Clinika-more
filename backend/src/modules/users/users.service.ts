import { BadRequestException, ConflictException, ForbiddenException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, IsNull, Not, Repository } from 'typeorm';
import { currentBranchId, runAsSystem } from '../../common/branch-scope/branch-scope';
import { ERROR_CODES } from '../../common/constants/app.constants';
import { AuditAction, Role, UserStatus } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { PasswordService } from '../../common/security/password.service';
import { IMAGE_STORAGE, ImageStorage } from '../../common/storage/image-storage';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService, diffObjects } from '../audit/audit.service';
import { LoginChallenge } from '../auth/entities/login-challenge.entity';
import { RefreshToken } from '../auth/entities/refresh-token.entity';
import { BranchDirectory } from '../branches/branch-directory.service';
import { DoctorsService } from '../doctors/doctors.service';
import { Doctor } from '../doctors/entities/doctor.entity';
import { UserPermission } from '../permissions/entities/user-permission.entity';
import { PERMISSION_ACCOUNT_TYPES, resolveUserAccess, USER_ACCESS_RELATIONS, UserAccess } from '../permissions/user-access';
import { RealtimeService } from '../realtime/realtime.service';
import { CustomRole } from '../roles/entities/role.entity';
import { assertDepartmentsExist } from '../../common/permissions/payment-scope';
import { assertCanManageUser, hiddenFrom, resolveStaffBranch, withVisibleLastLogin } from './domain/staff-rules';
import { dropStaffLink } from '../staff-bot/drop-staff-link';
import { UserTwoFactor } from '../two-factor/entities/two-factor.entities';
import { TwoFactorService } from '../two-factor/two-factor.service';
import { CreateUserDto, UpdateProfileDto, UpdateUserDto, UserQueryDto } from './dto/user.dto';
import { User } from './entities/user.entity';

/** Shown to the person and to super admins. */
export interface TwoFactorFlags {
  twoFactorEnabled: boolean;
  mustSetupTwoFactor: boolean;
}
/** User as returned by the API: entity fields + effective permissions and role name (spec §3.3). */
export type UserView = Omit<User, 'customRole'> & UserAccess & Partial<TwoFactorFlags> & { branch: { id: string; code: string; name: string } | null };
/** List row: the role name instead of the full permission set. */
export type UserListItem = Omit<User, 'customRole'> & { roleName: string | null; twoFactorEnabled?: boolean };

const SORTS = { createdAt: 'u.createdAt', lastName: 'u.lastName', login: 'u.login', role: 'u.role' };
const AUDITED_FIELDS = [
  'firstName', 'lastName', 'middleName', 'birthDate', 'gender', 'phone', 'email', 'address', 'profession', 'role', 'roleId', 'branchId', 'status', 'avatar',
];

@Injectable()
export class UsersService {
  constructor(
    @InjectRepository(User) private readonly repo: Repository<User>,
    private readonly dataSource: DataSource,
    private readonly passwords: PasswordService,
    private readonly doctors: DoctorsService,
    private readonly audit: AuditService,
    @Inject(IMAGE_STORAGE) private readonly images: ImageStorage,
    private readonly realtime: RealtimeService,
    private readonly branches: BranchDirectory,
    private readonly twoFactor: TwoFactorService,
  ) {}

  /** Super admin accounts are listed to super admins only. */
  async findAll(query: UserQueryDto, viewer: AuthUser): Promise<Paginated<UserListItem>> {
    const qb = this.repo
      .createQueryBuilder('u')
      .leftJoinAndSelect('u.doctor', 'd')
      .leftJoin('u.customRole', 'r')
      .addSelect(['r.id', 'r.name']);
    if (!viewer.isSuperAdmin) qb.andWhere('u.role <> :superAdmin', { superAdmin: Role.SUPER_ADMIN });
    if (viewer.branchId) qb.andWhere('u.branchId IS NOT NULL');
    if (query.role) qb.andWhere('u.role = :role', { role: query.role });
    if (query.status) qb.andWhere('u.status = :status', { status: query.status });
    if (query.search) {
      qb.andWhere(
        "(u.login ILIKE :s ESCAPE '\\' OR u.firstName ILIKE :s ESCAPE '\\' OR u.lastName ILIKE :s ESCAPE '\\' OR u.phone ILIKE :s ESCAPE '\\' OR u.email ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('u.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    // Who signs in without a second step is a super admin's business
    const withApp = viewer.isSuperAdmin && rows.length
      ? new Set((await this.dataSource.getRepository(UserTwoFactor).find({ where: { userId: In(rows.map((u) => u.id)), enabledAt: Not(IsNull()) }, select: { userId: true } })).map((r) => r.userId))
      : null;
    const items = rows.map(({ customRole, ...user }) =>
      withVisibleLastLogin({ ...user, roleName: customRole?.name ?? null, ...(withApp ? { twoFactorEnabled: withApp.has(user.id) } : {}) }, viewer),
    );
    return paginated(items, total, query.page, query.limit);
  }

  /**
   * Full user incl. doctor profile (with services) when role = DOCTOR, effective permissions and role name.
   * With a `viewer`, a super admin account does not exist for a non-super-admin (404).
   */
  async findOne(id: string, viewer?: AuthUser): Promise<UserView> {
    const user = await this.repo.findOne({ where: { id }, relations: USER_ACCESS_RELATIONS });
    if (!user || (viewer && hiddenFrom(viewer, user))) throw new NotFoundException('User not found');
    const doctorRow = await this.dataSource.getRepository(Doctor).findOne({ where: { userId: id } });
    user.doctor = doctorRow ? await this.doctors.findOne(doctorRow.id) : null;
    if (user.doctor) delete user.doctor.user;
    const access = await resolveUserAccess(this.dataSource.manager, user);
    const { customRole: _role, ...fields } = user;
    const branch = await this.branches.byId(user.branchId);
    const flags: Partial<TwoFactorFlags> = {};
    if (!viewer || viewer.isSuperAdmin) {
      const state = await this.twoFactor.state(user);
      flags.twoFactorEnabled = state.enabled;
      flags.mustSetupTwoFactor = state.setupRequired;
    }
    const view = { ...fields, ...access, branch: branch && { id: branch.id, code: branch.code, name: branch.name }, ...flags };
    return viewer ? withVisibleLastLogin(view, viewer) : view;
  }

  /** The head office may staff any branch, whichever one it is looking at now. */
  create(dto: CreateUserDto, actor: AuthUser, meta: RequestMeta): Promise<UserView> {
    const here = currentBranchId();
    return actor.branchId ? this.createIn(here, dto, actor, meta) : runAsSystem(() => this.createIn(here, dto, actor, meta));
  }

  private async createIn(here: string | null, dto: CreateUserDto, actor: AuthUser, meta: RequestMeta): Promise<UserView> {
    assertCanManageUser(actor, null, { role: dto.role, roleId: dto.roleId });
    if (dto.role === Role.DOCTOR && !dto.doctor) throw new BadRequestException('doctor profile is required for role DOCTOR');
    if (dto.paymentDepartmentIds !== undefined) this.assertCanSetDepartments(actor);
    if (dto.roleId) await this.assertRoleExists(dto.roleId);
    const branchId = resolveStaffBranch(actor, { role: dto.role, requested: dto.branchId, current: undefined, fallback: here });
    await this.assertBranchOpen(branchId);
    // Logins are unique in the whole network
    const exists = await runAsSystem(() => this.repo.createQueryBuilder('u').where('lower(u.login) = :login', { login: dto.login }).getExists());
    if (exists) throw new ConflictException('Login is already taken');
    const avatar = dto.avatar ? await this.images.save(dto.avatar, 'avatars') : null;
    const passwordHash = await this.passwords.hash(dto.password);

    const id = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(User);
      const { doctor: doctorDto, password: _password, paymentDepartmentIds, ...fields } = dto;
      const user = await repo.save(
        repo.create({ ...fields, branchId, avatar, passwordHash, status: dto.status ?? UserStatus.ACTIVE, mustChangePassword: false }),
      );
      if (dto.role === Role.DOCTOR && doctorDto) await this.doctors.createForUser(manager, user.id, doctorDto);
      if (paymentDepartmentIds?.length && PERMISSION_ACCOUNT_TYPES.includes(user.role)) {
        await this.replaceUserDepartments(manager, user.id, paymentDepartmentIds);
      }
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.CREATE,
          module: AUDIT_MODULES.USERS,
          entity: 'User',
          entityId: user.id,
          newValue: {
            login: user.login, role: user.role, branchId, roleId: user.roleId, firstName: user.firstName, lastName: user.lastName, doctor: doctorDto ?? null,
          },
          description: `Employee created: ${user.lastName} ${user.firstName} (${user.role})`,
          meta,
        },
        manager,
      );
      return user.id;
    });
    return this.findOne(id);
  }

  update(id: string, dto: UpdateUserDto, actor: AuthUser, meta: RequestMeta): Promise<UserView> {
    const here = currentBranchId();
    return actor.branchId ? this.updateIn(here, id, dto, actor, meta) : runAsSystem(() => this.updateIn(here, id, dto, actor, meta));
  }

  private async updateIn(here: string | null, id: string, dto: UpdateUserDto, actor: AuthUser, meta: RequestMeta): Promise<UserView> {
    const user = await this.repo.findOne({ where: { id } });
    if (!user || hiddenFrom(actor, user)) throw new NotFoundException('User not found');
    const typeChanges = dto.role !== undefined && dto.role !== user.role;
    const hasGrants = typeChanges && (await this.dataSource.getRepository(UserPermission).exists({ where: { userId: id } }));
    assertCanManageUser(actor, { role: user.role, roleId: user.roleId, hasGrants }, { role: dto.role, roleId: dto.roleId, doctorProfile: dto.doctor !== undefined });
    if (id === actor.id && ((dto.role && dto.role !== user.role) || (dto.status && dto.status !== UserStatus.ACTIVE))) {
      throw new ForbiddenException('You cannot change your own role or deactivate yourself');
    }
    if (user.role === Role.SUPER_ADMIN && ((dto.role && dto.role !== Role.SUPER_ADMIN) || (dto.status && dto.status !== UserStatus.ACTIVE))) {
      await this.assertAnotherActiveSuperAdmin(id);
    }
    if (dto.roleId && dto.roleId !== user.roleId) await this.assertRoleExists(dto.roleId);
    if (dto.paymentDepartmentIds !== undefined) this.assertCanSetDepartments(actor);
    const branchId = resolveStaffBranch(actor, {
      role: dto.role ?? user.role,
      requested: dto.branchId,
      current: user.branchId,
      fallback: here,
      hasDoctorProfile: await this.dataSource.getRepository(Doctor).exists({ where: { userId: id } }),
    });
    const moved = branchId !== user.branchId;
    if (moved) await this.assertBranchOpen(branchId);
    const before = { ...user };
    const { doctor: doctorDto, avatar, paymentDepartmentIds, ...fields } = dto;
    Object.assign(user, fields, { branchId });
    // A permission role (and direct grants, dropped below) mean nothing for SUPER_ADMIN / KIOSK accounts
    const losesPermissions = !PERMISSION_ACCOUNT_TYPES.includes(user.role);
    if (losesPermissions) user.roleId = null;
    if (avatar !== undefined) user.avatar = avatar ? await this.images.save(avatar, 'avatars') : null;

    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(User).save(user);
      // After the save, which holds the user row lock: a concurrent grant (it locks the same row) has committed or waits
      if (typeChanges && losesPermissions) await this.dropGrants(manager, user, actor, meta);
      const depsBefore = await this.userDepartmentsOf(manager, id);
      let depsAfter = depsBefore;
      if (losesPermissions) depsAfter = [];
      else if (paymentDepartmentIds !== undefined) depsAfter = [...new Set(paymentDepartmentIds)].sort();
      const depsChanged = depsAfter.join() !== depsBefore.join();
      if (depsChanged) await this.replaceUserDepartments(manager, id, depsAfter);
      const doctorRepo = manager.getRepository(Doctor);
      const existingDoctor = await doctorRepo.findOne({ where: { userId: id } });
      if (user.role === Role.DOCTOR) {
        if (!existingDoctor) {
          if (!doctorDto) throw new BadRequestException('doctor profile is required when changing role to DOCTOR');
          await this.doctors.createForUser(manager, id, doctorDto);
        } else if (doctorDto) {
          // same save + doctors-module audit (room change) as PATCH /doctors/:id
          await this.doctors.applyProfile(
            manager,
            existingDoctor,
            {
              specialty: doctorDto.specialty,
              roomNumber: doctorDto.roomNumber,
              ...(doctorDto.workSchedule ? { workSchedule: doctorDto.workSchedule } : {}),
            },
            actor.id,
            meta,
          );
          if (doctorDto.serviceIds) await this.doctors.replaceServices(manager, existingDoctor.id, doctorDto.serviceIds);
        }
      } else if (existingDoctor?.isAvailable) {
        await doctorRepo.update(existingDoctor.id, { isAvailable: false });
      }
      const diff = diffObjects(before, user, AUDITED_FIELDS);
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.USERS,
          entity: 'User',
          entityId: id,
          oldValue: { ...diff.oldValue, ...(depsChanged ? { paymentDepartmentIds: depsBefore } : {}) },
          newValue: { ...diff.newValue, ...(doctorDto ? { doctor: doctorDto } : {}), ...(depsChanged ? { paymentDepartmentIds: depsAfter } : {}) },
          description: `Employee updated: ${user.lastName} ${user.firstName}`,
          meta,
        },
        manager,
      );
    });
    if (before.status === UserStatus.ACTIVE && user.status !== UserStatus.ACTIVE) await this.revokeSessions(id);
    await this.realtime.usersChanged([id]);
    return this.findOne(id);
  }

  async resetPassword(id: string, newPassword: string, actor: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    // The route is super-admin-only already; checked again so no future decorator change can open it.
    if (!actor.isSuperAdmin) throw new ForbiddenException('Only a super admin can reset a password');
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    await this.repo.update(id, { passwordHash: await this.passwords.hash(newPassword), mustChangePassword: true, passwordChangedAt: new Date() });
    // A login that already passed the old password must not finish
    await this.dataSource.getRepository(LoginChallenge).update({ userId: id, usedAt: IsNull() }, { usedAt: new Date() });
    await this.revokeSessions(id);
    this.realtime.userSignedOut(id);
    await this.audit.log({
      userId: actor.id,
      action: AuditAction.PASSWORD_CHANGE,
      module: AUDIT_MODULES.USERS,
      entity: 'User',
      entityId: id,
      description: `Password reset by super admin for ${user.login}`,
      meta,
    });
    return { ok: true };
  }

  async deactivate(id: string, actor: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    if (id === actor.id) throw new ForbiddenException('You cannot deactivate yourself');
    const user = await this.repo.findOne({ where: { id } });
    if (!user || hiddenFrom(actor, user)) throw new NotFoundException('User not found');
    assertCanManageUser(actor, user, {});
    if (user.role === Role.SUPER_ADMIN) await this.assertAnotherActiveSuperAdmin(id);
    await this.dataSource.transaction(async (manager) => {
      await manager.getRepository(User).update(id, { status: UserStatus.INACTIVE });
      await manager.getRepository(Doctor).update({ userId: id }, { isAvailable: false });
      await this.audit.log(
        {
          userId: actor.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.USERS,
          entity: 'User',
          entityId: id,
          oldValue: { status: user.status },
          newValue: { status: UserStatus.INACTIVE },
          description: `Employee deactivated: ${user.login}`,
          meta,
        },
        manager,
      );
    });
    await this.revokeSessions(id);
    await this.realtime.usersChanged([id]);
    return { ok: true };
  }

  /** 404 when the account does not exist — or is a super admin and the viewer is not (its login history, …). */
  async assertVisible(id: string, viewer: AuthUser): Promise<void> {
    const user = await this.repo.findOne({ where: { id }, select: { id: true, role: true, branchId: true } });
    if (!user || hiddenFrom(viewer, user)) throw new NotFoundException('User not found');
  }

  async updateProfile(id: string, dto: UpdateProfileDto, meta: RequestMeta): Promise<UserView> {
    const user = await this.repo.findOne({ where: { id } });
    if (!user) throw new NotFoundException('User not found');
    const before = { ...user };
    const { avatar, ...fields } = dto;
    Object.assign(user, fields);
    if (avatar !== undefined) user.avatar = avatar ? await this.images.save(avatar, 'avatars') : null;
    await this.repo.save(user);
    const diff = diffObjects(before, user, AUDITED_FIELDS);
    if (Object.keys(diff.newValue).length) {
      await this.audit.log({
        userId: id,
        action: AuditAction.UPDATE,
        module: AUDIT_MODULES.PROFILE,
        entity: 'User',
        entityId: id,
        ...diff,
        description: 'Profile updated',
        meta,
      });
    }
    return this.findOne(id);
  }

  private async assertAnotherActiveSuperAdmin(excludeId: string): Promise<void> {
    const others = await this.repo
      .createQueryBuilder('u')
      .where('u.role = :role AND u.status = :status AND u.id <> :id', { role: Role.SUPER_ADMIN, status: UserStatus.ACTIVE, id: excludeId })
      .getCount();
    if (others === 0) throw new ConflictException('At least one active super admin must remain');
  }

  private async dropGrants(manager: EntityManager, user: User, actor: AuthUser, meta: RequestMeta): Promise<void> {
    const repo = manager.getRepository(UserPermission);
    const grants = await repo.find({ where: { userId: user.id } });
    if (!grants.length) return;
    await repo.delete({ userId: user.id });
    await this.audit.log(
      {
        userId: actor.id,
        action: AuditAction.REVOKE,
        module: AUDIT_MODULES.PERMISSIONS,
        entity: 'UserPermission',
        entityId: user.id,
        oldValue: { grants: grants.map((g) => ({ permission: g.permission, canGrant: g.canGrant })) },
        description: `Direct permissions removed: ${user.login} is now ${user.role}`,
        meta,
      },
      manager,
    );
  }

  private assertCanSetDepartments(actor: AuthUser): void {
    if (!actor.isSuperAdmin && !actor.permissions.includes('PAYMENTS_VIEW_ALL')) {
      throw new ForbiddenException('Only a super admin or a holder of PAYMENTS_VIEW_ALL can set payment departments');
    }
  }

  private async userDepartmentsOf(manager: EntityManager, userId: string): Promise<string[]> {
    const rows: { department_id: string }[] = await manager.query(
      'SELECT department_id FROM user_departments WHERE user_id = $1 ORDER BY department_id',
      [userId],
    );
    return rows.map((r) => r.department_id);
  }

  private async replaceUserDepartments(manager: EntityManager, userId: string, ids: string[]): Promise<void> {
    const unique = [...new Set(ids)];
    await assertDepartmentsExist(manager, unique);
    await manager.query('DELETE FROM user_departments WHERE user_id = $1', [userId]);
    if (unique.length) await manager.query('INSERT INTO user_departments (user_id, department_id) SELECT $1, unnest($2::uuid[])', [userId, unique]);
  }

  private async assertBranchOpen(branchId: string | null): Promise<void> {
    if (!branchId) return;
    const branch = await this.branches.byId(branchId);
    if (!branch?.isActive) throw new BadRequestException({ code: ERROR_CODES.BRANCH_UNKNOWN, message: 'Unknown or closed branch' });
  }

  private async assertRoleExists(roleId: string): Promise<void> {
    if (!(await this.dataSource.getRepository(CustomRole).exists({ where: { id: roleId } }))) throw new NotFoundException('Role not found');
  }

  private async revokeSessions(userId: string): Promise<void> {
    await this.dataSource.getRepository(RefreshToken).update({ userId, revokedAt: IsNull() }, { revokedAt: new Date() });
    await dropStaffLink(this.dataSource.manager, userId);
  }
}
