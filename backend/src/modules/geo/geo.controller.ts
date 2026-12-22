import { Controller, Get } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { GeoService } from './geo.service';

@ApiTags('Geo')
@ApiBearerAuth()
@Controller('geo')
export class GeoController {
  constructor(private readonly geo: GeoService) {}

  @Get('regions')
  @ApiOperation({ summary: 'Regions of Uzbekistan with their districts and cities (stat.uz list)' })
  regions() {
    return this.geo.findAll();
  }
}
