import { Logger } from '@nestjs/common';
import * as bcrypt from 'bcryptjs';
import { DataSource, EntityManager } from 'typeorm';
import { Gender, Role, UserStatus } from '../../common/constants/enums';
import { PRESET_ROLES } from '../../common/permissions/permissions.catalog';
import { Branch } from '../../modules/branches/entities/branch.entity';
import { Department } from '../../modules/departments/entities/department.entity';
import { DoctorService } from '../../modules/doctors/entities/doctor-service.entity';
import { Doctor } from '../../modules/doctors/entities/doctor.entity';
import { UserPermission } from '../../modules/permissions/entities/user-permission.entity';
import { RolePermission } from '../../modules/roles/entities/role-permission.entity';
import { CustomRole } from '../../modules/roles/entities/role.entity';
import { MedicalService } from '../../modules/services/entities/service.entity';
import { SettingValue, SystemSetting } from '../../modules/settings/entities/system-setting.entity';
import { DEFAULT_SETTINGS, SETTING_KEYS } from '../../modules/settings/settings.types';
import { User } from '../../modules/users/entities/user.entity';
import { seedDemoData } from './demo-data.seeder';
import { seedDemoLab } from './demo-lab.seeder';
import { resolveSeedPassword } from './seed-credentials';
import { SEED_DEPARTMENTS, SEED_STAFF, SeedUser } from './seed-data';

export interface SeedOptions {
  isProduction: boolean;
  bcryptRounds: number;
  adminLogin: string;
  /** Empty/undefined: the login in development; refused in production (see resolveSeedPassword). */
  adminPassword?: string;
  kioskLogin: string;
  kioskPassword?: string;
  demoData: boolean;
  timezone: string;
  /** Password for each demo staff account instead of the documented one (password = login). */
  demoStaffPassword?: () => string;
  /** Called for every demo staff account that was created. */
  onDemoStaff?: (login: string, password: string, title: string) => void;
}

const logger = new Logger('Seeder');

/** Idempotent: inserts what is missing, never overwrites existing passwords or edited data. */
export const runSeed = async (dataSource: DataSource, options: SeedOptions): Promise<void> => {
  await dataSource.transaction(async (manager) => {
    await seedSettings(manager, options);
    const roles = await seedRoles(manager);
    await seedAccounts(manager, options);
    const servicesByCode = await seedCatalog(manager);
    // Demo accounts (password = login) only with demo data — spec D16
    if (options.demoData) await seedStaff(manager, options, servicesByCode, roles);
    else logger.log('Demo accounts skipped (SEED_DEMO_DATA=false)');
  });
  if (options.demoData) {
    await dataSource.transaction((manager) => seedDemoData(manager, options.timezone));
    await dataSource.transaction((manager) => seedDemoLab(manager, options.timezone));
  }
  logger.log('Seed completed');
};

const seedSettings = async (manager: EntityManager, options: SeedOptions): Promise<void> => {
  const repo = manager.getRepository(SystemSetting);
  for (const key of SETTING_KEYS) {
    if (await repo.exists({ where: { key } })) continue;
    const value = key === 'timezone' ? options.timezone : DEFAULT_SETTINGS[key];
    await repo.insert({ key, value: value as SettingValue, updatedById: null });
  }
};

/**
 * Preset roles, created only into an empty `roles` table (a fresh install). Once roles exist — the RolesPermissions
 * migration creates the presets on upgrades — the super admin owns them: a deleted or renamed preset is not brought
 * back by a later seed run. Returns the presets that still exist under their name (case-insensitive) for demo staff.
 */
const seedRoles = async (manager: EntityManager): Promise<Map<string, CustomRole>> => {
  const repo = manager.getRepository(CustomRole);
  if ((await repo.count()) === 0) {
    for (const preset of PRESET_ROLES) {
      const role = await repo.save(repo.create({ name: preset.name, description: preset.description, isSystem: true }));
      await manager.getRepository(RolePermission).insert(preset.permissions.map((permission) => ({ roleId: role.id, permission })));
      logger.log(`Role created: ${preset.name}`);
    }
  }
  const byName = new Map<string, CustomRole>();
  for (const preset of PRESET_ROLES) {
    const role = await repo.createQueryBuilder('r').where('lower(r.name) = lower(:name)', { name: preset.name }).getOne();
    if (role) byName.set(preset.name, role);
    else logger.log(`Preset role "${preset.name}" no longer exists — not recreated`);
  }
  return byName;
};

