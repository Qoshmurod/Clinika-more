import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { OrganizationContractsModule } from '../organization-contracts/organization-contracts.module';
import { PaymentsModule } from '../payments/payments.module';
import { QueuesModule } from '../queues/queues.module';
import { ContractBillingService } from './contract-billing.service';
import { ContractPdfService } from './contract-pdf.service';
import { ContractUsageService } from './contract-usage.service';
import { ContractNumberService } from './contract-number.service';
import { ContractVerificationController } from './contract-verification.controller';
import { PatientContractCounter } from './entities/patient-contract-counter.entity';
import { PatientContractItem } from './entities/patient-contract-item.entity';
import { PatientContractUsage } from './entities/patient-contract-usage.entity';
import { PatientContract } from './entities/patient-contract.entity';
import { PatientContractsController } from './patient-contracts.controller';
import { PatientContractsService } from './patient-contracts.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([PatientContract, PatientContractItem, PatientContractCounter, PatientContractUsage]),
    PaymentsModule,
    QueuesModule,
    OrganizationContractsModule,
  ],
  controllers: [PatientContractsController, ContractVerificationController],
  providers: [PatientContractsService, ContractNumberService, ContractBillingService, ContractUsageService, ContractPdfService],
})
export class PatientContractsModule {}
