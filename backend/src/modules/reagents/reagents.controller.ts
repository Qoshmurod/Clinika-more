import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { BranchRequired } from '../../common/branch-scope/branch.decorators';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreateReagentDto, ExpiringQueryDto, ReagentMovementDto, ReagentMovementQueryDto, ReagentQueryDto, UpdateReagentDto } from './dto/reagent.dto';
import { ReagentsService } from './reagents.service';

@ApiTags('Reagents')
@ApiBearerAuth()
@Permissions('REAGENTS_VIEW', 'REAGENTS_STOCK', 'REAGENTS_MANAGE')
@BranchRequired()
@Controller('reagents')
export class ReagentsController {
  constructor(private readonly reagents: ReagentsService) {}

  @Get()
  @ApiOperation({ summary: 'List: search, departmentId, status (ok|low|out), active; sortBy name, quantity, updatedAt, createdAt' })
  findAll(@Query() query: ReagentQueryDto) {
    return this.reagents.findAll(query);
  }

  @Get('summary')
  @ApiOperation({ summary: 'Active reagents: total, low (at or below the minimum), out (nothing left)' })
  summary() {
    return this.reagents.summary();
  }

  @Get('expiring')
  @ApiOperation({ summary: 'Batches in stock that expire within `days` (default 30) or already expired, earliest first' })
  expiring(@Query() query: ExpiringQueryDto) {
    return this.reagents.expiring(query);
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.reagents.findOne(id);
  }

  @Get(':id/movements')
  @ApiOperation({ summary: 'Stock ledger of a reagent, newest first' })
  movements(@Param('id', ParseUUIDPipe) id: string, @Query() query: ReagentMovementQueryDto) {
    return this.reagents.movements(id, query);
  }

  @Get(':id/lots')
  @ApiOperation({ summary: 'Batches (lots) of a reagent with expiry dates; the ones in stock first' })
  lots(@Param('id', ParseUUIDPipe) id: string) {
    return this.reagents.lots(id);
  }

  @Post()
  @Permissions('REAGENTS_MANAGE')
  @ApiOperation({ summary: 'Create; `initialQuantity` is recorded as the first IN movement. 409 REAGENT_NAME_TAKEN' })
  create(@Body() dto: CreateReagentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.create(dto, user, meta);
  }

  @Patch(':id')
  @Permissions('REAGENTS_MANAGE')
  @ApiOperation({ summary: 'Edit name, unit, department, minimum, note, active. The stock changes only through movements' })
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateReagentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.update(id, dto, user, meta);
  }

  @Post(':id/movements')
  @Permissions('REAGENTS_STOCK', 'REAGENTS_MANAGE')
  @ApiOperation({ summary: 'IN (optional expiresOn + lotNumber records a batch) / OUT / ADJUST (counted stock, note required). Decreases use batches first-expired-first-out. 400 LOT_EXPIRED, 409 REAGENT_NOT_ENOUGH, 409 REAGENT_INACTIVE' })
  move(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ReagentMovementDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.reagents.move(id, dto, user, meta);
  }
}
