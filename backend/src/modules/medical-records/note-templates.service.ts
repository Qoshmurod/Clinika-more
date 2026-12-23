import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, IsNull } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { assertDepartmentsExist } from '../../common/permissions/payment-scope';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { SaveTemplateDto } from './dto/medical-record.dto';
import { MedicalNoteTemplate } from './entities/medical-note-template.entity';
import { NOTE_FIELDS } from './entities/medical-note.entity';
import { doctorDepartments } from './patient-record.service';

@Injectable()
export class NoteTemplatesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  /** Everything for those who manage templates; a doctor gets the shared ones and those of their departments. */
  async findAll(user: AuthUser, forNote: boolean): Promise<MedicalNoteTemplate[]> {
    const manages = !forNote && hasAnyPermission(user, ['MEDICAL_TEMPLATES_MANAGE']);
    const departments = user.doctorId ? await doctorDepartments(this.dataSource, user.doctorId) : [];
    return this.dataSource.getRepository(MedicalNoteTemplate).find({
      where: manages ? {} : [{ departmentId: IsNull() }, { departmentId: In(departments) }],
      order: { name: 'ASC' },
    });
  }

  async save(id: string | null, dto: SaveTemplateDto, user: AuthUser, meta: RequestMeta): Promise<MedicalNoteTemplate> {
    if (!NOTE_FIELDS.some((f) => dto[f])) throw new BadRequestException('The template is empty');
    return this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(MedicalNoteTemplate);
      const old = id ? await repo.findOne({ where: { id }, lock: { mode: 'pessimistic_write' } }) : null;
      if (id && !old) throw new NotFoundException('Template not found');
      const departmentId = dto.departmentId ?? null;
      if (departmentId) await assertDepartmentsExist(manager, [departmentId]);
      const texts = Object.fromEntries(NOTE_FIELDS.map((f) => [f, dto[f] ?? null]));
      const saved = await repo.save(repo.create({ ...old, ...texts, name: dto.name, departmentId }));
      await this.audit.log(
        {
          userId: user.id,
          action: old ? AuditAction.UPDATE : AuditAction.CREATE,
          module: AUDIT_MODULES.MEDICAL_RECORDS,
          entity: 'MedicalNoteTemplate',
          entityId: saved.id,
          oldValue: old,
          newValue: saved,
          description: `Note template ${old ? 'changed' : 'added'}: ${saved.name}`,
          meta,
        },
        manager,
      );
      return saved;
    });
  }

  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(MedicalNoteTemplate);
      const old = await repo.findOne({ where: { id } });
      if (!old) throw new NotFoundException('Template not found');
      await repo.delete(id);
      await this.audit.log(
        { userId: user.id, action: AuditAction.DELETE, module: AUDIT_MODULES.MEDICAL_RECORDS, entity: 'MedicalNoteTemplate', entityId: id, oldValue: old, description: `Note template deleted: ${old.name}`, meta },
        manager,
      );
    });
    return { ok: true };
  }
}
