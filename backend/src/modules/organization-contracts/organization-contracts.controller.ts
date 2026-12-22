import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiProduces, ApiTags } from '@nestjs/swagger';
import { Response } from 'express';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { PaginationQueryDto } from '../../common/dto/pagination-query.dto';
import { sendFile } from '../../common/files/file-response.util';
import { UploadedFileMap, uploadInterceptor } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import {
  AddContractClientDto,
  CreateOrgContractDto,
  OrgContractOptionsQueryDto,
  OrgContractQueryDto,
  UpdateOrgContractDto,
} from './dto/org-contract.dto';
import { OrganizationContractsService } from './organization-contracts.service';

const CONTRACT_FILES = [
  { name: 'contract', maxCount: 1 as const },
  { name: 'clients', maxCount: 1 as const },
];

@ApiTags('Organization contracts')
@ApiBearerAuth()
@Permissions('CONTRACTS_VIEW')
@Controller('organization-contracts')
export class OrganizationContractsController {
  constructor(private readonly contracts: OrganizationContractsService) {}

  @Get()
  @ApiOperation({ summary: 'List with clientsCount, paymentsCount, hasFile; search by number / organization' })
  findAll(@Query() query: OrgContractQueryDto) {
    return this.contracts.findAll(query);
  }

  @Get('options')
  @Permissions('PAYMENTS_CREATE', 'PAYMENTS_EDIT', 'CONTRACTS_VIEW')
  @ApiOperation({ summary: 'Active contracts within their period (checkout select); isMember for `patientId`' })
  options(@Query() query: OrgContractOptionsQueryDto) {
    return this.contracts.options(query.patientId);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.contracts.findOne(id);
  }

  @Get(':id/clients')
  clients(@Param('id', ParseUUIDPipe) id: string, @Query() query: PaginationQueryDto) {
    return this.contracts.clients(id, query);
  }

  @Get(':id/file')
  @ApiProduces('application/octet-stream')
  @ApiOperation({ summary: 'Download the contract document (attachment, UTF-8 file name)' })
  async file(@Param('id', ParseUUIDPipe) id: string, @Res({ passthrough: true }) res: Response): Promise<StreamableFile> {
    return sendFile(res, await this.contracts.file(id));
  }

  @Post()
  @Permissions('CONTRACTS_MANAGE')
  @UseInterceptors(uploadInterceptor(CONTRACT_FILES))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Create: fields + optional `contract` document (≤ 15 MB) + optional `clients` list (xlsx/xls/csv/docx)' })
  create(@Body() dto: CreateOrgContractDto, @UploadedFiles() files: UploadedFileMap, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.create(dto, files, user, meta);
  }

  @Patch(':id')
  @Permissions('CONTRACTS_MANAGE')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateOrgContractDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.update(id, dto, user, meta);
  }

  @Post(':id/files')
  @HttpCode(HttpStatus.OK)
  @Permissions('CONTRACTS_MANAGE')
  @UseInterceptors(uploadInterceptor(CONTRACT_FILES))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: '`contract` replaces the document, `clients` adds clients from a list' })
  uploadFiles(@Param('id', ParseUUIDPipe) id: string, @UploadedFiles() files: UploadedFileMap, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.uploadFiles(id, files, user, meta);
  }

  @Post(':id/clients')
  @Permissions('CONTRACTS_MANAGE')
  addClient(@Param('id', ParseUUIDPipe) id: string, @Body() dto: AddContractClientDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.addClient(id, dto, user, meta);
  }

  @Delete(':id/clients/:clientId')
  @Permissions('CONTRACTS_MANAGE')
  removeClient(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('clientId', ParseUUIDPipe) clientId: string,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.contracts.removeClient(id, clientId, user, meta);
  }

  @Delete(':id')
  @Permissions('CONTRACTS_MANAGE')
  @ApiOperation({ summary: 'Delete; 409 CONTRACT_HAS_PAYMENTS when payments reference it (deactivate instead)' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.contracts.remove(id, user, meta);
  }
}
