import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike } from '../../common/dto/pagination-query.dto';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { sumMoney } from '../../common/utils/money.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { isMeasured, ResolvedItem } from '../registrations/checkout-validation';
import { MedicalService } from '../services/entities/service.entity';
import { allocatePackagePrice, sameServiceSet } from './domain/package-pricing';
import { CreateServicePackageDto, ServicePackageQueryDto, UpdateServicePackageDto } from './dto/service-package.dto';
import { ServicePackage, ServicePackageItem } from './entities/service-package.entity';

export interface ServicePackageView {
  id: string;
  code: string;
  name: string;
  price: number;
  description: string | null;
  isActive: boolean;
  services: { id: string; name: string; code: string; price: number; isActive: boolean; department: { id: string; name: string } | null }[];
  /** Sum of today's list prices of the services. */
  listTotal: number;
  /** listTotal − price (negative: the package costs more than the services one by one). */
  discount: number;
  createdAt: Date;
  updatedAt: Date;
}

/** Service packages and their pricing at checkout. */
@Injectable()
export class ServicePackagesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: ServicePackageQueryDto): Promise<Paginated<ServicePackageView>> {
    const qb = this.dataSource.getRepository(ServicePackage).createQueryBuilder('p');
    if (query.active !== undefined) qb.andWhere('p.isActive = :active', { active: query.active });
    if (query.search) qb.andWhere("(p.name ILIKE :s ESCAPE '\\' OR p.code ILIKE :s ESCAPE '\\')", { s: `%${escapeLike(query.search)}%` });
    qb.orderBy('p.name', 'ASC').addOrderBy('p.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    const views = await this.present(rows);
    return paginated(views, total, query.page, query.limit);
  }

  async findOne(id: string): Promise<ServicePackageView> {
    const row = await this.dataSource.getRepository(ServicePackage).findOne({ where: { id } });
    if (!row) throw new NotFoundException('Package not found');
    return (await this.present([row]))[0];
  }

  async create(dto: CreateServicePackageDto, user: AuthUser, meta: RequestMeta): Promise<ServicePackageView> {
    const id = await this.dataSource.transaction(async (manager) => {
      await this.assertCodeFree(manager, dto.code);
      await this.assertServices(manager, dto.serviceIds);
      const repo = manager.getRepository(ServicePackage);
      const saved = await repo.save(
        repo.create({ code: dto.code, name: dto.name, price: dto.price, description: dto.description ?? null, isActive: dto.isActive ?? true, createdById: user.id }),
      );
      await this.replaceItems(manager, saved.id, dto.serviceIds);
      await this.audit.log(
        { userId: user.id, action: AuditAction.CREATE, module: AUDIT_MODULES.SERVICES, entity: 'ServicePackage', entityId: saved.id, newValue: { ...dto }, description: `Package created: ${saved.name}`, meta },
        manager,
      );
      return saved.id;
    });
    return this.findOne(id);
  }

  async update(id: string, dto: UpdateServicePackageDto, user: AuthUser, meta: RequestMeta): Promise<ServicePackageView> {
    await this.dataSource.transaction(async (manager) => {
      const row = await manager.getRepository(ServicePackage).findOne({ where: { id }, lock: { mode: 'pessimistic_write' } });
      if (!row) throw new NotFoundException('Package not found');
      const before = (await this.present([row], manager))[0];
      if (dto.code !== undefined && dto.code.toLowerCase() !== row.code.toLowerCase()) await this.assertCodeFree(manager, dto.code, id);
      if (dto.serviceIds) await this.assertServices(manager, dto.serviceIds);
      await manager.getRepository(ServicePackage).update(id, {
        code: dto.code ?? row.code,
        name: dto.name ?? row.name,
        price: dto.price ?? row.price,
        description: dto.description !== undefined ? dto.description : row.description,
        isActive: dto.isActive ?? row.isActive,
      });
      if (dto.serviceIds) await this.replaceItems(manager, id, dto.serviceIds);
      await this.audit.log(
        {
          userId: user.id,
          action: dto.price !== undefined && dto.price !== row.price ? AuditAction.PRICE_CHANGE : AuditAction.UPDATE,
          module: AUDIT_MODULES.SERVICES,
          entity: 'ServicePackage',
          entityId: id,
          oldValue: { code: before.code, name: before.name, price: before.price, isActive: before.isActive, serviceIds: before.services.map((s) => s.id) },
          newValue: { ...dto },
          description: `Package updated: ${dto.name ?? row.name}`,
          meta,
        },
        manager,
      );
    });
    return this.findOne(id);
  }

