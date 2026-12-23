import { BadRequestException, ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { LabTest } from '../lab-reports/entities/lab-test.entity';
import { Reagent } from '../reagents/entities/reagent.entity';
import { checkRules, RunRules } from './domain/run-rules';
import { SaveAssayDto } from './dto/lab-runs.dto';
import { LabAssay } from './entities/lab-run.entities';

export interface AssayView {
  id: string;
  name: string;
  isActive: boolean;
  instruction: string | null;
  test: { id: string; code: string; name: string };
  reagent: { id: string; name: string } | null;
  rules: RunRules;
  /** Batches of the kit still in stock, first to expire first. */
  lots: { lotNumber: string | null; expiresOn: string }[];
}

export interface RunOptions {
  /** Indicators answered in words; `answers` is null when any text may be written. */
  tests: { id: string; code: string; name: string; answers: string[] | null }[];
  reagents: { id: string; name: string }[];
  equipment: { id: string; name: string }[];
}

/** Assay setups. None are shipped: the laboratory copies the numbers from the instruction of the kit it uses. */
@Injectable()
export class LabAssaysService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(): Promise<AssayView[]> {
    return this.dataSource.query<AssayView[]>(
      `SELECT a.id, a.name, a.is_active AS "isActive", a.instruction, a.rules,
              json_build_object('id', t.id, 'code', t.code, 'name', t.name) AS test,
              CASE WHEN r.id IS NOT NULL THEN json_build_object('id', r.id, 'name', r.name) END AS reagent,
              COALESCE((SELECT json_agg(json_build_object('lotNumber', l.lot_number, 'expiresOn', l.expires_on) ORDER BY l.expires_on)
                          FROM reagent_lots l WHERE l.reagent_id = r.id AND l.remaining_qty > 0), '[]') AS lots
         FROM lab_assays a JOIN lab_tests t ON t.id = a.test_id LEFT JOIN reagents r ON r.id = a.reagent_id
        ORDER BY a.is_active DESC, a.name`,
    );
  }

  /** What an assay and a run can be linked to; no stock or other details. */
  async options(): Promise<RunOptions> {
    const tests = await this.dataSource.query<RunOptions['tests']>(
      `SELECT t.id, t.code, t.name, CASE WHEN t.result_type = 'OPTION' THEN t.options END AS answers FROM lab_tests t
        WHERE t.result_type <> 'NUMBER' AND (t.is_active OR EXISTS (SELECT 1 FROM lab_assays a WHERE a.test_id = t.id)) ORDER BY t.name`,
    );
    const reagents = await this.dataSource.query<{ id: string; name: string }[]>(`SELECT id, name FROM reagents WHERE is_active ORDER BY name`);
    const equipment = await this.dataSource.query<{ id: string; name: string }[]>(`SELECT id, concat_ws(' ', name, model) AS name FROM equipment WHERE status = 'ACTIVE' ORDER BY 2`);
    return { tests, reagents, equipment };
  }

  async save(id: string | null, dto: SaveAssayDto, user: AuthUser, meta: RequestMeta): Promise<AssayView> {
    const savedId = await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(LabAssay);
      const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !old) throw new NotFoundException('Assay not found');
      const taken = repo.createQueryBuilder('a').where('lower(a.name) = lower(:name)', { name: dto.name });
      if (id) taken.andWhere('a.id <> :id', { id });
      if (await taken.getExists()) throw new ConflictException({ message: 'This name is already used', code: 'NAME_TAKEN' });

      const test = await manager.getRepository(LabTest).findOneBy({ id: dto.testId });
      if (!test) throw new BadRequestException('Unknown lab test');
      if (test.resultType === 'NUMBER') throw new BadRequestException('Choose an indicator that is answered in words');
      if (old && old.testId !== test.id) throw new BadRequestException('The indicator of an assay cannot be changed: add a new assay');
      if (dto.reagentId && !(await manager.getRepository(Reagent).existsBy({ id: dto.reagentId }))) throw new BadRequestException('Reagent not found');
      const rules = this.rulesOf(dto, test);
      const wrong = checkRules(rules);
      if (wrong) throw new BadRequestException({ message: wrong, code: 'ASSAY_RULES' });

      const values = { name: dto.name, testId: test.id, reagentId: dto.reagentId ?? null, instruction: dto.instruction ?? null, isActive: dto.isActive ?? true, rules };
      const oldValue = old ? { name: old.name, testId: old.testId, reagentId: old.reagentId, instruction: old.instruction, isActive: old.isActive, rules: old.rules } : undefined;
      const saved = await repo.save(repo.create({ ...old, ...values }));
      await this.audit.log(
        {
          userId: user.id,
          action: old ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.LAB_RUNS,
          entity: 'LabAssay',
          entityId: saved.id,
          oldValue,
          newValue: values,
          description: `Assay ${old ? 'changed' : 'added'}: ${saved.name}`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    return (await this.findAll()).find((a) => a.id === savedId)!;
  }

  /** Numbers of the other method are dropped, so a stored setup never holds a limit that is not used. */
  private rulesOf(dto: SaveAssayDto, test: LabTest): RunRules {
    const answer = (text: string): string => {
      if (test.resultType !== 'OPTION') return text;
      const found = test.options.find((o) => o.toLowerCase() === text.toLowerCase());
      if (!found) throw new BadRequestException({ message: `«${test.name}»: choose one of the answers`, code: 'REPORT_VALUE', testId: test.id });
      return found;
    };
    const elisa = dto.method === 'ELISA';
    const control = elisa ? (dto.cutoffControl ?? null) : null;
    return {
      method: dto.method,
      controls: dto.controls.map((c) => ({ code: c.code, name: c.name, wells: c.wells, detected: elisa ? null : (c.detected ?? null), min: c.min ?? null, max: c.max ?? null })),
      cutoffControl: control,
      cutoffFactor: control ? (dto.cutoffFactor ?? 1) : null,
      cutoffConstant: elisa ? (dto.cutoffConstant ?? (control ? 0 : null)) : null,
      positiveWhen: elisa ? (dto.positiveWhen ?? 'ABOVE') : 'ABOVE',
      greyFrom: elisa ? (dto.greyFrom ?? null) : null,
      greyTo: elisa ? (dto.greyTo ?? null) : null,
      ctPositive: elisa ? null : (dto.ctPositive ?? null),
      ctGrey: elisa ? null : (dto.ctGrey ?? null),
      internalControlMax: elisa ? null : (dto.internalControlMax ?? null),
      positiveAnswer: answer(dto.positiveAnswer),
      negativeAnswer: answer(dto.negativeAnswer),
      greyAnswer: dto.greyAnswer ? answer(dto.greyAnswer) : null,
    };
  }
}
