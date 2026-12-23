import { Module } from '@nestjs/common';
import { LabControlModule } from '../lab-control/lab-control.module';
import { LabRegistersModule } from '../lab-registers/lab-registers.module';
import { LabResultsModule } from '../lab-results/lab-results.module';
import { ProtocolServicesService } from './protocol-services.service';
import { RequirementSetsService } from './requirement-sets.service';
import { TestProtocolPdfService } from './test-protocol-pdf.service';
import { RequirementSetsController, TestProtocolsController } from './test-protocols.controller';
import { TestProtocolsService } from './test-protocols.service';

/** Results of site samples: the laboratory's requirement sets and the test protocol with its approval and printout. */
@Module({
  imports: [LabResultsModule, LabControlModule, LabRegistersModule],
  controllers: [RequirementSetsController, TestProtocolsController],
  providers: [ProtocolServicesService, RequirementSetsService, TestProtocolsService, TestProtocolPdfService],
})
export class TestProtocolsModule {}
