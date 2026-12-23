import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, In, SelectQueryBuilder } from 'typeorm';
import { AuditAction, VisitStatus } from '../../common/constants/enums';
import { hasAnyPermission } from '../../common/permissions/effective-permissions';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Patient } from '../patients/entities/patient.entity';
import { QueueTicket } from '../queues/entities/queue-ticket.entity';
import { Visit } from '../visits/entities/visit.entity';
import { canReadVisit, RecordScope, recordScopeOf } from './domain/record-access';
import { MedicalNote } from './entities/medical-note.entity';
import { NoteView, presentNote } from './medical-notes.service';
import { VisitSummaryPdfService } from './visit-summary-pdf.service';

export interface RecordEntry {
  visitId: string;
  ticketId: string;
  status: VisitStatus;
  startedAt: Date;
  endedAt: Date | null;
  doctor: { id: string; name: string; specialty: string };
  department: { id: string; name: string; nameRu: string | null } | null;
  services: string[];
  /** false: a visit of another department, shown without its text. */
  readable: boolean;
  /** Someone else's draft comes as `draft: true` without text. */
  draft: boolean;
  note: NoteView | null;
  /** Text typed at the end of the visit before visit notes existed. */
  legacy: { complaint: string | null; diagnosis: string | null; notes: string | null } | null;
  canAddAddendum: boolean;
}

const MAX_VISITS = 200;

/** Departments of the services a doctor provides. */
export const doctorDepartments = async (dataSource: DataSource, doctorId: string): Promise<string[]> => {
  const rows = await dataSource.query<{ id: string }[]>(
    'SELECT DISTINCT s.department_id AS id FROM doctor_services ds JOIN services s ON s.id = ds.service_id WHERE ds.doctor_id = $1',
    [doctorId],
  );
  return rows.map((r) => r.id);
};

@Injectable()
export class PatientRecordService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly pdf: VisitSummaryPdfService,
  ) {}

  async ofPatient(patientId: string, user: AuthUser, meta: RequestMeta): Promise<RecordEntry[]> {
    const scope = await this.scopeFor(patientId, user);
    const visits = await this.visitQuery()
      .where('v.patientId = :patientId', { patientId })
      .orderBy('v.startedAt', 'DESC')
      .take(MAX_VISITS)
      .getMany();
    const readable = new Set(visits.filter((v) => canReadVisit(scope, { doctorId: v.doctorId, departmentId: v.queueTicket!.departmentId })).map((v) => v.id));
    const notes = new Map(
      (visits.length
        ? await this.dataSource.getRepository(MedicalNote).find({ where: { visitId: In(visits.map((v) => v.id)) }, relations: { signedBy: true, addenda: { author: true } } })
        : []
      ).map((n) => [n.visitId, n]),
    );
    // Written before the answer goes out: without a journal entry nothing is shown.
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.VIEW,
        module: AUDIT_MODULES.MEDICAL_RECORDS,
        entity: 'Patient',
        entityId: patientId,
        newValue: { visits: visits.length, readable: readable.size },
        description: 'Medical record opened',
        meta,
      },
      this.dataSource.manager,
    );
    return visits.map((v) => this.entry(v, notes.get(v.id), readable.has(v.id), user));
  }

  /** The signed note of one visit on paper. */
  async summary(visitId: string, user: AuthUser, meta: RequestMeta): Promise<{ name: string; mime: string; data: Buffer }> {
    const visit = await this.visitQuery().innerJoinAndSelect('v.patient', 'p').where('v.id = :visitId', { visitId }).getOne();
    if (!visit) throw new NotFoundException('Visit not found');
    const scope = await this.scopeFor(visit.patientId, user);
    if (!canReadVisit(scope, { doctorId: visit.doctorId, departmentId: visit.queueTicket!.departmentId })) throw new ForbiddenException('This note belongs to another department');
    const note = await this.dataSource.getRepository(MedicalNote).findOne({ where: { visitId }, relations: { signedBy: true, addenda: { author: true } } });
    if (note?.status !== 'SIGNED') throw new ConflictException('Only a signed note can be printed');
    const data = await this.pdf.render(visit.patient!, this.entry(visit, note, true, user), presentNote(note));
    await this.audit.log(
      {
        userId: user.id,
        action: AuditAction.EXPORT,
        module: AUDIT_MODULES.MEDICAL_RECORDS,
        entity: 'MedicalNote',
        entityId: note.id,
        newValue: { patientId: visit.patientId, visitId },
        description: 'Visit summary printed',
        meta,
      },
      this.dataSource.manager,
    );
    return { name: `xulosa-${visit.patient!.patientCode}.pdf`, mime: 'application/pdf', data };
  }

  private visitQuery(): SelectQueryBuilder<Visit> {
    return this.dataSource
      .getRepository(Visit)
      .createQueryBuilder('v')
      .innerJoinAndSelect('v.queueTicket', 't')
      .leftJoinAndSelect('t.department', 'dep')
      .leftJoinAndSelect('t.ticketServices', 'ts')
      .innerJoinAndSelect('v.doctor', 'd')
      .leftJoin('d.user', 'u')
      .addSelect(['u.id', 'u.firstName', 'u.lastName']);
  }

  private entry(v: Visit, note: MedicalNote | undefined, readable: boolean, user: AuthUser): RecordEntry {
    const own = !!user.doctorId && (note?.doctorId ?? v.doctorId) === user.doctorId;
    const signed = note?.status === 'SIGNED';
    const hasLegacy = !!(v.complaint || v.diagnosis || v.notes);
    const { department, ticketServices } = v.queueTicket!;
    return {
      visitId: v.id,
      ticketId: v.queueTicketId,
      status: v.status,
      startedAt: v.startedAt,
      endedAt: v.endedAt,
      doctor: { id: v.doctorId, name: `${v.doctor!.user?.lastName ?? ''} ${v.doctor!.user?.firstName ?? ''}`.trim(), specialty: v.doctor!.specialty },
      department: department ? { id: department.id, name: department.name, nameRu: department.nameRu } : null,
      services: (ticketServices ?? []).map((s) => s.serviceName),
      readable,
      draft: !!note && !signed,
      note: note && readable && (signed || own) ? presentNote(note) : null,
      legacy: readable && hasLegacy ? { complaint: v.complaint, diagnosis: v.diagnosis, notes: v.notes } : null,
      canAddAddendum: signed && !!user.doctorId && (own || v.doctorId === user.doctorId),
    };
  }

  /** A doctor without a MEDICAL_RECORDS code opens only patients of their own queue, whatever their patient-list rights. */
  private async scopeFor(patientId: string, user: AuthUser): Promise<RecordScope> {
    if (!(await this.dataSource.getRepository(Patient).exists({ where: { id: patientId } }))) throw new NotFoundException('Patient not found');
    const scope = recordScopeOf(user, user.doctorId ? await doctorDepartments(this.dataSource, user.doctorId) : []);
    const byCode = hasAnyPermission(user, ['MEDICAL_RECORDS_VIEW', 'MEDICAL_RECORDS_VIEW_ALL']);
    if (!scope || (!byCode && !(await this.dataSource.getRepository(QueueTicket).exists({ where: { patientId, doctorId: user.doctorId! } })))) {
      throw new ForbiddenException('This patient is not in your queue');
    }
    return scope;
  }
}
