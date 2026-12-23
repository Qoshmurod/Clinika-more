import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction, VisitStatus } from '../../common/constants/enums';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Visit } from '../visits/entities/visit.entity';
import { SaveNoteDto } from './dto/medical-record.dto';
import { MedicalNote, MedicalNoteAddendum, NOTE_FIELDS, NoteField, NoteStatus } from './entities/medical-note.entity';

export type NoteTexts = Record<NoteField, string | null>;

export interface NoteView extends NoteTexts {
  id: string;
  status: NoteStatus;
  version: number;
  signedAt: Date | null;
  signedBy: string | null;
  updatedAt: Date;
  addenda: { id: string; text: string; author: string; createdAt: Date }[];
}

export interface DraftRow {
  ticketId: string;
  ticketNumber: string;
  startedAt: Date;
  updatedAt: Date;
  patient: { id: string; patientCode: string; firstName: string; lastName: string; middleName: string | null };
}

const nameOf = (u?: { firstName: string; lastName: string } | null): string => (u ? `${u.lastName} ${u.firstName}`.trim() : '');

export const presentNote = (n: MedicalNote): NoteView => ({
  id: n.id,
  status: n.status,
  version: n.version,
  ...(Object.fromEntries(NOTE_FIELDS.map((f) => [f, n[f]])) as NoteTexts),
  signedAt: n.signedAt,
  signedBy: n.signedBy ? nameOf(n.signedBy) : null,
  updatedAt: n.updatedAt,
  addenda: (n.addenda ?? [])
    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
    .map((a) => ({ id: a.id, text: a.text, author: nameOf(a.author), createdAt: a.createdAt })),
});

/** Writing: only the doctor of the visit. The audit journal gets the names of the changed fields, never the text. */
@Injectable()
export class MedicalNotesService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async ofTicket(ticketId: string, user: AuthUser): Promise<NoteView | null> {
    const visit = await this.ownVisit(this.dataSource.manager, ticketId, user);
    const note = await this.load(this.dataSource.manager, { visitId: visit.id });
    return note && presentNote(note);
  }

  async drafts(user: AuthUser): Promise<DraftRow[]> {
    if (!user.doctorId) return [];
    const notes = await this.dataSource
      .getRepository(MedicalNote)
      .createQueryBuilder('n')
      .innerJoinAndSelect('n.visit', 'v')
      .innerJoinAndSelect('v.patient', 'p')
      .innerJoinAndSelect('v.queueTicket', 't')
      .where("n.doctorId = :d AND n.status = 'DRAFT'", { d: user.doctorId })
      .orderBy('v.startedAt', 'DESC')
      .take(50)
      .getMany();
    return notes.map(({ visit, updatedAt }) => {
      const { id, patientCode, firstName, lastName, middleName } = visit!.patient!;
      return {
        ticketId: visit!.queueTicketId,
        ticketNumber: visit!.queueTicket!.ticketNumber,
        startedAt: visit!.startedAt,
        updatedAt,
        patient: { id, patientCode, firstName, lastName, middleName },
      };
    });
  }

  async save(ticketId: string, dto: SaveNoteDto, sign: boolean, user: AuthUser, meta: RequestMeta): Promise<NoteView> {
    return this.dataSource.transaction(async (manager) => {
      const visit = await this.ownVisit(manager, ticketId, user, true);
      if (visit.status === VisitStatus.CANCELLED) throw new ConflictException('The visit is cancelled');
      const repo = manager.getRepository(MedicalNote);
      const existing = await repo.findOne({ where: { visitId: visit.id } });
      if (existing?.status === 'SIGNED') throw new ConflictException({ code: 'NOTE_SIGNED', message: 'The note is signed and can no longer be changed' });
      if ((existing?.version ?? 0) !== dto.version) {
        throw new ConflictException({ code: 'NOTE_CHANGED', message: 'The note was changed in another window' });
      }
      const texts = Object.fromEntries(NOTE_FIELDS.map((f) => [f, dto[f] ?? null])) as NoteTexts;
      if (!NOTE_FIELDS.some((f) => texts[f])) throw new BadRequestException('The note is empty');
      const changed = NOTE_FIELDS.filter((f) => (existing?.[f] ?? null) !== texts[f]);
      const note = await repo.save(
        repo.create({
          ...existing,
          ...texts,
          visitId: visit.id,
          doctorId: visit.doctorId,
          version: dto.version + 1,
          ...(sign ? { status: 'SIGNED' as const, signedAt: new Date(), signedById: user.id } : {}),
        }),
      );
      if (sign || changed.length) {
        await this.audit.log(
          {
            userId: user.id,
            action: sign ? AuditAction.SIGN : existing ? AuditAction.UPDATE : AuditAction.CREATE,
            module: AUDIT_MODULES.MEDICAL_RECORDS,
            entity: 'MedicalNote',
            entityId: note.id,
            newValue: { patientId: visit.patientId, visitId: visit.id, version: note.version, changedFields: changed },
            description: `Visit note ${sign ? 'signed' : 'draft saved'}`,
            meta,
          },
          manager,
        );
      }
      return presentNote((await this.load(manager, { id: note.id }))!);
    });
  }

  async addAddendum(noteId: string, text: string, user: AuthUser, meta: RequestMeta): Promise<NoteView> {
    return this.dataSource.transaction(async (manager) => {
      const note = await manager.getRepository(MedicalNote).findOne({ where: { id: noteId }, relations: { visit: true } });
      if (!note) throw new NotFoundException('Note not found');
      if (!user.doctorId || (note.doctorId !== user.doctorId && note.visit!.doctorId !== user.doctorId)) throw new ForbiddenException('Not your visit');
      if (note.status !== 'SIGNED') throw new ConflictException('Only a signed note can have an addendum');
      const addendum = await manager.getRepository(MedicalNoteAddendum).save({ noteId, text, authorId: user.id });
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPDATE,
          module: AUDIT_MODULES.MEDICAL_RECORDS,
          entity: 'MedicalNote',
          entityId: noteId,
          newValue: { patientId: note.visit!.patientId, visitId: note.visitId, addendumId: addendum.id },
          description: 'Addendum to a signed visit note',
          meta,
        },
        manager,
      );
      return presentNote((await this.load(manager, { id: noteId }))!);
    });
  }

  private async ownVisit(manager: EntityManager, ticketId: string, user: AuthUser, lock = false): Promise<Visit> {
    const visit = await manager.getRepository(Visit).findOne({ where: { queueTicketId: ticketId }, ...(lock ? { lock: { mode: 'pessimistic_write' as const } } : {}) });
    if (!visit) throw new NotFoundException('The visit has not started');
    if (!user.doctorId || visit.doctorId !== user.doctorId) throw new ForbiddenException('Not your visit');
    return visit;
  }

  private load(manager: EntityManager, where: { id: string } | { visitId: string }): Promise<MedicalNote | null> {
    return manager.getRepository(MedicalNote).findOne({ where, relations: { signedBy: true, addenda: { author: true } } });
  }
}
