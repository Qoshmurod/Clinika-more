import { EntityManager } from 'typeorm';
import { normalizeName, PersonDraft, personKey } from '../../common/files/person-normalizer';
import { Patient } from './entities/patient.entity';

/** Rows per INSERT / lookup statement in bulk imports (spec §6.3). */
export const BULK_BATCH = 500;

/**
 * Patient import and contract client lists both create patients from files: one such transaction at a time, so two
 * parallel uploads of the same people cannot both create them.
 */
export const lockPatientBulk = async (manager: EntityManager): Promise<void> => {
  await manager.query(`SELECT pg_advisory_xact_lock(hashtext('patient-bulk'))`);
};

/** An existing patient as the list matching needs it. */
export interface PatientCandidate {
  id: string;
  patientCode: string;
  lastName: string;
  firstName: string;
  middleName: string | null;
  phone: string | null;
  birthDate: string | null;
  address: string | null;
}

export const chunk = <T>(items: T[], size = BULK_BATCH): T[][] => {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size));
  return out;
};

/** SQL twin of `normalizeName` (apostrophes removed, spaces collapsed, lower case). */
const sqlName = (column: string): string =>
  `lower(regexp_replace(btrim(translate(${column}, '‘’ʻʼ\`''ʹ´', '')), '\\s+', ' ', 'g'))`;

/**
 * Existing patients whose surname + name equal one of the drafts' (case / apostrophe / spacing insensitive),
 * grouped by `personKey`, oldest first. One statement for all keys (one array parameter): the name expression is
 * computed once per patient row, not once per 500-key chunk.
 */
export const findPatientsByName = async (manager: EntityManager, drafts: Pick<PersonDraft, 'lastName' | 'firstName'>[]): Promise<Map<string, PatientCandidate[]>> => {
  const keys = [...new Set(drafts.map((d) => `${normalizeName(d.lastName)}|${normalizeName(d.firstName)}`))];
  const byKey = new Map<string, PatientCandidate[]>();
  if (!keys.length) return byKey;
  const rows = await manager
    .getRepository(Patient)
    .createQueryBuilder('p')
    .select(['p.id', 'p.patientCode', 'p.lastName', 'p.firstName', 'p.middleName', 'p.phone', 'p.birthDate', 'p.address', 'p.createdAt'])
    .where(`${sqlName('p.last_name')} || '|' || ${sqlName('p.first_name')} = ANY(:keys)`, { keys })
    .orderBy('p.createdAt', 'ASC')
    .getMany();
  for (const p of rows) {
    const key = personKey(p);
    const candidate: PatientCandidate = {
      id: p.id,
      patientCode: p.patientCode,
      lastName: p.lastName,
      firstName: p.firstName,
      middleName: p.middleName,
      phone: p.phone,
      birthDate: p.birthDate,
      address: p.address,
    };
    byKey.set(key, [...(byKey.get(key) ?? []), candidate]);
  }
  return byKey;
};

/** Inserts new patients (500 per statement); returns their ids in input order. */
export const insertPatientDrafts = async (manager: EntityManager, drafts: PersonDraft[], actorId: string): Promise<string[]> => {
  const ids: string[] = [];
  for (const part of chunk(drafts)) {
    const result = await manager.getRepository(Patient).insert(
      part.map((d) => ({
        lastName: d.lastName,
        firstName: d.firstName,
        middleName: d.middleName,
        phone: d.phone,
        birthDate: d.birthDate,
        gender: d.gender,
        address: d.address,
        passport: d.passport,
        createdById: actorId,
      })),
    );
    ids.push(...result.identifiers.map((i) => String(i.id)));
  }
  return ids;
};

/** Fills only the empty phone / address of existing patients (never overwrites what is there). */
export const fillPatientContacts = async (manager: EntityManager, updates: { id: string; phone: string | null; address: string | null }[]): Promise<void> => {
  for (const part of chunk(updates)) {
    const params: unknown[] = [];
    const values = part.map((u) => {
      params.push(u.id, u.phone, u.address);
      const n = params.length;
      return `($${n - 2}::uuid, $${n - 1}::varchar, $${n}::varchar)`;
    });
    await manager.query(
      `UPDATE patients p SET phone = COALESCE(p.phone, v.phone), address = COALESCE(p.address, v.address), updated_at = now()
       FROM (VALUES ${values.join(', ')}) AS v(id, phone, address) WHERE p.id = v.id`,
      params,
    );
  }
};
