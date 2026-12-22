import { Controller, Get, Param } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../../common/decorators/public.decorator';
import { PatientContractsService } from './patient-contracts.service';

@ApiTags('Contract verification (public)')
@Controller('contracts')
export class ContractVerificationController {
  constructor(private readonly contracts: PatientContractsService) {}

  @Public()
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  @Get('verify/:token')
  @ApiOperation({ summary: 'QR check: number, dates, status, patient initials and clinic — nothing medical or financial' })
  verify(@Param('token') token: string) {
    return this.contracts.verify(token);
  }
}
