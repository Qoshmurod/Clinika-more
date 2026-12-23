import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { HeadOfficeOnly } from '../../common/branch-scope/branch.decorators';
import { Role } from '../../common/constants/enums';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import { Permissions } from '../../common/decorators/permissions.decorator';
import { ReqMeta } from '../../common/decorators/request-meta.decorator';
import { Roles } from '../../common/decorators/roles.decorator';
import { AuthUser, RequestMeta } from '../../common/types/auth.types';
import { SaveAntibioticDto, SaveOrganismDto } from './dto/microbiology.dto';
import { MicrobiologyService } from './microbiology.service';

@ApiTags('Microbiology catalogs')
@ApiBearerAuth()
@Roles(Role.DOCTOR)
@Permissions('LAB_TESTS_MANAGE', 'LAB_REPORTS_ENTER', 'LAB_REPORTS_APPROVE')
@Controller('lab-microbiology')
export class MicrobiologyController {
  constructor(private readonly microbiology: MicrobiologyService) {}

  @Get()
  @ApiOperation({ summary: 'Microorganisms (with the antibiotics offered for each) and antibiotics, entered by the laboratory' })
  catalog() {
    return this.microbiology.catalog();
  }

  @HeadOfficeOnly()
  @Post('organisms')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Add a microorganism. 409 NAME_TAKEN' })
  addOrganism(@Body() dto: SaveOrganismDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.microbiology.saveOrganism(null, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put('organisms/:id')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  saveOrganism(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveOrganismDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.microbiology.saveOrganism(id, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Post('antibiotics')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  @ApiOperation({ summary: 'Add an antibiotic. 409 NAME_TAKEN' })
  addAntibiotic(@Body() dto: SaveAntibioticDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.microbiology.saveAntibiotic(null, dto, user, meta);
  }

  @HeadOfficeOnly()
  @Put('antibiotics/:id')
  @Roles()
  @Permissions('LAB_TESTS_MANAGE')
  saveAntibiotic(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SaveAntibioticDto, @CurrentUser() user: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.microbiology.saveAntibiotic(id, dto, user, meta);
  }
}
