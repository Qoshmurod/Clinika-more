import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { extname } from 'path';
import { DataSource } from 'typeorm';
import { AuditAction } from '../../common/constants/enums';
import { paginated, Paginated } from '../../common/dto/paginated';
import { escapeLike, resolveSort } from '../../common/dto/pagination-query.dto';
import { assertFileType, DOCUMENT_KINDS, mimeOf, uploadedName } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { pickUserRef } from '../../common/utils/person.util';
import { AUDIT_MODULES } from '../audit/audit.constants';
import { AuditService } from '../audit/audit.service';
import { OrgContractRef } from '../organization-contracts/organization-contracts.service';
import { Contract } from '../payments/entities/contract.entity';
import { GuaranteeLetterQueryDto, UploadGuaranteeLetterDto } from './dto/guarantee-letter.dto';
import { GuaranteeLetter, GuaranteeLetterKind } from './entities/guarantee-letter.entity';

export interface GuaranteeLetterView {
  id: string;
  title: string;
  kind: GuaranteeLetterKind;
  note: string | null;
  fileName: string;
  fileMime: string;
  fileSize: number;
  contract: OrgContractRef | null;
  createdBy: { id: string; firstName: string; lastName: string } | null;
  createdAt: Date;
}

const SORTS = { createdAt: 'l.createdAt', title: 'l.title' };
const MAX_TITLE = 200;

const present = (l: GuaranteeLetter): GuaranteeLetterView => ({
  id: l.id,
  title: l.title,
  kind: l.kind,
  note: l.note,
  fileName: l.fileName,
  fileMime: l.fileMime,
  fileSize: l.fileSize,
  contract: l.contract ? { id: l.contract.id, contractNumber: l.contract.contractNumber, organization: l.contract.organization } : null,
  createdBy: pickUserRef(l.createdBy),
  createdAt: l.createdAt,
});

/** Guarantee letters and templates (spec §7): upload, list, download, delete. */
@Injectable()
export class GuaranteeLettersService {
  constructor(
    private readonly dataSource: DataSource,
    private readonly audit: AuditService,
  ) {}

  async findAll(query: GuaranteeLetterQueryDto): Promise<Paginated<GuaranteeLetterView>> {
    const qb = this.dataSource
      .getRepository(GuaranteeLetter)
      .createQueryBuilder('l')
      .leftJoin('l.contract', 'c')
      .addSelect(['c.id', 'c.contractNumber', 'c.organization'])
      .leftJoin('l.createdBy', 'cb')
      .addSelect(['cb.id', 'cb.firstName', 'cb.lastName']);
    if (query.kind) qb.andWhere('l.kind = :kind', { kind: query.kind });
    if (query.contractId) qb.andWhere('l.contractId = :contractId', { contractId: query.contractId });
    if (query.search) {
      qb.andWhere(
        "(l.title ILIKE :s ESCAPE '\\' OR l.fileName ILIKE :s ESCAPE '\\' OR l.note ILIKE :s ESCAPE '\\' OR c.contractNumber ILIKE :s ESCAPE '\\' OR c.organization ILIKE :s ESCAPE '\\')",
        { s: `%${escapeLike(query.search)}%` },
      );
    }
    qb.orderBy(resolveSort(query.sortBy, SORTS), query.sortOrder).addOrderBy('l.id').skip(query.skip).take(query.limit);
    const [rows, total] = await qb.getManyAndCount();
    return paginated(rows.map(present), total, query.page, query.limit);
  }

  async file(id: string): Promise<{ name: string; mime: string; data: Buffer }> {
    const letter = await this.dataSource.getRepository(GuaranteeLetter).createQueryBuilder('l').addSelect('l.fileData').where('l.id = :id', { id }).getOne();
    if (!letter?.fileData) throw new NotFoundException('Guarantee letter not found');
    return { name: letter.fileName, mime: letter.fileMime, data: letter.fileData };
  }

  async create(dto: UploadGuaranteeLetterDto, file: Express.Multer.File | undefined, user: AuthUser, meta: RequestMeta): Promise<GuaranteeLetterView> {
    if (!file) throw new BadRequestException('Kafolat xati fayli tanlanmagan');
    const mime = mimeOf(assertFileType(file, DOCUMENT_KINDS));
    const fileName = uploadedName(file);
    const id = await this.dataSource.transaction(async (manager) => {
      let contract: Contract | null = null;
      if (dto.contractId) {
        contract = await manager.getRepository(Contract).findOne({ where: { id: dto.contractId } });
        if (!contract) throw new BadRequestException('Tashkilot shartnomasi topilmadi');
      }
      const repo = manager.getRepository(GuaranteeLetter);
      const saved = await repo.save(
        repo.create({
          title: (dto.title ?? fileName.slice(0, fileName.length - extname(fileName).length)).slice(0, MAX_TITLE) || fileName,
          kind: dto.kind,
          contractId: contract?.id ?? null,
          note: dto.note ?? null,
          fileName,
          fileMime: mime,
          fileSize: file.size,
          fileData: file.buffer,
          createdById: user.id,
        }),
      );
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.UPLOAD,
          module: AUDIT_MODULES.GUARANTEE_LETTERS,
          entity: 'GuaranteeLetter',
          entityId: saved.id,
          newValue: { title: saved.title, kind: saved.kind, fileName, fileSize: file.size, contractNumber: contract?.contractNumber ?? null },
          description: `Guarantee ${saved.kind === GuaranteeLetterKind.TEMPLATE ? 'template' : 'letter'} uploaded: ${saved.title}`,
          meta,
        },
        manager,
      );
      return saved.id;
    });
    return this.findOne(id);
  }

  async remove(id: string, user: AuthUser, meta: RequestMeta): Promise<{ ok: true }> {
    await this.dataSource.transaction(async (manager) => {
      const repo = manager.getRepository(GuaranteeLetter);
      const letter = await repo.findOne({ where: { id }, relations: { contract: true } });
      if (!letter) throw new NotFoundException('Guarantee letter not found');
      await repo.delete(id);
      await this.audit.log(
        {
          userId: user.id,
          action: AuditAction.DELETE,
          module: AUDIT_MODULES.GUARANTEE_LETTERS,
          entity: 'GuaranteeLetter',
          entityId: id,
          oldValue: { title: letter.title, kind: letter.kind, fileName: letter.fileName, contractNumber: letter.contract?.contractNumber ?? null },
          description: `Guarantee ${letter.kind === GuaranteeLetterKind.TEMPLATE ? 'template' : 'letter'} deleted: ${letter.title}`,
          meta,
        },
        manager,
      );
    });
    return { ok: true };
  }

  private async findOne(id: string): Promise<GuaranteeLetterView> {
    const letter = await this.dataSource
      .getRepository(GuaranteeLetter)
      .findOne({ where: { id }, relations: { contract: true, createdBy: true } });
    if (!letter) throw new NotFoundException('Guarantee letter not found');
    return present(letter);
  }
}
