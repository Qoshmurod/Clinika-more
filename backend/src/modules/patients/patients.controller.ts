import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Patch, Post, Query, UploadedFiles, UseInterceptors } from '@nestjs/common';
import { ApiBearerAuth, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { fileOf, UploadedFileMap, uploadInterceptor } from '../../common/files/upload';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { CreatePatientDto, DuplicateCheckQueryDto, PatientImportQueryDto, PatientQueryDto, UpdatePatientDto } from './dto/patient.dto';
import { PatientImportService } from './patient-import.service';
import { PatientsService } from './patients.service';

@ApiTags('Patients')
@ApiBearerAuth()
@Controller('patients')
export class PatientsController {
  constructor(
    private readonly patients: PatientsService,
    private readonly importer: PatientImportService,
  ) {}

  @Get()
  @Permissions('PATIENTS_VIEW')
  @ApiOperation({ summary: 'Search patients by name / phone / patient code / passport' })
  findAll(@Query() query: PatientQueryDto) {
    return this.patients.findAll(query);
  }

  @Get('check-duplicates')
  @Permissions('PATIENTS_VIEW')
  @ApiOperation({ summary: 'Possible duplicates by phone, passport or name + birth date' })
  checkDuplicates(@Query() query: DuplicateCheckQueryDto) {
    return this.patients.findDuplicates(query);
  }

  @Get(':id')
  @Roles(Role.DOCTOR)
  @Permissions('PATIENTS_VIEW')
  async findOne(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.patients.assertDoctorAccess(user, id);
    const [patient] = await this.patients.withOrgContracts([await this.patients.findOne(id)]);
    return patient;
  }

  @Get(':id/history')
  @Roles(Role.DOCTOR)
  @Permissions('PATIENTS_VIEW')
  async history(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser) {
    await this.patients.assertDoctorAccess(user, id);
    return this.patients.history(id, user);
  }

  @Post()
  @Permissions('PATIENTS_CREATE')
  create(@Body() dto: CreatePatientDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.patients.create(dto, user.id, meta);
  }

  @Post('import')
  @HttpCode(HttpStatus.OK)
  @Permissions('PATIENTS_IMPORT')
  @UseInterceptors(uploadInterceptor([{ name: 'file', maxCount: 1 }]))
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Import patients from xlsx / xls / csv (≤ 15 MB, ≤ 5000 rows); dryRun (default true) only previews' })
  import(@Query() query: PatientImportQueryDto, @UploadedFiles() files: UploadedFileMap, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.importer.import(fileOf(files, 'file'), query.dryRun ?? true, user, meta);
  }

  @Delete(':id')
  @Permissions('PATIENTS_DELETE')
  @ApiOperation({ summary: 'Delete a patient without history; 409 PATIENT_HAS_HISTORY otherwise' })
  remove(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.patients.remove(id, user.id, meta);
  }

  @Patch(':id')
  @Permissions('PATIENTS_NAME_EDIT')
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePatientDto,
    @CurrentUser() user: AuthUser,
    @ReqMeta() meta: RequestMeta,
  ) {
    return this.patients.update(id, dto, user.id, meta);
  }
}
