import { BadRequestException, Injectable } from '@nestjs/common';
import { DataSource, EntityManager } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { PersonDraft } from '../../common/files/person-normalizer';
import { MAX_IMPORT_ERRORS, PersonTable, readPersonTable } from '../../common/files/person-table';
import { assertFileType, PATIENT_IMPORT_KINDS, uploadedName } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { dedupe, DedupeResult, duplicateRowErrors } from './domain/import-dedupe';
import { findPatientsByName, insertPatientDrafts, lockPatientBulk } from './patient-bulk';

export const PATIENT_IMPORT_LIMITS = { MAX_ROWS: 5000, PREVIEW: 20 } as const;

/** `POST /patients/import` answer (spec §8.1); `created` only when written (`dryRun=false`). */
export interface PatientImportResult {
  total: number;
  toCreate: number;
  duplicatesInDb: number;
  duplicatesInFile: number;
  skipped: number;
  columns: Record<string, string>;
  preview: PersonDraft[];
  errors: { row: number; message: string }[];
  created?: number;
}

/** Bulk patient import from Excel / CSV: preview (`dryRun`) or write the new patients in one transaction. */
@Injectable()
export class PatientImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async import(file: Express.Multer.File | undefined, dryRun: boolean, user: AuthUser, meta: RequestMeta): Promise<PatientImportResult> {
    if (!file) throw new BadRequestException('Import fayli tanlanmagan');
    const name = uploadedName(file);
    assertFileType(file, PATIENT_IMPORT_KINDS);
    const table = await readPersonTable(file.buffer, name, { maxRows: PATIENT_IMPORT_LIMITS.MAX_ROWS });
    if (table.total > PATIENT_IMPORT_LIMITS.MAX_ROWS) {
      throw new BadRequestException(`Faylda ${PATIENT_IMPORT_LIMITS.MAX_ROWS} tadan ortiq qator bor (${table.total})`);
    }
    if (dryRun) return this.summary(table, await this.plan(this.dataSource.manager, table));

    return this.dataSource.transaction(async (manager) => {
      await lockPatientBulk(manager);
      const plan = await this.plan(manager, table);
      const ids = await insertPatientDrafts(manager, plan.toCreate, user.id);
      const result = this.summary(table, plan, ids.length);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.IMPORT,
          module: AUDIT_MODULES.PATIENTS,
          entity: 'Patient',
          entityId: null,
          newValue: {
            file: name,
            total: result.total,
            created: ids.length,
            duplicatesInDb: result.duplicatesInDb,
            duplicatesInFile: result.duplicatesInFile,
            skipped: result.skipped,
          },
          description: `Patients imported from ${name}: ${ids.length} created`,
          meta,
        },
        manager,
      );
      return result;
    });
  }

  private async plan(manager: EntityManager, table: PersonTable): Promise<DedupeResult> {
    const existing = [...(await findPatientsByName(manager, table.drafts)).values()].flat();
    return dedupe(table.drafts, existing);
  }

  private summary(table: PersonTable, plan: DedupeResult, created?: number): PatientImportResult {
    return {
      total: table.total,
      toCreate: plan.toCreate.length,
      duplicatesInDb: plan.duplicatesInDb,
      duplicatesInFile: plan.duplicatesInFile,
      skipped: table.skipped,
      columns: table.columns,
      preview: plan.toCreate.slice(0, PATIENT_IMPORT_LIMITS.PREVIEW),
      // skipped rows and duplicate rows ("bazada bor" / "faylda takror"): every row that is not created, by row
      errors: [...table.errors, ...duplicateRowErrors(plan.duplicates, table.draftRows)].sort((a, b) => a.row - b.row).slice(0, MAX_IMPORT_ERRORS),
      ...(created === undefined ? {} : { created }),
    };
  }
}
