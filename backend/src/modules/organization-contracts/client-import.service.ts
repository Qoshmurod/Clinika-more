import { Injectable } from '@nestjs/common';
import { EntityManager, In } from 'typeorm';
import { compatible, PersonDraft, personKey } from '../../common/files/person-normalizer';
import { chunk, fillPatientContacts, findPatientsByName, insertPatientDrafts, lockPatientBulk, PatientCandidate } from '../patients/patient-bulk';
import { ContractClient } from './entities/contract-client.entity';

/** `POST /organization-contracts` import summary (spec §6.2); `total` = all non-empty data rows. */
export interface ImportResult {
  total: number;
  created: number;
  linked: number;
  alreadyInList: number;
  skipped: number;
  columns: Record<string, string>;
  errors: { row: number; message: string }[];
}

export type AttachResult = Omit<ImportResult, 'columns' | 'errors' | 'skipped'> & {
  /**
   * Rows (index into `drafts`) that fit several existing patients, none of them on the list yet: not linked — the
   * caller reports them as skipped so a person adds the right patient by hand.
   */
  ambiguous: { index: number; patientCodes: string[] }[];
};

/** A patient to be created, merged from every compatible row of the same person in the file. */
interface NewPerson {
  draft: PersonDraft;
  id?: string;
}

type Resolution =
  | { kind: 'existing'; patient: PatientCandidate }
  | { kind: 'new'; person: NewPerson }
  | { kind: 'ambiguous'; matches: PatientCandidate[] };

/**
 * Puts a client list on a contract (spec §6.3): each row is linked to the existing patient with the same surname + name
 * whose phone / birth / patronymic do not contradict (empty phone and address are filled), otherwise a new patient is
 * created — repeated rows of one person collapse into one (namesakes with different patronymics stay two people).
 * Runs in the caller's transaction, 500 rows per statement.
 */
@Injectable()
export class ClientImportService {
  async attach(manager: EntityManager, contractId: string, drafts: PersonDraft[], actorId: string): Promise<AttachResult> {
    const result: AttachResult = { total: drafts.length, created: 0, linked: 0, alreadyInList: 0, ambiguous: [] };
    if (!drafts.length) return result;
    await lockPatientBulk(manager);

    const existing = await findPatientsByName(manager, drafts);
    const fresh = new Map<string, NewPerson[]>();
    const filled = new Map<string, PatientCandidate>();
    const resolved: { draft: PersonDraft; to: Resolution }[] = [];
    for (const draft of drafts) {
      const key = personKey(draft);
      const matches = existing.get(key)?.filter((p) => compatible(draft, p)) ?? [];
      if (matches.length > 1) {
        resolved.push({ draft, to: { kind: 'ambiguous', matches } });
        continue;
      }
      const [match] = matches;
      if (match) {
        if ((!match.phone && draft.phone) || (!match.address && draft.address)) {
          match.phone ||= draft.phone;
          match.address ||= draft.address;
          filled.set(match.id, match);
        }
        resolved.push({ draft, to: { kind: 'existing', patient: match } });
        continue;
      }
      const same = fresh.get(key) ?? [];
      let person = same.find((p) => compatible(draft, p.draft));
      if (person) {
        const d = person.draft;
        person.draft = {
          ...d,
          middleName: d.middleName ?? draft.middleName,
          phone: d.phone ?? draft.phone,
          birthDate: d.birthDate ?? draft.birthDate,
          birthYear: d.birthYear ?? draft.birthYear,
          gender: d.gender ?? draft.gender,
          address: d.address ?? draft.address,
          passport: d.passport ?? draft.passport,
        };
      } else {
        person = { draft };
        fresh.set(key, [...same, person]);
      }
      resolved.push({ draft, to: { kind: 'new', person } });
    }

    const newPeople = [...fresh.values()].flat();
    const ids = await insertPatientDrafts(manager, newPeople.map((p) => p.draft), actorId);
    newPeople.forEach((p, i) => (p.id = ids[i]));
    await fillPatientContacts(manager, [...filled.values()].map(({ id, phone, address }) => ({ id, phone, address })));

    const known = new Set<string>();
    for (const { to } of resolved) {
      if (to.kind === 'existing') known.add(to.patient.id);
      if (to.kind === 'ambiguous') to.matches.forEach((m) => known.add(m.id));
    }
    const inList = new Set<string>();
    for (const part of chunk([...known])) {
      const rows = await manager.getRepository(ContractClient).find({ where: { contractId, patientId: In(part) }, select: { patientId: true } });
      rows.forEach((r) => inList.add(r.patientId));
    }

    const links: Pick<ContractClient, 'contractId' | 'patientId' | 'position'>[] = [];
    resolved.forEach(({ draft, to }, index) => {
      if (to.kind === 'ambiguous') {
        // one of the namesakes is already on the list → nothing to decide
        if (to.matches.some((m) => inList.has(m.id))) result.alreadyInList++;
        else result.ambiguous.push({ index, patientCodes: to.matches.map((m) => m.patientCode) });
        return;
      }
      const patientId = to.kind === 'new' ? to.person.id! : to.patient.id;
      if (inList.has(patientId)) {
        result.alreadyInList++;
        return;
      }
      inList.add(patientId);
      if (to.kind === 'new') result.created++;
      else result.linked++;
      links.push({ contractId, patientId, position: draft.position });
    });
    for (const part of chunk(links)) {
      await manager.createQueryBuilder().insert().into(ContractClient).values(part).orIgnore().execute();
    }
    return result;
  }
}