  /**
   * Checkout / payment edit: lines that carry a `packageId` get their amounts from the package price. The lines of
   * one package must be exactly its services (per piece), the package must be active.
   */
  async applyPricing(manager: EntityManager, items: ResolvedItem[]): Promise<ResolvedItem[]> {
    const packageIds = [...new Set(items.map((i) => i.packageId).filter((v): v is string => !!v))];
    if (!packageIds.length) return items;
    const packages = await manager.getRepository(ServicePackage).find({ where: { id: In(packageIds) }, relations: { items: true } });
    const out = items.map((i) => ({ ...i }));
    for (const id of packageIds) {
      const pkg = packages.find((p) => p.id === id);
      if (!pkg || !pkg.isActive) throw new BadRequestException({ message: 'The package is not available', code: 'PACKAGE_INACTIVE' });
      const lines = out.filter((i) => i.packageId === id);
      if (!sameServiceSet((pkg.items ?? []).map((i) => i.serviceId), lines.map((l) => l.service.id))) {
        throw new BadRequestException({ message: `«${pkg.name}»: the lines must be exactly the package's services`, code: 'PACKAGE_LINES' });
      }
      if (lines.some((l) => isMeasured(l.service))) throw new BadRequestException({ message: 'Measured services cannot be in a package', code: 'PACKAGE_LINES' });
      const amounts = allocatePackagePrice(pkg.price, lines.map((l) => Number(l.service.price)));
      lines.forEach((l, idx) => {
        l.packageAmount = amounts[idx];
        l.packageName = pkg.name;
      });
    }
    return out;
  }

  private async present(rows: ServicePackage[], manager: EntityManager = this.dataSource.manager): Promise<ServicePackageView[]> {
    if (!rows.length) return [];
    const items = await manager
      .getRepository(ServicePackageItem)
      .createQueryBuilder('i')
      .innerJoinAndSelect('i.service', 's')
      .leftJoinAndSelect('s.department', 'd')
      .where({ packageId: In(rows.map((r) => r.id)) })
      .orderBy('i.sortOrder', 'ASC')
      .getMany();
    return rows.map((r) => {
      const services = items
        .filter((i) => i.packageId === r.id)
        .map((i) => ({
          id: i.service!.id,
          name: i.service!.name,
          code: i.service!.code,
          price: Number(i.service!.price),
          isActive: i.service!.isActive,
          department: i.service!.department ? { id: i.service!.department.id, name: i.service!.department.name } : null,
        }));
      const listTotal = sumMoney(services.map((s) => s.price));
      return {
        id: r.id,
        code: r.code,
        name: r.name,
        price: r.price,
        description: r.description,
        isActive: r.isActive,
        services,
        listTotal,
        discount: sumMoney([listTotal, -r.price]),
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      };
    });
  }

  private async assertCodeFree(manager: EntityManager, code: string, exceptId?: string): Promise<void> {
    const qb = manager.getRepository(ServicePackage).createQueryBuilder('p').where('lower(p.code) = lower(:code)', { code });
    if (exceptId) qb.andWhere('p.id <> :exceptId', { exceptId });
    if (await qb.getExists()) throw new ConflictException({ message: 'This code is already used', code: 'PACKAGE_CODE_TAKEN' });
  }

  private async assertServices(manager: EntityManager, serviceIds: string[]): Promise<void> {
    const ids = [...new Set(serviceIds)];
    if (ids.length !== serviceIds.length) throw new BadRequestException('A service can be in a package only once');
    if (ids.length < 2) throw new BadRequestException('A package needs at least two services');
    const services = await manager.getRepository(MedicalService).find({ where: { id: In(ids) } });
    if (services.length !== ids.length) throw new BadRequestException('Unknown service');
    if (services.some((s) => isMeasured(s))) throw new BadRequestException('Measured (m2 / ochko) services cannot be in a package');
  }

  private async replaceItems(manager: EntityManager, packageId: string, serviceIds: string[]): Promise<void> {
    await manager.getRepository(ServicePackageItem).delete({ packageId });
    await manager.getRepository(ServicePackageItem).insert(serviceIds.map((serviceId, i) => ({ packageId, serviceId, sortOrder: i })));
  }
}
