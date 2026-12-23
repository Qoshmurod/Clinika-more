import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SaveProgramDto } from './dto/hygiene-training.dto';
import { HygieneProgram } from './entities/hygiene-training.entity';

export type ProgramView = Omit<HygieneProgram, 'createdAt' | 'updatedAt'>;

const toView = ({ createdAt: _createdAt, updatedAt: _updatedAt, ...program }: HygieneProgram): ProgramView => program;

/** Training programs with the organization's own pass mark, validity and certificate wording. */
@Injectable()
export class HygieneProgramsService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(): Promise<ProgramView[]> {
    return (await this.dataSource.getRepository(HygieneProgram).find({ order: { name: 'ASC' } })).map(toView);
  }

  async save(id: string | null, dto: SaveProgramDto, user: AuthUser, meta: RequestMeta): Promise<ProgramView> {
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(HygieneProgram);
      const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !old) throw new NotFoundException('Program not found');
      const taken = repo.createQueryBuilder('p').where('lower(p.name) = lower(:name)', { name: dto.name });
      if (id) taken.andWhere('p.id <> :id', { id });
      if (await taken.getExists()) throw new ConflictException({ message: 'This name is already used', code: 'NAME_TAKEN' });
      const oldValue = old ? toView(old) : undefined;
      const saved = toView(await repo.save(repo.create({ ...old, ...dto })));
      await this.audit.log(
        {
          userId: user.id,
          action: old ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.HYGIENE_TRAINING,
          entity: 'HygieneProgram',
          entityId: saved.id,
          oldValue,
          newValue: saved,
          description: `Hygiene training program ${old ? 'changed' : 'added'}: ${saved.name}`,
          meta,
        },
        manager,
      );
      return saved;
    });
  }
}
