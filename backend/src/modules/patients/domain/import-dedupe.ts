import { compatible, PersonDraft, personKey } from '../../../common/files/person-normalizer';

/** An existing patient as the duplicate check sees it. */
export interface ExistingPerson {
  lastName: string;
  firstName: string;
  middleName?: string | null;
  phone: string | null;
  birthDate: string | null;
  patientCode?: string;
}

/** A draft that is not created: `patientCode` — it is that existing patient; `inFileOf` — it repeats that earlier draft. */
export type Duplicate = { index: number; patientCode: string } | { index: number; inFileOf: number };

export interface DedupeResult {
  toCreate: PersonDraft[];
  duplicatesInDb: number;
  duplicatesInFile: number;
  /** Every duplicate draft (index into the input), in input order. */
  duplicates: Duplicate[];
}

/**
 * Patient import duplicate rule (spec §8.1): same surname + name (case / apostrophes ignored) whose phone, birth
 * date / year and patronymic do not contradict. A duplicate of an existing patient is skipped; a repeat inside the
 * file collapses into its first row, which takes over the values the first row lacks.
 */
export const dedupe = (drafts: PersonDraft[], existing: ExistingPerson[]): DedupeResult => {
  const known = new Map<string, ExistingPerson[]>();
  for (const p of existing) known.set(personKey(p), [...(known.get(personKey(p)) ?? []), p]);
  const fresh = new Map<string, { draft: PersonDraft; index: number }[]>();
  const toCreate: PersonDraft[] = [];
  const duplicates: Duplicate[] = [];
  let duplicatesInDb = 0;
  let duplicatesInFile = 0;
  drafts.forEach((draft, index) => {
    const key = personKey(draft);
    const inDb = known.get(key)?.find((p) => compatible(draft, p));
    if (inDb) {
      duplicatesInDb++;
      duplicates.push({ index, patientCode: inDb.patientCode ?? '' });
      return;
    }
    const same = fresh.get(key) ?? [];
    const earlier = same.find((d) => compatible(draft, d.draft));
    if (earlier) {
      duplicatesInFile++;
      duplicates.push({ index, inFileOf: earlier.index });
      const first = earlier.draft;
      const merged: PersonDraft = {
        ...first,
        middleName: first.middleName ?? draft.middleName,
        phone: first.phone ?? draft.phone,
        birthDate: first.birthDate ?? draft.birthDate,
        birthYear: first.birthYear ?? draft.birthYear,
        gender: first.gender ?? draft.gender,
        address: first.address ?? draft.address,
        passport: first.passport ?? draft.passport,
        position: first.position ?? draft.position,
      };
      earlier.draft = merged;
      toCreate[toCreate.indexOf(first)] = merged;
      return;
    }
    fresh.set(key, [...same, { draft, index }]);
    toCreate.push(draft);
  });
  return { toCreate, duplicatesInDb, duplicatesInFile, duplicates };
};

/** Duplicate drafts as import errors (the user sees where those rows went), by row; `draftRows[i]` = file row of draft i. */
export const duplicateRowErrors = (duplicates: Duplicate[], draftRows: number[]): { row: number; message: string }[] =>
  duplicates
    .map((d) => ({
      row: draftRows[d.index],
      message:
        'patientCode' in d
          ? `Bazada bor${d.patientCode ? ` (${d.patientCode})` : ''} — qo‘shilmaydi`
          : `Faylda takror — ${draftRows[d.inFileOf]}-qator bilan birlashtirildi`,
    }))
    .sort((a, b) => a.row - b.row);
