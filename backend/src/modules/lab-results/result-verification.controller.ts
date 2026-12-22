import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { SystemScope } from '../../common/branch-scope/branch.decorators';
import { Public } from '../../common/decorators/public.decorator';
import { LabResultsService } from './lab-results.service';

@ApiTags('Lab result verification (public)')
@Controller('lab-results')
export class ResultVerificationController {
  constructor(private readonly results: LabResultsService) {}

  @Public()
  @SystemScope()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('verify/:code')
  @ApiOperation({ summary: 'QR check: title, date, patient initials, approver and clinic. No values, no file' })
  verify(@Param('code') code: string) {
    return this.results.verify(code);
  }
}