const upsertUser = async (manager: EntityManager, u: SeedUser, options: SeedOptions, roles?: Map<string, CustomRole>): Promise<User> => {
  const repo = manager.getRepository(User);
  const existing = await repo.findOne({ where: { login: u.login } });
  if (existing) return existing;
  const user = await repo.save(
    repo.create({
      login: u.login,
      passwordHash: await bcrypt.hash(u.password, options.bcryptRounds),
      role: u.role,
      // Everybody but the super admin works in the main branch
      branchId: u.role === Role.SUPER_ADMIN ? null : (await manager.getRepository(Branch).findOneByOrFail({ isMain: true })).id,
      roleId: u.roleName ? (roles?.get(u.roleName)?.id ?? null) : null,
      status: UserStatus.ACTIVE,
      firstName: u.firstName,
      lastName: u.lastName,
      middleName: u.middleName ?? null,
      gender: u.gender,
      phone: u.phone,
      email: u.email ?? null,
      profession: u.profession ?? null,
      birthDate: u.birthDate ?? null,
      // Default credentials must be changed on first production login.
      mustChangePassword: options.isProduction && !u.randomPassword,
    }),
  );
  if (u.grants?.length) {
    await manager.getRepository(UserPermission).insert(u.grants.map((g) => ({ userId: user.id, permission: g.permission, canGrant: g.canGrant })));
  }
  logger.log(`User created: ${u.login} (${u.role}${u.roleName ? `, ${u.roleName}` : ''})`);
  return user;
};

/** Checked only when the account is about to be created: an existing server is never blocked by its old .env. */
const accountMissing = async (manager: EntityManager, login: string): Promise<boolean> =>
  !(await manager.getRepository(User).exists({ where: { login } }));

const seedAccounts = async (manager: EntityManager, options: SeedOptions): Promise<void> => {
  const password = async (login: string, value: string | undefined, envName: string): Promise<string> =>
    (await accountMissing(manager, login)) ? resolveSeedPassword(login, value, options.isProduction, envName) : '';
  await upsertUser(
    manager,
    {
      login: options.adminLogin, password: await password(options.adminLogin, options.adminPassword, 'SEED_ADMIN_PASSWORD'), role: Role.SUPER_ADMIN, firstName: 'Bosh', lastName: 'Administrator',
      gender: Gender.MALE, phone: '+998900000001', email: 'admin@shifo.uz', profession: 'Tizim administratori',
    },
    options,
  );
  await upsertUser(
    manager,
    {
      login: options.kioskLogin, password: await password(options.kioskLogin, options.kioskPassword, 'SEED_KIOSK_PASSWORD'), role: Role.KIOSK, firstName: 'Interaktiv', lastName: 'Panel 01',
      gender: Gender.MALE, phone: '+998900000002', profession: 'Kiosk',
    },
    options,
  );
};

const seedCatalog = async (manager: EntityManager): Promise<Map<string, MedicalService>> => {
  const depRepo = manager.getRepository(Department);
  const svcRepo = manager.getRepository(MedicalService);
  const byCode = new Map<string, MedicalService>();
  for (const d of SEED_DEPARTMENTS) {
    let dep = await depRepo.findOne({ where: { code: d.code } });
    if (!dep) {
      dep = await depRepo.save(
        depRepo.create({
          code: d.code,
          name: d.name,
          nameRu: d.nameRu,
          queuePrefix: d.queuePrefix,
          description: d.description,
          sortOrder: d.sortOrder,
          isActive: true,
          issuesResults: d.issuesResults ?? false,
        }),
      );
      logger.log(`Department created: ${d.name} (${d.queuePrefix})`);
    }
    for (const s of d.services) {
      let svc = await svcRepo.findOne({ where: { code: s.code } });
      if (!svc) {
        svc = await svcRepo.save(
          svcRepo.create({
            departmentId: dep.id, code: s.code, name: s.name, nameRu: s.nameRu, price: s.price,
            durationMinutes: s.durationMinutes, description: s.description ?? null, isActive: true,
          }),
        );
      }
      byCode.set(s.code, svc);
    }
  }
  return byCode;
};

const seedStaff = async (
  manager: EntityManager,
  options: SeedOptions,
  services: Map<string, MedicalService>,
  roles: Map<string, CustomRole>,
): Promise<void> => {
  const doctorRepo = manager.getRepository(Doctor);
  const linkRepo = manager.getRepository(DoctorService);
  for (const s of SEED_STAFF) {
    const isNew = await accountMissing(manager, s.login);
    const password = options.demoStaffPassword?.() ?? s.password;
    const user = await upsertUser(manager, { ...s, password, randomPassword: !!options.demoStaffPassword }, options, roles);
    if (isNew) options.onDemoStaff?.(s.login, password, s.profession ?? s.role);
    if (!s.doctor) continue;
    let doctor = await doctorRepo.findOne({ where: { userId: user.id } });
    if (!doctor) {
      doctor = await doctorRepo.save(
        doctorRepo.create({ userId: user.id, specialty: s.doctor.specialty, roomNumber: s.doctor.roomNumber, workSchedule: s.doctor.workSchedule, isAvailable: true }),
      );
    }
    for (const code of s.doctor.serviceCodes) {
      const svc = services.get(code);
      if (!svc) continue;
      if (!(await linkRepo.exists({ where: { doctorId: doctor.id, serviceId: svc.id } }))) {
        await linkRepo.insert({ doctorId: doctor.id, serviceId: svc.id });
      }
    }
  }
};
