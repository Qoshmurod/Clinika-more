import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import {
  CreateEquipmentDto,
  CreateEquipmentEventDto,
  CreateQcMaterialDto,
  CreateQcResultDto,
  EquipmentQueryDto,
  QcCorrectiveActionDto,
  QcMaterialQueryDto,
  QcResultsQueryDto,
  UpdateEquipmentDto,
  UpdateQcMaterialDto,
} from './dto/equipment.dto';
import { EquipmentService } from './equipment.service';
import { QcService } from './qc.service';

@ApiTags('Equipment')
@ApiBearerAuth()
@Permissions('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'QC_ENTER', 'QC_MANAGE')
@Controller('equipment')
export class EquipmentController {
  constructor(private readonly equipment: EquipmentService) {}

  @Get()
  @ApiOperation({ summary: 'List: search, status, departmentId, due (soon | overdue | any); decommissioned only with status' })
  findAll(@Query() query: EquipmentQueryDto) {
    return this.equipment.findAll(query);
  }

  @Get('summary')
  summary() {
    return this.equipment.summary();
  }

  @Get(':id')
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.findOne(id);
  }

  @Get(':id/events')
  events(@Param('id', ParseUUIDPipe) id: string) {
    return this.equipment.events(id);
  }

  @Post()
  @Permissions('EQUIPMENT_MANAGE')
  create(@Body() dto: CreateEquipmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.equipment.create(dto, user, meta);
  }

  @Patch(':id')
  @Permissions('EQUIPMENT_MANAGE')
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateEquipmentDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.equipment.update(id, dto, user, meta);
  }

  @Post(':id/events')
  @Permissions('EQUIPMENT_MANAGE')
  @ApiOperation({ summary: 'Log a verification (moves the next verification date), service, repair or note' })
  addEvent(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateEquipmentEventDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.equipment.addEvent(id, dto, user, meta);
  }
}

@ApiTags('Quality control')
@ApiBearerAuth()
@Permissions('EQUIPMENT_VIEW', 'EQUIPMENT_MANAGE', 'QC_ENTER', 'QC_MANAGE')
@Controller('qc')
export class QcController {
  constructor(private readonly qc: QcService) {}

  @Get('materials')
  @ApiOperation({ summary: 'Control materials with their newest result: equipmentId, active, search' })
  materials(@Query() query: QcMaterialQueryDto) {
    return this.qc.materials(query);
  }

  @Get('materials/:id')
  material(@Param('id', ParseUUIDPipe) id: string) {
    return this.qc.material(id);
  }

  @Get('materials/:id/results')
  @ApiOperation({ summary: 'Levey-Jennings data (default: last 31 days), oldest first' })
  results(@Param('id', ParseUUIDPipe) id: string, @Query() query: QcResultsQueryDto) {
    return this.qc.results(id, query);
  }

  @Post('materials')
  @Permissions('QC_MANAGE')
  createMaterial(@Body() dto: CreateQcMaterialDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.qc.createMaterial(dto, user, meta);
  }

  @Patch('materials/:id')
  @Permissions('QC_MANAGE')
  updateMaterial(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateQcMaterialDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.qc.updateMaterial(id, dto, user, meta);
  }

  @Post('materials/:id/results')
  @Permissions('QC_ENTER', 'QC_MANAGE')
  @ApiOperation({ summary: 'Enter a control value: z-score and Westgard rules; a rejected run alerts the admin Telegram chat' })
  addResult(@Param('id', ParseUUIDPipe) id: string, @Body() dto: CreateQcResultDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.qc.addResult(id, dto, user, meta);
  }

  @Patch('results/:resultId/corrective-action')
  @Permissions('QC_ENTER', 'QC_MANAGE')
  correctiveAction(@Param('resultId', ParseUUIDPipe) resultId: string, @Body() dto: QcCorrectiveActionDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.qc.correctiveAction(resultId, dto, user, meta);
  }
}
