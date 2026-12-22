import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { Contract } from '../payments/entities/contract.entity';
import { ClientImportService } from './client-import.service';
import { ContractBalanceWatchService } from './contract-balance-watch.service';
import { ContractClient } from './entities/contract-client.entity';
import { OrganizationContractsController } from './organization-contracts.controller';
import { OrganizationContractsService } from './organization-contracts.service';

/** Organization contracts (spec §6). Exports the checkout / payment rule `assertContractUsable` and `membershipsOf`. */
@Module({
  imports: [TypeOrmModule.forFeature([Contract, ContractClient])],
  controllers: [OrganizationContractsController],
  providers: [OrganizationContractsService, ClientImportService, ContractBalanceWatchService],
  exports: [OrganizationContractsService],
})
export class OrganizationContractsModule {}
