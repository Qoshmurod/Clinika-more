import { BadRequestException, Injectable } from '@nestjs/common';
import { createHash } from 'crypto';
import { DataSource, In } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { readSheets } from '../../common/files/table-reader';
import { assertFileType, uploadedName } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { Reagent } from '../reagents/entities/reagent.entity';
import { MedicalService } from '../services/entities/service.entity';
import { mediumPerTest, mediumUnitDivisor, roundNorm } from './domain/reagent-control';
import { bestMatch, canonicalUnit, ImportedBlock, parseNormSheets } from './domain/norm-import';
import { NormImportApplyDto } from './dto/lab-control.dto';
import { ReagentNorm } from './entities/reagent-control.entities';
import { NormChange, ReagentControlService } from './reagent-control.service';

const IMPORT_ROWS = 5000;
/** A prepared-medium volume per analysis above this is almost surely a typo (one monthly sheet of a real workbook had 40 L). */
const MEDIUM_LITERS_SUSPICIOUS = 2;

export interface NormImportLine {
  name: string;
  unit: string | null;
  sourceRow: number;
  amount: number | null;
  mediumLiters: number | null;
  powderGramsPerLiter: number | null;
  reagent: { id: string; name: string; unit: string; score: number } | null;
  /** The per-test amount in the matched reagent's unit (culture media: liters × g/L ÷ 1 or 1000). */
  perTest: number | null;
  warnings: string[];
}

export interface NormImportBlock {
  key: string;
  sheet: string;
  alsoIn: string[];
  sourceRow: number;
  title: string;
  kind: 'standard' | 'medium';
  service: { id: string; name: string; score: number; currentNorms: number } | null;
  lines: NormImportLine[];
}

export interface NormImportPreview {
  fileName: string;
  sha256: string;
  blocks: NormImportBlock[];
}

/**
 * Norm import from the labs' signed workbooks: `preview` only reads the file and suggests matches, nothing changes;
 * `apply` writes what a person confirmed (the same validation, audit and NORM_CHANGED alert as editing by hand).
 */
@Injectable()
export class NormImportService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
    private readonly norms: ReagentControlService,
  ) {}

  async preview(file: Express.Multer.File | undefined): Promise<NormImportPreview> {
    if (!file) throw new BadRequestException('Fayl yuklanmadi');
    assertFileType(file, ['xlsx', 'xls']);
    const fileName = uploadedName(file);
    const sheets = await readSheets(file.buffer, fileName, { maxRows: IMPORT_ROWS });
    const blocks = parseNormSheets(sheets);
    if (!blocks.length) throw new BadRequestException('Faylda me’yor jadvali topilmadi («Перечень / Ед. измер. / Количество» yoki ozuqa muhit sarlavhasi)');
    const [services, reagents, counts] = await Promise.all([
      this.dataSource.getRepository(MedicalService).find({ where: { isActive: true }, select: { id: true, name: true, nameRu: true } }),
      this.dataSource.getRepository(Reagent).find({ where: { isActive: true }, select: { id: true, name: true, unit: true } }),
      this.dataSource.getRepository(ReagentNorm).createQueryBuilder('n').select('n.service_id', 'id').addSelect('COUNT(*)::int', 'n').groupBy('n.service_id').getRawMany<{ id: string; n: number }>(),
    ]);
    const serviceNames = services.flatMap((s) => [{ id: s.id, name: s.name, label: s.name }, ...(s.nameRu ? [{ id: s.id, name: s.nameRu, label: s.name }] : [])]);
    return {
      fileName,
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
      blocks: blocks.map((b) => this.previewBlock(b, serviceNames, reagents, counts)),
    };
  }

  private previewBlock(
    block: ImportedBlock,
    services: { id: string; name: string; label: string }[],
    reagents: Pick<Reagent, 'id' | 'name' | 'unit'>[],
    counts: { id: string; n: number }[],
  ): NormImportBlock {
    const s = bestMatch(block.title, services, 0.4);
    return {
      key: block.key,
      sheet: block.sheet,
      alsoIn: block.alsoIn,
      sourceRow: block.sourceRow,
      title: block.title,
      kind: block.kind,
      service: s ? { id: s.item.id, name: s.item.label, score: round2(s.score), currentNorms: counts.find((c) => c.id === s.item.id)?.n ?? 0 } : null,
      lines: block.lines.map((line) => {
        const m = bestMatch(line.name, reagents);
        const warnings: string[] = [];
        let perTest: number | null = null;
        if (m) {
          if (line.mediumLiters !== undefined && line.powderGramsPerLiter !== undefined) {
            const divisor = mediumUnitDivisor(m.item.unit);
            if (divisor) perTest = roundNorm(mediumPerTest(line.mediumLiters, line.powderGramsPerLiter, divisor));
            else warnings.push('MEDIUM_UNIT');
          } else if (line.amount !== undefined) {
            perTest = roundNorm(line.amount);
            const fileUnit = canonicalUnit(line.unit);
            if (fileUnit && fileUnit !== canonicalUnit(m.item.unit)) warnings.push('UNIT_DIFFERS');
          }
        }
        if ((line.mediumLiters ?? 0) > MEDIUM_LITERS_SUSPICIOUS) warnings.push('LITERS_SUSPICIOUS');
        if (line.amount !== undefined && roundNorm(line.amount) !== line.amount) warnings.push('ROUNDED');
        return {
          name: line.name,
          unit: line.unit,
          sourceRow: line.sourceRow,
          amount: line.amount ?? null,
          mediumLiters: line.mediumLiters ?? null,
          powderGramsPerLiter: line.powderGramsPerLiter ?? null,
          reagent: m ? { id: m.item.id, name: m.item.name, unit: m.item.unit, score: round2(m.score) } : null,
          perTest,
          warnings,
        };
      }),
    };
  }

  /** Writes the confirmed norms of every service in one transaction: all or nothing. */
  async apply(dto: NormImportApplyDto, user: AuthUser, meta: RequestMeta): Promise<{ services: number; norms: number }> {
    const ids = dto.services.map((s) => s.serviceId);
    if (new Set(ids).size !== ids.length) throw new BadRequestException('Bir xizmat ikki marta tanlangan');
    const source = `${dto.fileName} (sha256 ${dto.sha256.slice(0, 12)})`;
    const changes = await this.dataSource.transaction(async (manager) => {
      const found = await manager.getRepository(MedicalService).count({ where: { id: In(ids) } });
      if (found !== ids.length) throw new BadRequestException('Xizmat topilmadi');
      const out: NormChange[] = [];
      for (const s of dto.services) out.push(await this.norms.applyNorms(manager, s.serviceId, s.items, s.mode, user, meta, source));
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.IMPORT,
          module: AUDIT_MODULES.LAB_CONTROL,
          entity: 'ReagentNorm',
          entityId: null,
          newValue: { fileName: dto.fileName, sha256: dto.sha256, services: dto.services.map((s) => ({ serviceId: s.serviceId, mode: s.mode, items: s.items.length })) },
          description: `Reagent norms imported from ${dto.fileName}: ${dto.services.length} services`,
          meta,
        },
        manager,
      );
      return out;
    });
    this.norms.notifyNormChanges(changes, user, source);
    return { services: dto.services.length, norms: dto.services.reduce((n, s) => n + s.items.length, 0) };
  }
}

const round2 = (n: number) => Math.round(n * 100) / 100;
