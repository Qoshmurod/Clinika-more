import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post, Put, Query, Res, StreamableFile } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { sendFile } from '../../common/files/file-response.util';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { ContractDocumentsPdfService } from './contract-documents-pdf.service';
import { ContractDocumentsService } from './contract-documents.service';
import { monthBounds } from './domain/statement';
import { CreateSettlementDto, DocumentKindParam, DocumentQueryDto, MonthQueryDto, SaveRequisitesDto } from './dto/contract-documents.dto';

const FILE_PREFIX = { act: 'dalolatnoma', invoice: 'hisob-faktura', register: 'bemorlar-royxati', reconciliation: 'solishtirma' } as const;
const safe = (s: string) => s.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '');

@ApiTags('Organization contract documents')
@ApiBearerAuth()
@Permissions('CONTRACTS_VIEW', 'CONTRACTS_MANAGE')
@BranchRequired()
@Controller('organization-contracts')
export class ContractDocumentsController {
  constructor(
    private readonly docs: ContractDocumentsService,
    private readonly pdf: ContractDocumentsPdfService,
  ) {}

  @Get('documents/month')
  @ApiOperation({ summary: 'Every active contract (and any with activity) for a month: services, organization payments, balance' })
  overview(@Query() query: MonthQueryDto) {
    return this.docs.monthOverview(query.month);
  }

  @Get('documents/month/:kind')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'One PDF with the act / invoice / register of every contract that had services in the month' })
  async monthPdf(@Param() p: DocumentKindParam, @Query() query: MonthQueryDto, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    const rows = (await this.docs.monthOverview(query.month)).filter((r) => r.paymentsCount > 0);
    let data: Buffer;
    if (p.kind === 'reconciliation') {
      const { from, to } = monthBounds(query.month);
      data = await this.pdf.render('reconciliation', await Promise.all(rows.map((r) => this.docs.reconciliation(r.contract.id, from, to))));
    } else {
      data = await this.pdf.render(p.kind, await Promise.all(rows.map((r) => this.docs.monthStatement(r.contract.id, query.month))));
    }
    return sendFile(res, { name: `${FILE_PREFIX[p.kind]}-${query.month}.pdf`, mime: 'application/pdf', data });
  }

  @Get(':id/requisites')
  requisites(@Param('id', ParseUUIDPipe) id: string) {
    return this.docs.head(id);
  }

  @Put(':id/requisites')
  @Permissions('CONTRACTS_MANAGE')
  @ApiOperation({ summary: "The organization's STIR, address, bank details and signatories (printed on its documents)" })
  saveRequisites(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveRequisitesDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.docs.saveRequisites(id, dto, user, meta);
  }

  @Get(':id/settlements')
  @ApiOperation({ summary: 'Money the organization paid (newest first); optional dateFrom / dateTo' })
  settlements(@Param('id', ParseUUIDPipe) id: string, @Query() query: DocumentQueryDto) {
    return this.docs.settlements(id, query.dateFrom, query.dateTo);
  }

  @Post(':id/settlements')
  @Permissions('CONTRACTS_MANAGE')
  @ApiOperation({ summary: 'Record a payment received from the organization (credit side of the reconciliation)' })
  addSettlement(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateSettlementDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.docs.addSettlement(id, dto, user, meta);
  }

  @Delete(':id/settlements/:settlementId')
  @Permissions('CONTRACTS_MANAGE')
  removeSettlement(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('settlementId', ParseUUIDPipe) settlementId: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.docs.removeSettlement(id, settlementId, user, meta);
  }

  @Get(':id/statement')
  @ApiOperation({ summary: 'Month figures behind the act and invoice: services by name, refunds, total, patient register (default: last month)' })
  async statement(@Param('id', ParseUUIDPipe) id: string, @Query() query: DocumentQueryDto) {
    return this.docs.monthStatement(id, query.month ?? (await this.docs.defaultMonth()));
  }

  @Get(':id/reconciliation')
  @ApiOperation({ summary: 'Reconciliation figures: opening balance, services by day, organization payments, closing balance' })
  async reconciliation(@Param('id', ParseUUIDPipe) id: string, @Query() query: DocumentQueryDto) {
    const { from, to } = await this.period(query);
    return this.docs.reconciliation(id, from, to);
  }

  @Get(':id/documents/:kind')
  @ApiProduces('application/pdf')
  @ApiOperation({ summary: 'PDF: act | invoice | register (?month) or reconciliation (?dateFrom&dateTo, default the month)' })
  async document(@Param('id', ParseUUIDPipe) id: string, @Param() p: DocumentKindParam, @Query() query: DocumentQueryDto, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    if (p.kind === 'reconciliation') {
      const { from, to } = await this.period(query);
      const r = await this.docs.reconciliation(id, from, to);
      const data = await this.pdf.render('reconciliation', [r]);
      return sendFile(res, { name: `${FILE_PREFIX.reconciliation}-${safe(r.contract.contractNumber)}-${from}-${to}.pdf`, mime: 'application/pdf', data });
    }
    const month = query.month ?? (await this.docs.defaultMonth());
    const st = await this.docs.monthStatement(id, month);
    const data = await this.pdf.render(p.kind, [st]);
    return sendFile(res, { name: `${FILE_PREFIX[p.kind]}-${safe(st.contract.contractNumber)}-${month}.pdf`, mime: 'application/pdf', data });
  }

  private async period(query: DocumentQueryDto): Promise<{ from: string; to: string }> {
    if (query.dateFrom && query.dateTo) return { from: query.dateFrom.slice(0, 10), to: query.dateTo.slice(0, 10) };
    return monthBounds(query.month ?? (await this.docs.defaultMonth()));
  }
}
